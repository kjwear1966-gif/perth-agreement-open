// Public 'Ideas not published' counts: total must always equal the sum of the
// visible reason rows. Admin reasons consent/safety/uncertain, plus unknown or
// missing reasons, fold into 'other'. No personal data. CIRCLES_* left unset.
import assert from 'node:assert/strict';
process.env.PGLITE_DIR = 'memory://';
process.env.SESSION_SECRET ||= 'test-secret-for-circles-0123456789';
process.env.ADMIN_PASSWORD ||= 'admin-password-for-tests-0123';
for (const k of ['DATABASE_URL', 'POSTGRES_URL', 'TURNSTILE_SECRET_KEY', 'RESEND_API_KEY',
  'CIRCLES_ENGINE', 'CIRCLES_RELAY', 'CIRCLES_OTS', 'CIRCLES_ENABLED', 'PXA_ON', 'PXA_MAIL',
  'CIRCLES_PREVIEW_DATABASE_URL', 'CIRCLES_TEST_MODE']) delete process.env[k];
process.env.VERCEL_ENV = 'production';

import { foldHeldReasons, PUBLIC_HOLD_REASONS } from '../lib/routes/heldback.js';

let pass = 0;
const ok = (c, m) => { assert.ok(c, m); pass++; console.log('PASS ' + m); };

const PUBLIC = ['scope', 'no-idea', 'spam', 'private details', 'threats', 'abuse', 'other'];
ok(PUBLIC_HOLD_REASONS.join() === PUBLIC.join(), 'public reason keys match the visible table');

// Mirrors the live mismatch: total 3, with one consent that the old page dropped.
const liveLike = foldHeldReasons([
  { r: 'scope', n: 1 },
  { r: 'consent', n: 1 },
  { r: 'other', n: 1 },
]);
ok(liveLike.total === 3 && liveLike.by.scope === 1 && liveLike.by.other === 2, 'consent folds into other; total 3 = 1+2');
ok(liveLike.other_count === 2, 'other_count is the folded other total');
ok(Object.keys(liveLike.by).sort().join() === PUBLIC.slice().sort().join(), 'by has only public keys');
ok(Object.values(liveLike.by).reduce((a, b) => a + b, 0) === liveLike.total, 'sum of rows equals total');
ok(liveLike.by['no-idea'] === 0 && !('consent' in liveLike.by), 'consent is not a public row');

const more = foldHeldReasons([
  { r: 'scope', n: 2 },
  { r: 'safety', n: 1 },
  { r: 'uncertain', n: 1 },
  { r: 'off-topic', n: 1 },
  { r: null, n: 1 },
  { r: 'brand-new-code', n: 1 },
  { r: 'spam', n: 3 },
]);
ok(more.by.scope === 3 && more.by.spam === 3 && more.by.other === 4 && more.total === 10,
  'off-topic aliases to scope; safety, uncertain, null and unknown fold into other');
ok(Object.values(more.by).reduce((a, b) => a + b, 0) === more.total, 'sum of rows equals total after mixed fold');

ok(foldHeldReasons([]).total === 0 && foldHeldReasons([]).by.other === 0, 'empty record is all zeros');

// Integration: the HTTP handler uses the same fold (in-memory DB, no live data).
const { db } = await import('../lib/core.js');
const { ensureModerationSchema } = await import('../lib/moderation.js');
const heldback = (await import('../lib/routes/heldback.js')).default;
const q = await db();
await ensureModerationSchema(q);
const rows = [
  ['held', 'scope'],
  ['hidden', 'consent'],
  ['needs_human', 'other'],
  ['held', 'safety'],
  ['held', null],
  ['approved', 'scope'], // must not be counted
];
for (const [status, reason] of rows) {
  await q(`INSERT INTO comments(kind, body, original_body, status, is_private, hold_reason, created_at)
           VALUES('open',$1,$1,$2,FALSE,$3,'2026-12-01T00:00:00Z')`,
    ['test idea text', status, reason]);
}
const r = await new Promise(async resolve => {
  const h = {};
  const res = {
    statusCode: 200,
    setHeader: (k, v) => { h[k.toLowerCase()] = v; },
    getHeader: k => h[k.toLowerCase()],
    end: s => resolve({ status: res.statusCode, text: String(s ?? ''), headers: h }),
  };
  await heldback({ method: 'GET', url: '/api/pub?r=heldback', headers: { host: 'circle.theperthagreement.com' }, socket: { remoteAddress: '127.0.0.1' }, async *[Symbol.asyncIterator]() {} }, res);
});
const j = JSON.parse(r.text);
ok(r.status === 200 && r.headers['cache-control'] === 'no-store', 'heldback returns 200 no-store');
ok(j.total === 5 && j.by.scope === 1 && j.by.other === 4 && j.other_count === 4, 'handler folds consent, safety and null into other; ignores approved');
ok(Object.values(j.by).reduce((a, b) => a + b, 0) === j.total, 'handler total equals sum of public rows');
ok(!('consent' in j.by) && !('safety' in j.by) && !j.note.includes('hold notes are not public.') === false, 'no admin-only keys; notes stay private');
ok(!JSON.stringify(j).includes('test idea text'), 'response never includes idea text');

console.log(`ALL ${pass} HELDBACK COUNT CHECKS PASSED`);
process.exit(0);
