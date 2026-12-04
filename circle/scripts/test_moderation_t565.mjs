#!/usr/bin/env node
/** Isolated PGlite fixtures for t565 moderation. Does NOT touch production. */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import assert from 'assert';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pa-mod-'));
process.env.PGLITE_DIR = tmp;
delete process.env.DATABASE_URL;
delete process.env.POSTGRES_URL;
process.env.SESSION_SECRET = 'test-session-secret-t565-xxxxxxxx';
process.env.ADMIN_PASSWORD = 'test-admin-password-16+';

const { db } = await import('../lib/core.js');
const {
  approve, hold, escalate, releaseToPending, softHide, transitionAtomic,
  listPendingMeta, verifyDecision, daySummary, ensureModerationSchema, POLICY_VERSION,
  assertReason, inspectOne, HOLD_REASONS
} = await import('../lib/moderation.js');

const q = await db();
await ensureModerationSchema(q);

let passed = 0;
function ok(name) { passed++; console.log('PASS', name); }

// Seed university + comments without using production IDs
await q(`INSERT INTO universities(slug,name,country,lat,lon) VALUES('test-u','Test U','AU',-31.9,115.8)`);
const uni = (await q(`SELECT id FROM universities WHERE slug='test-u'`))[0].id;

async function insertIdea({ body = 'A clear idea about meals', consent = true, status = 'pending' } = {}) {
  const rows = await q(
    `INSERT INTO comments(university_id,kind,body,original_body,status,consent_publish,consent_policy_version,consent_at,is_private)
     VALUES($1,'open',$2,$2,$3,$4,$5,CASE WHEN $4 THEN now() ELSE NULL END,false) RETURNING id`,
    [uni, body, status, consent, consent ? POLICY_VERSION : null]
  );
  return rows[0].id;
}

async function attachFake(commentId, pathname) {
  await q(`INSERT INTO attachments(comment_id,pathname,name,kind,size) VALUES($1,$2,'doc.pdf','pdf',100)`, [commentId, pathname]);
}

// 1. Viewpoint reason forbidden
// Reason codes only — safety notes may mention criticism/threats
try {
  assertReason('criticism');
  assert.fail('should throw');
} catch (e) {
  assert.equal(e.code, 'bad_reason');
}
const threatsOk = assertReason('threats');
assert.equal(threatsOk, 'threats');
// note with "criticism" must NOT block a real safety hold
const idSafe = await insertIdea({ body: 'Contains a credible threat against a person' });
const holdCritNote = await hold(q, { id: idSafe, actor: 'test', reason: 'threats', note: 'Includes criticism and a threat', request_id: `thr-${idSafe}` });
assert.equal(holdCritNote.ok, true);
assert.equal(holdCritNote.to, 'held');
ok('safety hold allowed even if note mentions criticism');

// 2. Soft hold retains attachments
{
  const id = await insertIdea({ body: 'Hold me with a file' });
  await attachFake(id, 'p/' + 'a'.repeat(32) + '/doc.pdf');
  const r = await hold(q, { id, actor: 'test', reason: 'uncertain', request_id: `hold-${id}-1` });
  assert.equal(r.ok, true);
  assert.equal(r.to, 'held');
  const files = await q(`SELECT count(*)::int n FROM attachments WHERE comment_id=$1`, [id]);
  assert.equal(files[0].n, 1);
  const st = await q(`SELECT status, original_body, body FROM comments WHERE id=$1`, [id]);
  assert.equal(st[0].status, 'held');
  assert.equal(st[0].original_body, st[0].body);
  ok('soft-hold retains attachments and original_body');
}

// 3. Approve preserves exact body (no rewrite)
{
  const text = 'The Meal Standard is economically unworkable.';
  const id = await insertIdea({ body: text, consent: true });
  const r = await approve(q, { id, actor: 'test', request_id: `ap-${id}-1` });
  assert.equal(r.ok, true);
  assert.equal(r.to, 'approved');
  const st = await q(`SELECT body, original_body, status FROM comments WHERE id=$1`, [id]);
  assert.equal(st[0].body, text);
  assert.equal(st[0].original_body, text);
  ok('approve preserves exact submitted body');
}

// 4. Idempotent replay same request_id — no duplicate event / noop
{
  const id = await insertIdea({ body: 'Idempotent approve please' });
  const rid = `idem-${id}`;
  const r1 = await approve(q, { id, actor: 'test', request_id: rid });
  assert.equal(r1.ok, true);
  assert.equal(r1.noop, false);
  const r2 = await approve(q, { id, actor: 'test', request_id: rid });
  assert.equal(r2.ok, true);
  assert.equal(r2.noop || r2.duplicate_event, true);
  const ev = await q(`SELECT count(*)::int n FROM moderation_events WHERE request_id=$1`, [rid]);
  assert.equal(ev[0].n, 1);
  const evAll = await q(`SELECT count(*)::int n FROM moderation_events WHERE comment_id=$1 AND op='approve'`, [id]);
  assert.equal(evAll[0].n, 1);
  ok('idempotent request_id replay single event');
}

