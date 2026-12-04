// Production-shaped check for the share-idea release (23 Nov 2026). In-memory database built like the live one on
// 23 Nov: a comments table WITHOUT the share columns, approved/held/hidden 'open' ideas, no bubbles drawn, and the
// production environment shape (VERCEL_ENV=production, CIRCLES_ENGINE / CIRCLES_RELAY / PXA_ON / PXA_MAIL unset).
// Proves: /ideas, /ideas/:id (200 and 404), /api/ideas.json and /api/heldback keep working and add the columns themselves;
// the share endpoints are unreachable without a bubble seat; the cron stays off.
import assert from 'node:assert/strict';
process.env.PGLITE_DIR = 'memory://';
process.env.SESSION_SECRET ||= 'test-secret-for-circles-0123456789';
process.env.ADMIN_PASSWORD ||= 'admin-password-for-tests-0123';
for (const k of ['DATABASE_URL', 'POSTGRES_URL', 'TURNSTILE_SECRET_KEY', 'RESEND_API_KEY', 'CIRCLES_ENGINE', 'CIRCLES_RELAY', 'PXA_ON', 'PXA_MAIL', 'CIRCLES_PREVIEW_DATABASE_URL', 'CIRCLES_TEST_MODE']) delete process.env[k];
process.env.VERCEL_ENV = 'production';
process.env.CRON_SECRET = 'cron-secret-for-tests';
const { db } = await import('../lib/core.js');
const q = await db();
// Live shape (read 23 Nov 2026): these columns only, and moderation columns added by the moderation schema.
const { ensureModerationSchema } = await import('../lib/moderation.js');
await ensureModerationSchema(q);
const cols = (await q(`SELECT column_name FROM information_schema.columns WHERE table_name='comments'`)).map(r => r.column_name);
let pass = 0; const ok = (c, m) => { assert.ok(c, m); pass++; console.log('PASS ' + m); };
ok(!cols.includes('share_post_id') && !cols.includes('withdrawn_at'), 'starts like production: no share columns yet');
const rows = [['open', 'approved', 'An approved idea one.'], ['open', 'approved', 'An approved idea two.'], ['open', 'approved', 'An approved idea three.'], ['open', 'held', 'A held idea.'], ['open', 'hidden', 'A hidden idea.'], ['open', 'hidden', 'Another hidden idea.']];
const ids = [];
for (const [kind, status, body] of rows) ids.push((await q(`INSERT INTO comments(kind, body, original_body, status, is_private, hold_reason, created_at) VALUES($1,$2,$2,$3,FALSE,$4,'2026-11-05T23:30:00Z') RETURNING id`, [kind, body, status, status === 'approved' ? null : 'scope']))[0].id);
function route(fn, url, { method = 'GET', headers = {}, body } = {}) {
  return new Promise(async resolve => {
    const data = body === undefined ? '' : JSON.stringify(body);
    const h = {}; const res = { statusCode: 200, setHeader: (k, v) => { h[k.toLowerCase()] = v; }, getHeader: k => h[k.toLowerCase()], end: s => resolve({ status: res.statusCode, text: String(s ?? ''), headers: h }) };
    await fn({ method, url, headers: { host: 'circle.theperthagreement.com', 'x-forwarded-proto': 'https', 'content-type': 'application/json', ...headers }, socket: { remoteAddress: '127.0.0.1' }, async *[Symbol.asyncIterator]() { if (data) yield data; } }, res);
  });
}
const pub = (await import('../api/pub.js')).default;
const circles = (await import('../api/circles.js')).default;
let r = await route(pub, '/api/pub?r=ideas-page');
ok(r.status === 200 && r.text.includes('3 so far') && ['one', 'two', 'three'].every(n => r.text.includes('An approved idea ' + n + '.')), '/ideas lists the 3 approved ideas');
ok(!r.text.includes('A held idea') && !r.text.includes('A hidden idea'), '/ideas shows nothing held or hidden');
ok(r.text.includes('<time datetime="2026-11-06">6 November 2026</time>'), '/ideas dates are Perth dates (5 Nov 23:30 UTC is 6 Nov in Perth)');
const after = (await q(`SELECT column_name FROM information_schema.columns WHERE table_name='comments'`)).map(r => r.column_name);
ok(['share_post_id', 'share_person_id', 'share_as', 'withdrawn_at'].every(c => after.includes(c)), 'the first page view adds the share columns (additive only)');
ok((await q(`SELECT count(*)::int n FROM comments`))[0].n === 6 && (await q(`SELECT count(*)::int n FROM comments WHERE status='approved'`))[0].n === 3, 'no existing idea is changed');
r = await route(pub, `/api/pub?r=ideas-page&id=${ids[0]}`);
ok(r.status === 200 && r.text.includes('An approved idea one.') && r.text.includes('Share this link') && r.text.includes('/ideas/' + ids[0]), '/ideas/:id opens an approved idea with its link');
for (const [label, id] of [['held', ids[3]], ['hidden', ids[4]], ['missing', 999999]]) {
  r = await route(pub, `/api/pub?r=ideas-page&id=${id}`);
  ok(r.status === 404 && r.text.includes('This idea is not on the public page') && r.headers['cache-control'] === 'no-store', `/ideas/:id for a ${label} idea is a kind 404, not cached`);
}
for (const bad of ['0', '-1', 'abc', '1e3', '9999999999']) { r = await route(pub, `/api/pub?r=ideas-page&id=${bad}`); ok(r.status === 404, '/ideas/:id refuses a malformed id: ' + bad); }
r = await route(pub, '/api/pub?r=ideas-json');
const j = JSON.parse(r.text);
ok(r.status === 200 && j.count === 3 && j.ideas.every(i => i.date === '2026-11-06' && !('status' in i) && !('from' in i)), '/api/ideas.json: 3 ideas, Perth dates, no bubble fields on ordinary ideas');
r = await route(pub, '/api/pub?r=heldback');
ok(r.status === 200 && JSON.parse(r.text).total === 3, '/api/heldback still counts the 3 held back ideas');
// The bubbles are not running: no seats exist, so nobody can reach a room or the share endpoints.
await (await import('../lib/circles/schema.js')).circlesSchema(q);
ok((await q(`SELECT count(*)::int n FROM cx_members`))[0].n === 0, 'no bubble seats exist (as on production today)');
for (const a of ['share', 'unshare', 'room']) { r = await route(circles, `/api/circles?path=api/${a}`, { method: a === 'room' ? 'GET' : 'POST', body: a === 'room' ? undefined : { post_id: 1, as: 'anonymous', consent: true } }); ok(r.status === 401, `api/${a} needs a bubble seat (401)`); }
r = await route(circles, '/api/circles?path=cron', { headers: { authorization: 'Bearer cron-secret-for-tests' } });
ok(r.status === 200 && JSON.parse(r.text).engine === 'off', 'the daily cron reports engine off');
ok((await q(`SELECT count(*)::int n FROM comments WHERE kind='bubble'`))[0].n === 0, 'nothing shared, nothing published');
console.log(`ALL ${pass} PRODUCTION-SHAPE CHECKS PASSED`);
process.exit(0);
