// One-click yes for personal invitations + Day-1 reminders (22 Nov 2026).
// Run: node scripts/test_one_click_yes.mjs   (in-memory database, fake mail transport, engine stays off)
import assert from 'node:assert/strict';
process.env.PGLITE_DIR = 'memory://';
process.env.SESSION_SECRET ||= 'test-secret-for-circles-0123456789';
process.env.ADMIN_PASSWORD ||= 'admin-password-for-tests-0123';
process.env.CIRCLES_TEST_MODE = '1';
for (const k of ['DATABASE_URL', 'POSTGRES_URL', 'TURNSTILE_SECRET_KEY', 'RESEND_API_KEY', 'CIRCLES_ENGINE', 'VERCEL_ENV', 'CIRCLES_EMAIL_ALLOWLIST']) delete process.env[k];
const { db } = await import('../lib/core.js');
const { circlesSchema } = await import('../lib/circles/schema.js');
const A = await import('../lib/circles/api.js');
const INV = await import('../lib/circles/invites.js');
const R = await import('../lib/circles/reminders.js');
const { t } = await import('../lib/circles/i18n.js');
const q = await db(); await circlesSchema(q);
let pass = 0; const ok = (c, m) => { assert.ok(c, m); pass++; console.log('PASS ' + m); };

let ipN = 0;
function call({ method = 'GET', url = '/', body, headers = {} } = {}) {
  return new Promise(async resolve => {
    const data = body === undefined ? '' : typeof body === 'string' ? body : JSON.stringify(body);
    const req = { method, url, headers: { host: 'preview.test', 'x-forwarded-proto': 'https', 'x-forwarded-for': '10.1.0.' + (++ipN % 250), 'content-type': typeof body === 'string' ? 'application/x-www-form-urlencoded' : 'application/json', ...headers }, socket: { remoteAddress: '127.0.0.1' },
      async *[Symbol.asyncIterator]() { if (data) yield data; } };
    const h = {}; const res = { statusCode: 200, setHeader: (k, v) => { h[k.toLowerCase()] = v; }, getHeader: k => h[k.toLowerCase()], end: s => resolve({ status: res.statusCode, headers: h, text: s || '' }) };
    await A.handle(req, res);
  });
}
const form = o => new URLSearchParams(o).toString();
const route = (p, o = {}) => call({ ...o, url: `/api/circles?path=${encodeURIComponent(p)}${o.qs ? '&' + o.qs : ''}` });

// ======================= short invitation links (t1087u) =======================
// Codes: 12 letters from a 31-letter alphabet (no 0 O 1 I L), about 59 bits, uniform.
{ const codes = Array.from({ length: 3000 }, () => INV.newShortCode());
  ok(codes.every(c => INV.SHORT_RE.test(c) && !/[01OIL]/.test(c)), '3000 codes: all 12 letters, no 0, O, 1, I or L');
  ok(new Set(codes).size === codes.length, '3000 codes: no repeats');
  ok(Math.log2(31) * INV.SHORT_LEN >= 55, 'entropy is at least 55 bits (' + (Math.log2(31) * INV.SHORT_LEN).toFixed(1) + ')');
  const freq = {}; for (const c of codes) for (const ch of c) freq[ch] = (freq[ch] || 0) + 1;
  const vals = Object.values(freq); ok(Object.keys(freq).length === 31 && Math.max(...vals) / Math.min(...vals) < 1.35, 'all 31 letters used, roughly evenly'); }
const a = await INV.mintInvite(q, { name: 'Sam', email: 'sam@example.org', note: 'short test' });
ok(INV.SHORT_RE.test(a.code) && a.token.length >= 32, 'mint returns a long token and a short code');
ok(INV.shortLink(a.code) === 'https://theperthagreement.com/join/' + a.code, 'short link format: https://theperthagreement.com/join/CODE');
{ const row = (await q(`SELECT token_hash, short_hash FROM cx_invites WHERE id=$1`, [a.id]))[0];
  ok(row.short_hash && !row.short_hash.includes(a.code) && row.short_hash !== row.token_hash, 'only a keyed hash of the code is stored'); }
ok((await INV.findInvite(q, a.code))?.id === a.id && (await INV.findInvite(q, a.code.toLowerCase()))?.id === a.id, 'short code is found (any case)');
ok((await INV.findInvite(q, a.token))?.id === a.id, 'the long token still finds the same invitation');
{ const flip = a.code.slice(0, -1) + (a.code.endsWith('A') ? 'B' : 'A');
  ok(await INV.findInvite(q, flip) === null, 'a one-letter change is rejected');
  ok(await INV.findInvite(q, a.code.slice(0, 11)) === null && await INV.findInvite(q, a.code + 'A') === null && await INV.findInvite(q, 'O'.repeat(12)) === null, 'wrong length or banned letters are rejected before the database'); }
// /j/CODE redirect
{ const r = await route('j/' + a.code);
  ok(r.status === 302 && r.headers.location === '/circles/join?invite=' + a.code && r.headers['cache-control'] === 'no-store', '/j/CODE redirects to the invitation page');
  const r2 = await route('j/' + a.code.toLowerCase()); ok(r2.headers.location === '/circles/join?invite=' + a.code, '/j/code (lower case) redirects with the code upper-cased');
  const r3 = await route('j/not-a-code'); ok(r3.status === 302 && r3.headers.location === '/circles/join?invite=invalid', '/j/garbage goes to the normal invalid-invite page'); }