// 5. Concurrent-ish double approve different request_ids: second is noop/conflict handled
{
  const id = await insertIdea({ body: 'Concurrent safety' });
  const a = await approve(q, { id, actor: 'test', request_id: `c-${id}-a` });
  assert.equal(a.ok, true);
  const b = await approve(q, { id, actor: 'test', request_id: `c-${id}-b` });
  assert.equal(b.ok, true);
  assert.equal(b.noop, true); // already approved
  ok('second approve on processed is noop not republish');
}

// 6. Conflict from wrong status
{
  const id = await insertIdea({ body: 'Wrong transition' });
  await approve(q, { id, actor: 'test', request_id: `w-${id}` });
  const h = await hold(q, { id, actor: 'test', reason: 'spam', request_id: `w-h-${id}` });
  assert.equal(h.ok, false);
  assert.equal(h.code, 'conflict');
  ok('cannot hold already approved (conflict)');
}

// 7. Escalation queue metadata shape (no body in listPendingMeta)
{
  const id = await insertIdea({ body: 'SECRET BODY SHOULD NOT LEAK IN META' });
  await escalate(q, { id, actor: 'test', reason: 'uncertain', request_id: `esc-${id}` });
  const rows = await listPendingMeta(q, { status: 'needs_human' });
  const mine = rows.find(x => x.id === id);
  assert.ok(mine);
  assert.equal(mine.body_len > 10, true);
  assert.equal('body' in mine, false);
  assert.equal('email' in mine, false);
  ok('needs_human queue metadata has no body/email');
}

// 8. Verify decision
{
  const id = await insertIdea({ body: 'Verify me' });
  await hold(q, { id, actor: 'test', reason: 'private details', request_id: `v-${id}` });
  const v = await verifyDecision(q, id);
  assert.equal(v.ok, true);
  assert.equal(v.public_should_appear, false);
  assert.equal(v.held_or_private, true);
  ok('verify marks held as not public');
}

// 9. softHide also retains files
{
  const id = await insertIdea({ body: 'Legacy hide path' });
  await attachFake(id, 'p/' + 'b'.repeat(32) + '/x.pdf');
  const r = await softHide(q, { id, actor: 'test', reason: 'spam', request_id: `sh-${id}` });
  assert.equal(r.ok, true);
  const files = await q(`SELECT count(*)::int n FROM attachments WHERE comment_id=$1`, [id]);
  assert.equal(files[0].n, 1);
  ok('softHide retains blobs');
}

// 10. Release held → pending
{
  const id = await insertIdea({ body: 'Release path' });
  await hold(q, { id, actor: 'test', reason: 'uncertain', request_id: `rel-h-${id}` });
  const r = await releaseToPending(q, { id, actor: 'test', request_id: `rel-${id}` });
  assert.equal(r.ok, true);
  assert.equal(r.to, 'pending');
  ok('release held to pending');
}

// 11. day summary shape
{
  const day = new Date().toLocaleString('en-CA', { timeZone: 'Australia/Perth' }).slice(0, 10);
  const d = await daySummary(q, day);
  assert.equal(d.ok, true);
  assert.equal(typeof d.received, 'number');
  assert.equal(d.timezone, 'Australia/Perth');
  ok('day summary AWST aggregates');
}

// 12. Consent columns on insert path simulation
{
  const id = await insertIdea({ consent: false });
  const row = await q(`SELECT consent_publish, consent_policy_version FROM comments WHERE id=$1`, [id]);
  assert.equal(row[0].consent_publish, false);
  assert.equal(row[0].consent_policy_version, null);
  ok('legacy-without-consent distinguishable');
}

// 13. Atomic compare: pending→approved only once under race of two different ops serialized
{
  const id = await insertIdea({ body: 'atomic' });
  const r1 = await transitionAtomic(q, { id, to: 'approved', from_allowed: ['pending'], actor: 't', op: 'approve', request_id: `at-${id}-1` });
  const r2 = await transitionAtomic(q, { id, to: 'approved', from_allowed: ['pending'], actor: 't', op: 'approve', request_id: `at-${id}-2` });
  assert.equal(r1.ok && !r1.noop, true);
  assert.equal(r2.ok && r2.noop, true);
  ok('atomic from_allowed prevents double publish transition');
}


// inspect single-id
{
  const text = 'INSPECT_UNIQUE_BODY_t565';
  const id = await insertIdea({ body: text, consent: true });
  await attachFake(id, 'p/' + 'c'.repeat(32) + '/y.pdf');
  const insp = await inspectOne(q, id);
  assert.equal(insp.ok, true);
  assert.equal(insp.original_body, text);
  assert.equal(insp.consent.has_consent, true);
  assert.equal(insp.attachments.length, 1);
  assert.equal(insp.attachments[0].kind, 'pdf');
  assert.equal('pathname' in (insp.attachments[0] || {}), false);
  assert.equal('email' in insp, false);
  ok('inspect returns original_body consent attachment meta without pathname/email');
}

// verify db-only for held
{
  const id = await insertIdea({ body: 'held verify db' });
  await hold(q, { id, actor: 'test', reason: 'spam', request_id: `vd-${id}` });
  const v = await verifyDecision(q, id, { http: false });
  assert.equal(v.ok, true);
  assert.equal(v.mode, 'db_only');
  assert.equal(v.public_should_appear, false);
  ok('verifyDecision db_only mode');
}

console.log('ALL_PASS', passed);
// cleanup temp
fs.rmSync(tmp, { recursive: true, force: true });
