// Personal invitation links at scale (Kevin t979u, 22 Nov 2026): 2,000 links, each a personal login.
// Run: node scripts/test_invite_scale.mjs   (in-memory database, no email, CIRCLES_ENGINE stays off)
import assert from 'node:assert/strict';
process.env.PGLITE_DIR = 'memory://';
process.env.SESSION_SECRET ||= 'test-secret-for-circles-0123456789';
process.env.ADMIN_PASSWORD ||= 'admin-password-for-tests-0123';
process.env.CIRCLES_TEST_MODE = '1';
for (const k of ['DATABASE_URL', 'POSTGRES_URL', 'TURNSTILE_SECRET_KEY', 'RESEND_API_KEY', 'CIRCLES_ENGINE', 'VERCEL_ENV', 'CIRCLES_EMAIL_ALLOWLIST']) delete process.env[k];
const { db } = await import('../lib/core.js');
const { circlesSchema } = await import('../lib/circles/schema.js');
const A = await import('../lib/circles/api.js');
const E = await import('../lib/circles/engine.js');
const INV = await import('../lib/circles/invites.js');
const R = await import('../lib/circles/reminders.js');
const T = await import('../lib/circles/time.js');
const { seeded } = await import('../lib/circles/relay.js');
const q = await db(); await circlesSchema(q);
let pass = 0; const ok = (c, m) => { assert.ok(c, m); pass++; console.log('PASS ' + m); };
let ipN = 0;
function call({ method = 'GET', url = '/', body, headers = {} } = {}) {
  return new Promise(async resolve => {
    const data = body === undefined ? '' : body;
    const req = { method, url, headers: { host: 'preview.test', 'x-forwarded-proto': 'https', 'x-forwarded-for': '10.2.' + (++ipN % 250) + '.1', 'content-type': 'application/x-www-form-urlencoded', ...headers }, socket: { remoteAddress: '127.0.0.1' },
      async *[Symbol.asyncIterator]() { if (data) yield data; } };
    const h = {}; const res = { statusCode: 200, setHeader: (k, v) => { h[k.toLowerCase()] = v; }, getHeader: k => h[k.toLowerCase()], end: s => resolve({ status: res.statusCode, headers: h, text: s || '' }) };
    await A.handle(req, res);
  });
}
const route = (p, o = {}) => call({ ...o, url: `/api/circles?path=${encodeURIComponent(p)}${o.qs ? '&' + o.qs : ''}` });
const form = o => new URLSearchParams(o).toString();

// (a) bulk mint 2,000
const t0 = Date.now(); const minted = [];
for (let i = 0; i < 2000; i++) minted.push(await INV.mintInvite(q, { name: 'Guest ' + i, email: `guest${i}@example.org` }));
const ms = Date.now() - t0;
ok(new Set(minted.map(m => m.token)).size === 2000 && minted.every(m => /^[A-Za-z0-9_-]{32}$/.test(m.token)), `2,000 links minted, all different, 32-character tokens (${ms} ms)`);
ok((await q(`SELECT count(DISTINCT token_hash)::int n FROM cx_invites`))[0].n === 2000, '2,000 distinct stored hashes, no collisions (raw tokens are never stored)');
ok(!(await q(`SELECT 1 FROM cx_invites WHERE token_hash = ANY($1)`, [minted.slice(0, 50).map(m => m.token)])).length, 'raw tokens do not appear in the database');
let found = 0; for (const m of minted.filter((_, i) => i % 40 === 0)) if ((await INV.findInvite(q, m.token))?.id === m.id) found++;
ok(found === 50, 'each sampled link finds exactly its own invitation');

// (b) opening never claims; Yes claims once; (c) concurrency
const G = minted.slice(0, 60);
await Promise.all(G.map(m => route('join', { qs: 'invite=' + m.token })));
ok((await q(`SELECT count(*)::int n FROM cx_invites WHERE status='claimed'`))[0].n === 0 && (await q(`SELECT count(*)::int n FROM cx_people`))[0].n === 0, '60 links opened at once: nothing claimed, nobody created');
const t1 = Date.now();
const presses = await Promise.all(G.flatMap(m => [1, 2, 3].map(() => route('join', { method: 'POST', body: form({ invite: m.token, lang: 'en' }), headers: { 'x-vercel-ip-country': 'AU' } }))));
ok(presses.every(r => r.status === 200 || r.status === 303), `180 presses at once (3 per link): all answered (${Date.now() - t1} ms)`);
ok((await q(`SELECT count(*)::int n FROM cx_invites WHERE status='claimed'`))[0].n === 60 && (await q(`SELECT count(*)::int n FROM cx_people`))[0].n === 60, '180 presses at once: exactly 60 claims, 60 people');
ok((await q(`SELECT count(*)::int n FROM cx_mail WHERE kind='posterity'`))[0].n === 60, '180 presses at once: exactly one welcome email each');
ok((await q(`SELECT count(*)::int n FROM cx_people WHERE status='active' AND invited_guest AND confirmed_at IS NOT NULL AND in_pool`))[0].n === 60, 'all 60 confirmed, invited, in the pool');