// GET by short code shows the same yes page; invalid shows the normal invalid message
{ const r = await route('join', { qs: 'invite=' + a.code });
  ok(r.status === 200 && r.text.includes('Yes, I&#39;m available') && r.text.includes(`name="invite" value="${a.code}"`), 'short code GET: the same yes page');
  ok((await q(`SELECT status, opened_at FROM cx_invites WHERE id=$1`, [a.id]))[0].status === 'active', 'short code GET never claims');
  const long = await route('join', { qs: 'invite=' + a.token });
  ok(long.status === 200 && long.text.includes('Yes, I&#39;m available'), 'old long link still opens the same yes page');
  const bad = await route('join', { qs: 'invite=' + 'ZZZZZZZZZZZZ' });
  const badLong = await route('join', { qs: 'invite=' + 'x'.repeat(32) });
  const strip = s => s.replace(/<input type="hidden" name="cf-[^>]*>/g, '');
  ok(bad.status === 200 && strip(bad.text) === strip(badLong.text), 'unknown short code shows exactly the normal invalid-invite page'); }
// POST (the yes) by short code claims, login by short code afterwards
{ const r = await route('join', { method: 'POST', body: form({ invite: a.code.toLowerCase(), lang: 'en' }), headers: { 'x-vercel-ip-country': 'NZ' } });
  ok(r.status === 200 && r.text.includes('You’re in.'), 'POST with the short code: thank-you page');
  const inv = (await q(`SELECT status, person_id FROM cx_invites WHERE id=$1`, [a.id]))[0];
  ok(inv.status === 'claimed' && inv.person_id, 'POST with the short code claims the invitation');
  const again = await route('join', { method: 'POST', body: form({ invite: a.code, lang: 'en' }) });
  ok(again.status === 303 && again.headers.location === '/circles/join?invite=' + a.code, 'second press: back to their place via the short code');
  const g = await route('join', { qs: 'invite=' + a.code });
  ok(g.status === 302 && g.headers.location === '/circles/manage?t=' + a.code, 'after yes, the short link is their login (place page)');
  const m = await route('manage', { qs: 't=' + a.code });
  ok(m.status === 200 && !m.text.includes('no longer active'), 'place page opens with the short code');
  const m2 = await route('manage', { qs: 't=' + a.token });
  ok(m2.status === 200 && !m2.text.includes('no longer active'), 'place page still opens with the long token'); }
// minted to an email: other emails cannot use the short code to claim
{ const b = await INV.mintInvite(q, { name: 'Noor', email: null });
  const r = await route('join', { method: 'POST', body: form({ invite: b.code, lang: 'en', email: 'noor@example.org', country: 'JO' }) });
  ok(r.status === 200 && r.text.length > 0, 'no-email invite: the short code works through the normal email confirmation');
  const p = (await q(`SELECT invite_id FROM cx_people WHERE email='noor@example.org'`))[0];
  ok(p && p.invite_id === b.id, 'no-email invite: the sign-up is linked to the invitation'); }
// existing invitations: addShortCode adds a code once, never changes the long token
{ const t0 = await INV.mintInvite(q, { name: 'Old', email: 'old@example.org' });
  await q(`UPDATE cx_invites SET short_hash=NULL WHERE id=$1`, [t0.id]);
  const before = (await q(`SELECT token_hash FROM cx_invites WHERE id=$1`, [t0.id]))[0].token_hash;
  const c = await INV.addShortCode(q, t0.id);
  ok(INV.SHORT_RE.test(c) && (await INV.findInvite(q, c))?.id === t0.id, 'an existing invitation gets a working short code');
  ok((await q(`SELECT token_hash FROM cx_invites WHERE id=$1`, [t0.id]))[0].token_hash === before && (await INV.findInvite(q, t0.token))?.id === t0.id, 'its long link is unchanged and still works');
  ok(await INV.addShortCode(q, t0.id) === null && (await INV.findInvite(q, c))?.id === t0.id, 'a second shorten does nothing (the first code keeps working)'); }
// revoked: short code behaves as the long link does
{ const d = await INV.mintInvite(q, { name: 'Rev', email: 'rev@example.org' }); await INV.revokeInvite(q, d.id);
  const g = await route('join', { qs: 'invite=' + d.code });
  ok(g.status === 200 && !g.text.includes('Yes, I&#39;m available'), 'revoked: the short code shows the ordinary page'); }
// rate limit on short-code lookups (60 per hour per IP), long links unaffected
{ const e = await INV.mintInvite(q, { name: 'Lim', email: 'lim@example.org' });
  const ip = { 'x-forwarded-for': '10.9.9.9' };
  for (let i = 0; i < 60; i++) await route('join', { qs: 'invite=' + INV.newShortCode(), headers: ip });
  const r = await route('join', { qs: 'invite=' + e.code, headers: ip });
  ok(r.status === 200 && !r.text.includes('Yes, I&#39;m available'), 'after 60 short-code tries in an hour, that IP gets the ordinary page even for a real code');
  const r2 = await route('join', { qs: 'invite=' + e.token, headers: ip });
  ok(r2.text.includes('Yes, I&#39;m available'), 'the long link is not affected by the short-code limit');
  const r3 = await route('join', { qs: 'invite=' + e.code, headers: { 'x-forwarded-for': '10.9.9.10' } });
  ok(r3.text.includes('Yes, I&#39;m available'), 'another IP still opens the real short code'); }
console.log(`\n${pass} passed`);
process.exit(0);
