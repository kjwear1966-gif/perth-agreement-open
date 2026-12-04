#!/usr/bin/env node
// Personal invitation links: mint, list and revoke (Custodian tool, never public).
//
//   node scripts/invites.mjs mint   --target preview|production|local --in list.csv [--base URL] [--out FILE]
//   node scripts/invites.mjs list   --target ...
//   node scripts/invites.mjs revoke --target ... --id N
//   node scripts/invites.mjs shorten --target ... --ids 11,12 [--out FILE]   (give existing invitations a short link)
//
// Short links (t1087u): mint writes  link = https://theperthagreement.com/join/CODE  (short, for letters)
// and long_link = the original https://circle.theperthagreement.com/circles/join?invite=TOKEN. Both work.
// shorten never changes an invitation's long link; it only adds a code to one that has none.
//
// list.csv has a header row: name,email,note[,org]   (email, note and org optional; org is the organisation
// an author may choose to show on an idea they share publicly; a .json array of
// {name,email,note} also works). Links are written ONLY to a private file (default
// ../private/invites/, mode 600), never to the screen and never inside this repository.
// SESSION_SECRET must be the same secret the target deployment uses (tokens are stored as keyed hashes).
// Targets:
//   local       PGlite (PGLITE_DIR, default .pglite)
//   preview     CIRCLES_PREVIEW_DATABASE_URL (the isolated preview database)
//   production  DATABASE_URL, and only with --confirm-production (needs the Custodian's yes)
// This tool sends no email.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '..');
const PRIVATE = path.resolve(REPO, '../private/invites');
const args = process.argv.slice(2);
const cmd = args[0];
const opt = k => { const i = args.indexOf('--' + k); return i >= 0 ? (args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : true) : undefined; };
const die = m => { console.error('invites: ' + m); process.exit(2); };

const target = opt('target');
if (!['mint', 'list', 'revoke', 'shorten'].includes(cmd)) die('command must be mint, list, revoke or shorten');
if (!['local', 'preview', 'production'].includes(target)) die('--target local|preview|production is required');
if (!process.env.SESSION_SECRET) die('SESSION_SECRET is not set (use the secret of the target deployment)');
if (String(process.env.SESSION_SECRET).length < 32) die('SESSION_SECRET is too short to be the deployment secret. For production, source your own private secrets file.');
if (target === 'local') { delete process.env.DATABASE_URL; delete process.env.POSTGRES_URL; delete process.env.VERCEL_ENV; }
if (target === 'preview') { if (!process.env.CIRCLES_PREVIEW_DATABASE_URL) die('CIRCLES_PREVIEW_DATABASE_URL is not set'); process.env.VERCEL_ENV = 'preview'; }
if (target === 'production') {
  if (opt('confirm-production') !== true) die('production needs --confirm-production (only with the Custodian\u2019s explicit yes)');
  if (!process.env.DATABASE_URL) die('DATABASE_URL is not set');
  process.env.VERCEL_ENV = 'production';
}

export function parseCsv(text) {
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell.length || row.length) { row.push(cell); rows.push(row); }
  const clean = rows.filter(r => r.some(x => x.trim()));
  if (!clean.length) return [];
  const head = clean[0].map(h => h.trim().toLowerCase());
  if (!head.includes('name')) throw new Error('CSV needs a header row with a "name" column');
  return clean.slice(1).map(r => Object.fromEntries(head.map((h, i) => [h, (r[i] || '').trim()])));
}
const csvCell = v => { const s = String(v ?? ''); return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };

const { db } = await import('../lib/core.js');
const { circlesSchema } = await import('../lib/circles/schema.js');
const INV = await import('../lib/circles/invites.js');
const q = await db(); await circlesSchema(q);

if (cmd === 'list') {
  const rows = await INV.listInvites(q);
  const by = rows.reduce((a, r) => ((a[r.status] = (a[r.status] || 0) + 1), a), {});
  console.log(JSON.stringify({ target, total: rows.length, ...by }));
  for (const r of rows) console.log(`#${r.id}\t${r.status}${r.held ? ' (held)' : ''}\t${r.name}\t${r.opened_at ? 'opened' : 'not opened'}`);
  process.exit(0);
}
if (cmd === 'revoke') {
  const id = parseInt(opt('id'), 10); if (!id) die('--id N is required');
  console.log(JSON.stringify({ target, id, ...(await INV.revokeInvite(q, id)) }));
  process.exit(0);
}
if (cmd === 'shorten') {
  const ids = String(opt('ids') || '').split(',').map(x => parseInt(x, 10)).filter(Boolean);
  if (!ids.length) die('--ids 1,2,3 is required');
  const out = opt('out') && opt('out') !== true ? path.resolve(String(opt('out'))) : path.join(PRIVATE, `short-links-${target}-${new Date().toISOString().replace(/[:.]/g, '-')}.csv`);
  if (out.startsWith(REPO + path.sep)) die('refusing to write links inside the repository');
  fs.mkdirSync(path.dirname(out), { recursive: true, mode: 0o700 });
  const lines = ['id,link']; let n = 0, had = 0;
  for (const id of ids) { const code = await INV.addShortCode(q, id); if (code) { lines.push(`${id},${INV.shortLink(code)}`); n++; } else had++; }
  fs.writeFileSync(out, lines.join('\n') + '\n', { mode: 0o600 }); fs.chmodSync(out, 0o600);
  console.log(JSON.stringify({ target, shortened: n, skipped_already_had_code_or_missing: had, file: out }));
  process.exit(0);
}
// mint
const inFile = opt('in'); if (!inFile || inFile === true) die('--in list.csv is required');
const raw = fs.readFileSync(inFile, 'utf8');
const list = inFile.endsWith('.json') ? JSON.parse(raw) : parseCsv(raw);
if (!list.length) die('no rows to mint');
const base = opt('base') && opt('base') !== true ? String(opt('base')) : (target === 'production' ? 'https://circle.theperthagreement.com' : die('--base URL is required for ' + target));
let out = opt('out') && opt('out') !== true ? path.resolve(String(opt('out'))) : path.join(PRIVATE, `invites-${target}-${new Date().toISOString().replace(/[:.]/g, '-')}.csv`);
if (out.startsWith(REPO + path.sep)) die('refusing to write links inside the repository (they would risk being deployed)');
fs.mkdirSync(path.dirname(out), { recursive: true, mode: 0o700 });
const lines = ['id,name,email,note,link,long_link'];
let n = 0;
for (const r of list) {
  if (!String(r.name || '').trim()) continue;
  const { id, token, code } = await INV.mintInvite(q, { name: r.name, email: r.email || null, note: r.note || null, org: r.org || null });
  const short = target === 'production' ? INV.shortLink(code) : `${base.replace(/\/+$/, '')}/j/${code}`;
  lines.push([id, r.name, r.email || '', r.note || '', short, INV.inviteLink(base, token)].map(csvCell).join(','));
  n++;
}
fs.writeFileSync(out, lines.join('\n') + '\n', { mode: 0o600 });
fs.chmodSync(out, 0o600);
console.log(JSON.stringify({ target, minted: n, file: out }));
process.exit(0);