// the link afterwards: their login
{ const r = await route('join', { qs: 'invite=' + G[0].token });
  ok(r.status === 302 && r.headers.location === '/circles/manage?t=' + encodeURIComponent(G[0].token), 'before the draw: the same link returns them to their place');
  const m = await route('manage', { qs: 't=' + G[0].token });
  ok(m.status === 200 && m.text.includes('Guest 0') && /confirmed for week|not confirmed for week/.test(m.text), 'their place opens from the invitation link (greeting, weekly confirmation)');
  await route('available', { method: 'POST', body: form({ t: G[0].token, op: 'standing' }) });
  ok((await q(`SELECT avail_standing FROM cx_people WHERE email='guest0@example.org'`))[0].avail_standing, 'they can say "available every week" from the same link');
  const other = await route('join', { qs: 'invite=' + minted[100].token });
  ok(other.status === 200 && other.text.includes('Yes, I&#39;m available'), 'an unclaimed link is not a login: it shows the yes page');
  const m2 = await route('manage', { qs: 't=' + minted[100].token });
  ok(m2.status === 400, 'an unclaimed invitation token cannot open anyone’s place'); }
{ const bad = await route('join', { qs: 'invite=thisisnotarealinvitationtoken000' });
  ok(bad.status === 200 && bad.text.includes('not active, but you are very welcome'), 'unknown link: a friendly page and the open form');
  await INV.revokeInvite(q, minted[200].id);
  const rv = await route('join', { qs: 'invite=' + minted[200].token });
  ok(rv.status === 200 && rv.text.includes('not active, but you are very welcome'), 'revoked link: the same friendly page'); }

// reminders pick them up (dry run)
{ const r = await R.runReminders(q, { kind: 'dec31', base: 'https://x.test', dryRun: true });
  ok(r.would_send === 60, 'reminder dry run (31 Dec) lists all 60 claimed invitees');
  const j = await R.runReminders(q, { kind: 'jan1', base: 'https://x.test', dryRun: true });
  ok(j.would_send === 60, 'reminder dry run (1 Jan) lists them too'); }

// draw: engine logic called directly in the test database (CIRCLES_ENGINE is not involved)
const KIND5 = ['nation', 'student', 'faith', 'company', 'university'];
for (let i = 0; i < 15; i++) await q(`INSERT INTO cx_people(email,name,country,kind,org,status,confirmed_at,in_pool,waiting_since,policy_version,avail_for_week) VALUES($1,$2,$3,$4,$5,'active',now(),TRUE,now(),'t',1)`,
  [`inst${i}@org${i}.example`, 'Inst ' + i, ['FR', 'KE', 'IN', 'BR', 'JP'][i % 5], KIND5[i % 5], 'Org ' + i]);
await q(`UPDATE cx_people SET avail_for_week=1 WHERE invited_guest`);
// Weekly confirmation (4 Dec 2026): everyone available for week 1 has confirmed.
await q(`INSERT INTO cx_confirm(week_no, person_id, role) SELECT 1, id, 'judge' FROM cx_people WHERE avail_for_week=1 ON CONFLICT DO NOTHING`);
const now = new Date(T.weekOpens(1).getTime() + 5 * 60e3);
const d = await E.drawWeek(q, 1, { now, base: 'https://preview.test', mail: false, rand: seeded(5) });
const mem = await q(`SELECT m.person_id, m.seat, c.stream, c.id cid, p.invited_guest FROM cx_members m JOIN cx_circles c ON c.id=m.circle_id JOIN cx_people p ON p.id=m.person_id WHERE c.week_no=1`);
const guests = mem.filter(m => m.invited_guest);
ok(guests.length === 60 && new Set(guests.map(m => m.person_id)).size === 60, `draw: all 60 invited guests seated once (${d.invited} invited + ${d.open} open bubbles)`);
ok(guests.filter(m => m.seat === 'you').length === d.invited, 'each invited bubble holds one invited-guest seat');
const sizes = Object.values(mem.reduce((a, m) => ((a[m.cid] = (a[m.cid] || 0) + 1), a), {}));
ok(sizes.every(n => n >= 3 && n <= 5), 'bubbles of up to five, never fewer than three: ' + sizes.join(','));
{ const pid = guests[0].person_id; const n = +(await q(`SELECT email FROM cx_people WHERE id=$1`, [pid]))[0].email.match(/\d+/)[0];
  const r = await call({ url: `/api/circles?path=join&invite=${G[n].token}`, headers: { 'x-vercel-ip-country': 'AU' } });
  ok(r.status === 302 && r.headers.location === '/circles/room' && String(r.headers['set-cookie'] || '').includes('cx_m'), 'after the draw: the same link logs them straight into their bubble');
  const ck = [].concat(r.headers['set-cookie']).map(c => String(c).split(';')[0]).join('; ');
  const room = await route('api/room', { headers: { cookie: ck } });
  ok(room.status === 200 && /"members"/.test(room.text), 'their bubble room opens with that login'); }
console.log(`\n${pass} checks passed`);
process.exit(0);
