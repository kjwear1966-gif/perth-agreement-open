#!/usr/bin/env node
// Day-1 reminders: 31 Dec 2026 and 1 Jan 2027, from 6 am Perth time. Independent of CIRCLES_ENGINE.
// is_test people are always skipped (lib/circles/reminders.js), including dry-run and preview.
//
//   node scripts/reminders.mjs --target preview|production|local            dry run (default): counts only, sends nothing
//   node scripts/reminders.mjs --target production --send --confirm-production   real run
// Options: --kind dec31|jan1 (force which reminder; default: the one due now), --now ISO (pretend time),
//          --base URL (link base, default https://theperthagreement.com).
// Never twice: each person/reminder is claimed in cx_reminders before it is sent; re-running sends 0.
// Needs RESEND_API_KEY for a real send, and DATABASE_URL (production) or CIRCLES_PREVIEW_DATABASE_URL (preview).
// Prints counts and masked samples only; never addresses or secrets.
const args = process.argv.slice(2);
const opt = k => { const i = args.indexOf('--' + k); return i >= 0 ? (args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : true) : undefined; };
const die = m => { console.error('reminders: ' + m); process.exit(2); };
const target = opt('target'), send = opt('send') === true;
if (!['local', 'preview', 'production'].includes(target)) die('--target local|preview|production is required');
if (target === 'local') { delete process.env.DATABASE_URL; delete process.env.POSTGRES_URL; delete process.env.VERCEL_ENV; }
if (target === 'preview') { if (!process.env.CIRCLES_PREVIEW_DATABASE_URL) die('CIRCLES_PREVIEW_DATABASE_URL is not set'); process.env.VERCEL_ENV = 'preview'; }
if (target === 'production') {
  if (!process.env.DATABASE_URL) die('DATABASE_URL is not set');
  if (send && opt('confirm-production') !== true) die('a real production send needs --confirm-production');
  process.env.VERCEL_ENV = 'production';
}
if (send && !process.env.RESEND_API_KEY) die('RESEND_API_KEY is not set');
const kind = opt('kind'); if (kind && !['dec31', 'jan1'].includes(kind)) die('--kind must be dec31 or jan1');
const now = opt('now') ? new Date(opt('now')) : new Date(); if (isNaN(now)) die('--now is not a date');
const base = typeof opt('base') === 'string' ? opt('base') : 'https://theperthagreement.com';
const { db } = await import('../lib/core.js');
const { circlesSchema } = await import('../lib/circles/schema.js');
const { runReminders } = await import('../lib/circles/reminders.js');
const q = await db(); await circlesSchema(q);
const r = await runReminders(q, { kind: kind || null, now, base, dryRun: !send, production: target === 'production' });
console.log(JSON.stringify({ target, mode: send ? 'send' : 'dry-run', at_perth: new Date(+now + 8 * 3600e3).toISOString().slice(0, 16).replace('T', ' ') + ' AWST', ...r }));
process.exit(r.failed ? 1 : 0);
