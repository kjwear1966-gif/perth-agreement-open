#!/usr/bin/env node
/**
 * Secure moderation CLI (t565). Machine-readable JSON on stdout.
 * Default output NEVER includes body, email, name, or file pathnames.
 *
 * Usage:
 *   node scripts/moderation_cli.mjs precheck
 *   node scripts/moderation_cli.mjs pending [--status pending|held|needs_human]
 *   node scripts/moderation_cli.mjs approve <id> [--request-id RID] [--require-consent]
 *   node scripts/moderation_cli.mjs hold <id> <reason> [--note TEXT] [--request-id RID]
 *   node scripts/moderation_cli.mjs escalate <id> <reason> [--note TEXT] [--request-id RID]
 *   node scripts/moderation_cli.mjs release <id> [--request-id RID]
 *   node scripts/moderation_cli.mjs inspect <id>   # moderator-only: original_body + consent + attachment meta (ONE id)
 *   node scripts/moderation_cli.mjs verify <id> [--http|--db-only]
 *   node scripts/moderation_cli.mjs day [YYYY-MM-DD]
 *   node scripts/moderation_cli.mjs report
 *   node scripts/moderation_cli.mjs events <id>
 *
 * pending = metadata only (no bodies). inspect = per-id body for agent classification — do not forward to Kevin.
 * Env: DATABASE_URL or POSTGRES_URL (or PGLITE_DIR for local). CIRCLE_SITE optional.
 * Actor: MODERATION_ACTOR (default agent).
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');

function loadEnv() {
  for (const f of [path.join(root, '.env.local'), path.join(root, '../private/secrets.env')]) {
    if (!fs.existsSync(f)) continue;
    for (const line of fs.readFileSync(f, 'utf8').split(/\n/)) {
      if (!line || line.startsWith('#') || !line.includes('=')) continue;
      const i = line.indexOf('=');
      const k = line.slice(0, i).trim();
      let v = line.slice(i + 1).trim().replace(/^["']|["']$/g, '');
      if (!process.env[k]) process.env[k] = v;
    }
  }
}
loadEnv();

const { db } = await import('../lib/core.js');
const {
  approve, hold, escalate, releaseToPending, listPendingMeta, verifyDecision, daySummary,
  ensureModerationSchema, POLICY_VERSION, publicMeta, HOLD_REASONS, inspectOne
} = await import('../lib/moderation.js');

const args = process.argv.slice(2);
const cmd = args[0] || 'help';
const actor = process.env.MODERATION_ACTOR || 'agent';

function flag(name) {
  const i = args.indexOf(name);
  if (i < 0) return null;
  return args[i + 1] && !args[i + 1].startsWith('-') ? args[i + 1] : true;
}
function out(obj) {
  process.stdout.write(JSON.stringify(obj) + '\n');
}
function fail(code, error, extra = {}) {
  out({ ok: false, code, error, ...extra });
  process.exit(1);
}

const q = await db();
await ensureModerationSchema(q);

if (cmd === 'precheck') {
  const cols = await q(`SELECT column_name FROM information_schema.columns WHERE table_name='comments'`);
  const names = new Set(cols.map(c => c.column_name));
  const need = ['consent_publish', 'consent_policy_version', 'consent_at', 'original_body', 'hold_reason', 'moderated_at'];
  const tables = await q(`SELECT table_name FROM information_schema.tables WHERE table_name='moderation_events'`);
  out({
    ok: true,
    policy_version: POLICY_VERSION,
    columns: Object.fromEntries(need.map(n => [n, names.has(n)])),
    moderation_events: tables.length > 0,
    hold_reasons: HOLD_REASONS,
    note: 'Safety classification remains agent judgment; structure only.'
  });
} else if (cmd === 'pending') {
  const status = flag('--status') || 'pending';
  const rows = await listPendingMeta(q, { status, limit: Number(flag('--limit') || 100) });
  out({ ok: true, status, count: rows.length, items: rows, policy_version: POLICY_VERSION });
} else if (cmd === 'inspect') {
  const id = args[1];
  if (!id) fail('bad_args', 'inspect <id>');
  const r = await inspectOne(q, id);
  if (!r.ok) fail(r.code || 'error', r.error, r);
  // Explicitly no email field; single-id only
  out(r);
} else if (cmd === 'approve') {
  const id = args[1];
  const request_id = flag('--request-id');
  const requireConsent = args.includes('--require-consent');
  if (!id) fail('bad_args', 'approve <id>');
  const meta = await q(`SELECT id, status, consent_publish, consent_policy_version, length(body) body_len FROM comments WHERE id=$1`, [id]);
  if (!meta.length) fail('not_found', 'Not found');
  if (requireConsent && !(meta[0].consent_publish === true && meta[0].consent_policy_version)) {
    fail('consent_missing', 'No demonstrable publication consent; hold with reason consent instead of approving', {
      id: Number(id), status: meta[0].status, has_consent: false
    });
  }
  const r = await approve(q, { id, actor, request_id, meta: { via: 'cli' } });
  if (!r.ok) fail(r.code || 'error', r.error, r);
  const site = process.env.CIRCLE_SITE || 'https://circle.theperthagreement.com';
  const v = await verifyDecision(q, id, { site, http: true });
  out({ ok: true, op: 'approve', ...r, verify: v, policy_version: POLICY_VERSION });
} else if (cmd === 'hold' || cmd === 'escalate') {
  const id = args[1];
  const reason = args[2];
  const note = flag('--note');
  const request_id = flag('--request-id');
  if (!id || !reason) fail('bad_args', `${cmd} <id> <reason> [--note TEXT]`);
  const fn = cmd === 'hold' ? hold : escalate;
  const r = await fn(q, { id, actor, reason, note, request_id, meta: { via: 'cli' } });
  if (!r.ok) fail(r.code || 'error', r.error, r);
  const site = process.env.CIRCLE_SITE || 'https://circle.theperthagreement.com';
  const v = await verifyDecision(q, id, { site, http: true });
  // Protected review queue metadata (no body)
  const queue_meta = {
    id: Number(id),
    status: r.to,
    reason: r.reason,
    note: note ? String(note).slice(0, 140) : null,
    for_kevin: cmd === 'escalate',
    includes_private_body: false
  };
  out({ ok: true, op: cmd, ...r, verify: v, review_queue: queue_meta, policy_version: POLICY_VERSION });
} else if (cmd === 'release') {
  const id = args[1];
  const request_id = flag('--request-id');
  if (!id) fail('bad_args', 'release <id>');
  const r = await releaseToPending(q, { id, actor, request_id, meta: { via: 'cli' } });
  if (!r.ok) fail(r.code || 'error', r.error, r);
  out({ ok: true, op: 'release', ...r, policy_version: POLICY_VERSION });
} else if (cmd === 'verify') {
  const id = args[1];
  if (!id) fail('bad_args', 'verify <id> [--http|--db-only]');
  const http = !args.includes('--db-only');
  const site = process.env.CIRCLE_SITE || 'https://circle.theperthagreement.com';
  const v = await verifyDecision(q, id, { site, http });
  if (!v.ok) fail(v.code || 'error', v.error, v);
  out(v);
} else if (cmd === 'day') {
  const day = args[1] || new Date().toLocaleString('en-CA', { timeZone: 'Australia/Perth' }).slice(0, 10);
  const d = await daySummary(q, day);
  if (!d.ok) fail(d.code || 'error', d.error, d);
  out(d);
} else if (cmd === 'report') {
  const day = new Date().toLocaleString('en-CA', { timeZone: 'Australia/Perth' }).slice(0, 10);
  const d = await daySummary(q, day);
  const pending = await listPendingMeta(q, { status: 'pending' });
  const held = await listPendingMeta(q, { status: 'held' });
  const needs = await listPendingMeta(q, { status: 'needs_human' });
  out({
    ok: true,
    policy_version: POLICY_VERSION,
    day_awst: d,
    queues: {
      pending: pending.length,
      held: held.length,
      needs_human: needs.length
    },
    needs_human_meta: needs, // metadata only
    note: 'No private bodies. Safety classification is agent judgment.'
  });
} else if (cmd === 'events') {
  const id = args[1];
  if (!id) fail('bad_args', 'events <id>');
  const rows = await q(
    `SELECT id, at, actor, op, from_status, to_status, reason, note, request_id FROM moderation_events WHERE comment_id=$1 ORDER BY id`,
    [id]
  );
  out({ ok: true, comment_id: Number(id), events: rows });
} else {
  out({
    ok: false,
    error: 'Unknown command',
    commands: ['precheck', 'pending', 'inspect', 'approve', 'hold', 'escalate', 'release', 'verify', 'day', 'report', 'events']
  });
  process.exitCode = 1;
}
