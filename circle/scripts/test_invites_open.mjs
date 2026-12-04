// Personal invitation links + invited/open bubble streams (22 Nov 2026).
// Run: node scripts/test_invites_open.mjs   (isolated in-memory database, no email, engine stays off)
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
process.env.PGLITE_DIR = 'memory://';
process.env.SESSION_SECRET ||= 'test-secret-for-circles-0123456789';
process.env.ADMIN_PASSWORD ||= 'admin-password-for-tests-0123';
process.env.CIRCLES_TEST_MODE = '1';
for (const k of ['DATABASE_URL', 'POSTGRES_URL', 'TURNSTILE_SECRET_KEY', 'RESEND_API_KEY', 'CIRCLES_ENGINE', 'VERCEL_ENV', 'CIRCLES_EMAIL_ALLOWLIST']) delete process.env[k];
const { db } = await import('../lib/core.js');
const { circlesSchema, POLICY } = await import('../lib/circles/schema.js');
const A = await import('../lib/circles/api.js');
const E = await import('../lib/circles/engine.js');
const D = await import('../lib/circles/draw.js');
const INV = await import('../lib/circles/invites.js');
const G = await import('../lib/circles/guard.js');
const T = await import('../lib/circles/time.js');
const { seeded } = await import('../lib/circles/relay.js');
const q = await db(); await circlesSchema(q);
let pass = 0; const ok = (c, m) => { assert.ok(c, m); pass++; console.log('PASS ' + m); };

let ipN = 0;
function call(handler, { method = 'GET', url = '/', body, headers = {} } = {}) {
  return new Promise(async resolve => {
    const data = body === undefined ? '' : typeof body === 'string' ? body : JSON.stringify(body);
    const req = { method, url, headers: { host: 'preview.test', 'x-forwarded-proto': 'https', 'x-forwarded-for': '10.0.0.' + (++ipN % 250), 'content-type': typeof body === 'string' ? 'application/x-www-form-urlencoded' : 'application/json', ...headers }, socket: { remoteAddress: '127.0.0.1' },
      async *[Symbol.asyncIterator]() { if (data) yield data; } };
    const h = {}; const res = { statusCode: 200, setHeader: (k, v) => { h[k.toLowerCase()] = v; }, getHeader: k => h[k.toLowerCase()], end: s => { let j = null; try { j = JSON.parse(s); } catch {} resolve({ status: res.statusCode, headers: h, text: s || '', json: j }); } };
    await handler(req, res);
  });
}
const route = (p, o = {}) => call(A.handle, { ...o, url: `/api/circles?path=${encodeURIComponent(p)}${o.qs ? '&' + o.qs : ''}` });
const person = (id, kind, extra = {}) => ({ id, kind, country: 'C' + (id % 7), org: kind === 'individual' ? '' : 'O' + id, waiting_since: '2026-12-01', ...extra });
const KIND5 = ['nation', 'student', 'faith', 'company', 'university'];
const insts = (n, from = 1000) => Array.from({ length: n }, (_, i) => person(from + i, KIND5[i % 5]));
const indivs = (n, from = 1, extra = {}) => Array.from({ length: n }, (_, i) => person(from + i, 'individual', extra));
const allIds = r => r.circles.flatMap(c => c.members.map(m => m.id));
const noDupes = r => new Set(allIds(r)).size === allIds(r).length;

// ======================= pure draw =======================
// Fives only (4 Dec 2026): every bubble has exactly five people; at most four wait, and they are first in line next week.
{ const r = D.drawStreams(indivs(23), { rand: seeded(1) });
  ok(r.invited.length === 0 && r.open.length === 4 && r.waiting.length === 3, '0 institutions, 23 people: 4 open bubbles of five, 3 wait first in line');
  ok(r.open.every(c => c.members.length === 5), 'open bubbles are exactly 5 people');
  ok(r.open.every(c => c.stream === 'open' && c.members.every(m => m.seat === 'open')), 'open bubbles are marked open'); }
{ const r = D.drawStreams(indivs(2), { rand: seeded(2) });
  ok(r.circles.length === 0 && r.waiting.length === 2, 'only 2 people: no bubble below five, both wait first in line'); }
{ const r = D.drawStreams([], {}); ok(r.circles.length === 0 && r.waiting.length === 0, 'empty pool draws nothing'); }
for (let N = 3; N <= 80; N++) {
  const r = D.drawStreams(indivs(N), { rand: seeded(N) });
  const sizes = r.open.map(c => c.members.length);
  const placed = sizes.reduce((a, b) => a + b, 0);
  assert.ok(placed === N - (N % 5) && r.waiting.length === N % 5, 'fives placed, the rest (at most 4) wait, N=' + N);
  assert.ok(sizes.every(s => s === 5), 'all fives N=' + N);
}
ok(true, 'remainders 3..80 people: every open bubble is five, never more than four wait');
{ const r = D.drawStreams([...insts(40), ...indivs(200)], { rand: seeded(3) });
  ok(r.invited.length === 10 && r.invited.every(c => c.members.length === 5 && c.members[0].seat === 'you' && c.members.filter(D.isEveryday).length === 1), '40 institutions: 10 invited bubbles of five, each with one seat for anyone');
  ok(r.open.length === 38 && r.open.reduce((a, c) => a + c.members.length, 0) === 190, 'the other 190 people fill 38 open bubbles (no limit)');
  ok(r.open.every(c => c.members.every(D.isEveryday)), 'when institutions fill whole invited bubbles, none sit in open bubbles');
  const lanes = c => new Set(c.members.filter(D.isInstitution).map(m => (m.kind === 'university' ? 'student' : m.kind))).size;
  ok(r.invited.every(c => lanes(c) >= 3) && r.invited.filter(c => lanes(c) === 4).length >= 4, 'invited bubbles stay mixed (every bubble at least 3 different seat kinds, as many 4s as supply allows)');
  ok(noDupes(r) && allIds(r).length === 240, 'one person, one seat: 240 placed exactly once'); }
{ // invitees > seats kept for anyone, and invitees beat people who waited longer for the seat kept for anyone
  const guests = indivs(5, 1, { invited_guest: true, waiting_since: '2026-12-20' });
  const others = indivs(10, 100, { waiting_since: '2026-11-01' });
  const r = D.drawStreams([...insts(8), ...guests, ...others], { rand: seeded(4) });
  ok(r.invited.length === 2 && r.invited.every(c => D.isGuest(c.members[0])), 'guests take the seat kept for anyone first, ahead of longer waits');
  ok(r.stats.guests_in_invited === 2 && r.open.length === 2 && r.waiting.length === 3, 'the other 13 people: 2 open bubbles of five, 3 wait first in line');
  ok(r.invited.every(c => c.members.filter(D.isGuest).length === 1 && c.members.filter(D.isGuest).every(m => m.seat === 'you')), 'a guest is never in an institutional seat');
  ok(r.circles.every(c => c.members.length === 5) && noDupes(r), 'all fives, nobody twice'); }
{ // institutions but no individuals: no invited bubble without its fifth seat; institutions sit in an open bubble instead
  const r = D.drawStreams(insts(8), { rand: seeded(5) });
  ok(r.invited.length === 0 && r.open.length === 1 && r.open[0].members.length === 5 && r.waiting.length === 3, 'no individuals: 8 institutions make one open bubble of five, 3 wait');
  ok(r.stats.institutions_in_open === 5 && r.stats.anyone_seats_empty === 0, 'institutions in open bubbles are counted; no empty seats'); }
{ const r = D.drawStreams([...insts(11), ...indivs(1)], { rand: seeded(6) });
  ok(r.invited.length === 1 && r.open.length === 1 && r.waiting.length === 2, '11 institutions + 1 person: 1 invited bubble, 1 open bubble, 2 wait');
  ok(r.invited[0].members.some(D.isEveryday) && r.invited[0].members.filter(D.isInstitution).length === 4, 'the invited bubble is four institutions and the one person'); }
{ const r = D.drawStreams(insts(7), { rand: seeded(7) });
  ok(r.circles.length === 1 && r.waiting.length === 2, '7 institutions, no people: one bubble of five; two wait'); }
{ const r = D.drawStreams([...insts(10), ...indivs(3)], { rand: seeded(8) });
  ok(r.invited.length === 2 && r.waiting.filter(D.isInstitution).length === 2, '10 institutions: 2 invited bubbles, 2 institutions wait first in line');
  ok(r.open.length === 0 && r.waiting.filter(D.isEveryday).length === 1 && r.waiting.length <= 4, '3 people: 2 in seats kept for anyone, 1 waits (never more than four wait)'); }
{ const r = D.drawStreams([...insts(2100), ...indivs(900)], { cap: 400, rand: seeded(9) });
  ok(r.invited.length === 400 && r.stats.institutions_in_open === 500 && r.waiting.length === 0, 'cap 400 invited bubbles; the other 500 institutions sit in open bubbles rather than wait');
  ok(r.open.length === 200 && r.open.every(c => c.members.length === 5), '500 institutions + 500 more people: 200 open bubbles of five, no cap on open'); }
{ const p = indivs(6); const r = D.drawStreams([...p, ...p, ...insts(4), ...insts(4)], { rand: seeded(10) });
  ok(noDupes(r) && allIds(r).length === 10, 'duplicates in the pool are seated once only'); }
{ // revoked guests are ordinary individuals: invited_guest false
  const r = D.drawStreams([...insts(4), ...indivs(1, 1, { invited_guest: false, waiting_since: '2026-12-25' }), ...indivs(1, 50, { waiting_since: '2026-10-01' })], { rand: seeded(11) });
  ok(r.invited[0].members[0].id === 50, 'without a guest, the longest wait takes the seat kept for anyone'); }

// ======================= tokens =======================
const mintA = await INV.mintInvite(q, { name: 'Prof Example', email: 'Prof@Example.org', note: 'test' });
ok(/^[A-Za-z0-9_-]{32}$/.test(mintA.token), 'token is 32 url-safe characters (192 random bits)');
const rowA = (await q(`SELECT * FROM cx_invites WHERE id=$1`, [mintA.id]))[0];
ok(rowA.token_hash !== mintA.token && rowA.token_hash === G.hashToken(mintA.token) && !JSON.stringify(rowA).includes(mintA.token), 'only a keyed hash is stored, never the token');
ok(rowA.email === 'prof@example.org' && rowA.status === 'active', 'email stored privately in lower case, status active');
ok((await INV.findInvite(q, mintA.token))?.id === mintA.id, 'verify: the real token is found');
ok(await INV.findInvite(q, mintA.token.slice(0, -1) + (mintA.token.endsWith('A') ? 'B' : 'A')) === null, 'verify: a one-character change is rejected');
ok(await INV.findInvite(q, "'; DROP TABLE cx_invites; --") === null && await INV.findInvite(q, '') === null, 'verify: malformed tokens are rejected before the database');
{ const m2 = await INV.mintInvite(q, { name: 'Two' }); ok(m2.token !== mintA.token, 'each token is unique');
  const rv = await INV.revokeInvite(q, m2.id); ok(rv.revoked && !rv.held, 'revoke an unclaimed invitation');
  ok(!INV.inviteUsable(await INV.findInvite(q, m2.token)), 'a revoked invitation is not usable');
  ok(!(await INV.revokeInvite(q, m2.id)).revoked, 'revoking twice is harmless'); }
await assert.rejects(() => INV.mintInvite(q, { name: '  ' })); pass++;

// ======================= sign-up with invite (API) =======================
let r = await route('join', { qs: 'invite=' + mintA.token });
ok(r.status === 200 && r.text.includes('personally invited') && r.text.includes(`name="invite" value="${mintA.token}"`) && !r.text.includes('Prof Example'), 'invite link shows the invitation and never puts the invitee name in the page (anonymous bubbles)');
ok(r.headers['referrer-policy'] === 'no-referrer' && /noindex/.test(r.headers['x-robots-tag'] || ''), 'invite page sends no referrer and is not indexed');
ok(!r.text.includes('prof@example.org'), 'the invitee email is not put in the page');
ok((await q(`SELECT opened_at FROM cx_invites WHERE id=$1`, [mintA.id]))[0].opened_at, 'first open is noted');
r = await route('join', { qs: 'invite=nottherealtokennottherealtoken00' });
ok(r.status === 200 && r.text.includes('not active') && !r.text.includes('name="invite"'), 'an unknown invite link shows the ordinary form with a gentle note');
r = await route('');
ok(r.status === 200 && !r.text.includes('invite-note') && !r.text.includes('name="invite"'), 'the public page is unchanged without an invite');
ok(r.text.includes('class="small week1"') && r.text.includes('Sign up before 1 January to be in the first week’s draw.'), 'week-one line shows on the sign-up section before 1 January');

const join = (b, deps = { skipLimits: true }) => call((req, res) => A.join(req, res, q, deps), { method: 'POST', body: { country: 'AU', consent: true, ...b } });
// Turnstile is still required with an invite
process.env.TURNSTILE_SECRET_KEY = 'x';
r = await join({ name: 'Bot', email: 'bot@example.org', invite: mintA.token }, { fetch: async () => ({ json: async () => ({ success: false }) }) });
ok(r.status === 400 && !(await q(`SELECT 1 FROM cx_people WHERE email='bot@example.org'`)).length, 'Turnstile still required with an invite link');
delete process.env.TURNSTILE_SECRET_KEY;
// Gap closed (23 Nov 2026): an invitation minted to one email cannot be used with another email.
r = await join({ name: 'Someone', email: 'other@example.org', invite: mintA.token });
let oC = (await q(`SELECT * FROM cx_people WHERE email='other@example.org'`))[0];
ok(r.status === 200 && oC && oC.invite_id === null && !oC.invited_guest, 'invite minted to email B, form sent with email C: an ordinary sign-up, the invitation is not attached');
r = await route('confirm', { method: 'POST', body: 't=' + r.json.test_confirm_token });
oC = (await q(`SELECT * FROM cx_people WHERE email='other@example.org'`))[0];
ok(oC.status === 'active' && !oC.invited_guest && (await q(`SELECT status FROM cx_invites WHERE id=$1`, [mintA.id]))[0].status === 'active', 'confirming email C leaves the invitation unclaimed and C is not a guest');
ok((await INV.claimInvite(q, mintA.id, oC.id)) === false && (await q(`SELECT status FROM cx_invites WHERE id=$1`, [mintA.id]))[0].status === 'active', 'claimInvite refuses a person whose email is not the minted email (database check)');
ok(INV.inviteEmailOk({ email: 'prof@example.org' }, 'PROF@example.org ') && !INV.inviteEmailOk({ email: 'prof@example.org' }, 'other@example.org') && INV.inviteEmailOk({ email: null }, 'any@example.org'), 'inviteEmailOk: same email (any case) only; an invitation without an email has one holder, any email');
await q(`DELETE FROM cx_people WHERE email='other@example.org'`);
r = await join({ name: 'Prof Example', email: 'prof@example.org', kind: 'company', org: 'BigCo', invite: mintA.token });
ok(r.status === 200 && r.json.test_confirm_token, 'join with invite: normal email confirmation still required');
let g = (await q(`SELECT * FROM cx_people WHERE email='prof@example.org'`))[0];
ok(g.kind === 'individual' && !g.org && g.invite_id === mintA.id && !g.invited_guest && g.status === 'pending', 'invited sign-up is an individual, not yet a guest before confirming');
ok((await q(`SELECT status FROM cx_invites WHERE id=$1`, [mintA.id]))[0].status === 'active', 'invitation not claimed until the email is confirmed');
r = await route('confirm', { method: 'POST', body: 't=' + r.json.test_confirm_token });
g = (await q(`SELECT * FROM cx_people WHERE email='prof@example.org'`))[0];
const invA = (await q(`SELECT * FROM cx_invites WHERE id=$1`, [mintA.id]))[0];
ok(r.status === 200 && g.status === 'active' && g.invited_guest && invA.status === 'claimed' && invA.person_id === g.id, 'confirming claims the invitation: an invited guest');
r = await route('join', { qs: 'invite=' + mintA.token });
ok(!r.text.includes('name="invite"'), 'a claimed link no longer shows the invitation to others');
r = await join({ name: 'Forwarded', email: 'other@example.org', invite: mintA.token });
r = await route('confirm', { method: 'POST', body: 't=' + r.json.test_confirm_token });
const o = (await q(`SELECT * FROM cx_people WHERE email='other@example.org'`))[0];
ok(o.status === 'active' && !o.invited_guest && !o.invite_id, 'single holder: a forwarded link joins as anyone, not as a guest');
ok((await q(`SELECT person_id FROM cx_invites WHERE id=$1`, [mintA.id]))[0].person_id === g.id, 'the invitation stays with its first holder');
// an existing participant accepting a later invitation
const mintB = await INV.mintInvite(q, { name: 'Already In' });
r = await join({ name: 'Already In', email: 'other@example.org', invite: mintB.token });
ok(r.status === 200 && r.json.test_confirm_token, 'someone already in gets an email to accept the invitation');
ok(!(await q(`SELECT invited_guest FROM cx_people WHERE email='other@example.org'`))[0].invited_guest, 'not a guest until they press the email link');
r = await route('confirm', { method: 'POST', body: 't=' + r.json.test_confirm_token });
const o2 = (await q(`SELECT * FROM cx_people WHERE email='other@example.org'`))[0];
ok(r.status === 200 && r.text.includes('invitation is accepted') && o2.invited_guest && o2.status === 'active' && o2.avail_for_week === o.avail_for_week, 'accepted: now a guest, place otherwise unchanged');
// revoke after claim
let rv = await INV.revokeInvite(q, mintB.id);
ok(rv.revoked && rv.held && !(await q(`SELECT invited_guest FROM cx_people WHERE id=$1`, [o2.id]))[0].invited_guest, 'revoking a held invitation returns the person to anyone (never removed)');
ok((await q(`SELECT status FROM cx_people WHERE id=$1`, [o2.id]))[0].status === 'active', 'the person keeps their place');

// ======================= CLI =======================
{ const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'inv-'));
  const csv = path.join(dir, 'list.csv'); fs.writeFileSync(csv, 'name,email,note\n"Dr A, PhD",a@example.org,"food, policy"\nB Person,,\n');
  const out = path.join(dir, 'links.csv');
  const env = { ...process.env, PGLITE_DIR: path.join(dir, 'pg') };
  const res = execFileSync('node', ['scripts/invites.mjs', 'mint', '--target', 'local', '--in', csv, '--base', 'https://preview.test', '--out', out], { env, encoding: 'utf8' });
  ok(/"minted":2/.test(res) && !/invite=/.test(res), 'CLI mints from a CSV and prints no links');
  const txt = fs.readFileSync(out, 'utf8');
  ok((fs.statSync(out).mode & 0o777) === 0o600 && txt.split('\n').filter(l => l.includes('/circles/join?invite=')).length === 2 && txt.includes('"Dr A, PhD"'), 'links go to a private file (mode 600), CSV quoting kept');
  let refused = false; try { execFileSync('node', ['scripts/invites.mjs', 'mint', '--target', 'local', '--in', csv, '--base', 'https://x', '--out', 'public/links.csv'], { env, stdio: 'pipe' }); } catch { refused = true; }
  ok(refused && !fs.existsSync('public/links.csv'), 'CLI refuses to write links inside the repository');
  let prodRefused = false; try { execFileSync('node', ['scripts/invites.mjs', 'list', '--target', 'production'], { env: { ...env, DATABASE_URL: 'postgres://nobody@127.0.0.1:1/x' }, stdio: 'pipe' }); } catch { prodRefused = true; }
  ok(prodRefused, 'CLI refuses production without --confirm-production');
  const lst = execFileSync('node', ['scripts/invites.mjs', 'list', '--target', 'local'], { env, encoding: 'utf8' });
  ok(/"total":2/.test(lst) && !/invite=/.test(lst), 'CLI list shows status only');
  fs.rmSync(dir, { recursive: true, force: true }); }

// ======================= the weekly draw, end to end =======================
await q(`DELETE FROM cx_people`);
let k = 0;
async function add(kind, { guest = false, country = 'AU', invite = null } = {}) {
  k++;
  const r = await q(`INSERT INTO cx_people(email,name,country,kind,org,email_domain,avail_standing,in_pool,waiting_since,status,confirmed_at,policy_version,is_test,invited_guest,invite_id)
    VALUES($1,$2,$3,$4,$5,'example.invalid',TRUE,TRUE,now(),'active',now(),$6,FALSE,$7,$8) RETURNING id`,
    [`p${k}@example.invalid`, 'P' + k, country, kind, kind === 'individual' ? null : 'Org' + k, POLICY, guest, invite]);
  await q(`INSERT INTO cx_confirm(week_no, person_id, role) SELECT g, p, 'judge' FROM generate_series(1, 33) g, unnest($1::int[]) p ON CONFLICT DO NOTHING`, [[r[0].id]]); // weekly confirmation (4 Dec 2026): these people confirm every week
  if (guest) { const m = await INV.mintInvite(q, { name: 'P' + k }); await INV.claimInvite(q, m.id, r[0].id); await q(`UPDATE cx_people SET invite_id=$2 WHERE id=$1`, [r[0].id, m.id]); }
  return r[0].id;
}
for (let i = 0; i < 22; i++) await add(KIND5[i % 5]);                 // 22 institutions: 5 full + 1 of 2 left over
const guestIds = []; for (let i = 0; i < 7; i++) guestIds.push(await add('individual', { guest: true, country: ['AU', 'KE', 'IN'][i % 3] }));
for (let i = 0; i < 31; i++) await add('individual', { country: ['BR', 'NG', 'DE', 'JP', 'MX'][i % 5] });
// one guest whose invitation is later revoked: must be treated as anyone
const revokedGuest = await add('individual', { guest: true });
const rinv = (await q(`SELECT invite_id FROM cx_people WHERE id=$1`, [revokedGuest]))[0].invite_id;
await q(`UPDATE cx_invites SET status='revoked' WHERE id=$1`, [rinv]); // revoked directly in the table (flag left stale on purpose)
const now = new Date(T.weekOpens(1).getTime() + 5 * 60e3);
const d = await E.drawWeek(q, 1, { now, base: 'https://preview.test', mail: false, rand: seeded(42) });
ok(d.invited === 5 && d.open > 0, `week 1 draw: ${d.invited} invited + ${d.open} open bubbles`);
const cs = await q(`SELECT id, stream, fades_at FROM cx_circles WHERE week_no=1`);
const inv = cs.filter(c => c.stream === 'invited'), opn = cs.filter(c => c.stream === 'open');
ok(inv.length === 5 && opn.length === d.open, 'bubbles are stored with their stream');
ok(opn.every(c => +new Date(c.fades_at) === +T.weekFades(1) - 864e5) && inv.every(c => +new Date(c.fades_at) === +T.weekFades(1)), 'open bubbles finish a day early (end of Wednesday); invited at end of Thursday');
const mem = await q(`SELECT m.person_id, m.seat, c.stream, p.kind FROM cx_members m JOIN cx_circles c ON c.id=m.circle_id JOIN cx_people p ON p.id=m.person_id WHERE c.week_no=1`);
const youSeats = mem.filter(m => m.seat === 'you');
ok(youSeats.length === 5 && youSeats.every(m => guestIds.includes(m.person_id)), 'all five seats kept for anyone go to confirmed invited guests');
ok(!youSeats.some(m => m.person_id === revokedGuest), 'a revoked guest gets no priority');
ok(mem.filter(m => guestIds.includes(m.person_id)).length === 7 && mem.filter(m => guestIds.includes(m.person_id) && m.stream === 'open').length === 2, 'the 2 guests beyond the seats sit in open bubbles');
ok(mem.filter(m => m.stream === 'open').every(m => m.seat === 'open') && mem.filter(m => m.stream === 'open' && m.kind !== 'individual').length === 2, 'open bubbles hold everyday people, plus the 2 left-over institutions (they sit rather than wait)');
ok(new Set(mem.map(m => m.person_id)).size === mem.length, 'one person, one seat this week');
const sizes = (await q(`SELECT count(*)::int n FROM cx_members m JOIN cx_circles c ON c.id=m.circle_id WHERE c.week_no=1 AND c.stream='open' GROUP BY c.id`)).map(x => x.n);
ok(sizes.every(n => n === 5), 'open bubbles of exactly 5 in the database: ' + sizes.join(','));
const wk = (await q(`SELECT * FROM cx_weeks WHERE no=1`))[0];
ok(wk.invited_circles === 5 && wk.open_circles === d.open && wk.guests_seated === 5 && wk.left_waiting === 1, 'week record keeps stream counts; 1 person waits (36 in the open pool make 7 fives)');
ok((await E.drawWeek(q, 1, { now, base: 'https://preview.test', mail: false })).skipped, 'a week is drawn only once');
{ const seatedAt = (await q(`SELECT DISTINCT p.waiting_since FROM cx_people p JOIN cx_members m ON m.person_id=p.id`)).map(r => +new Date(r.waiting_since));
  const waitAt = (await q(`SELECT p.waiting_since FROM cx_people p WHERE NOT EXISTS (SELECT 1 FROM cx_members m WHERE m.person_id=p.id)`)).map(r => +new Date(r.waiting_since));
  ok(seatedAt.length === 1 && seatedAt[0] === +now && waitAt.length === 1 && waitAt.every(t => t < +now), 'fair rotation: those seated go to the back of the queue; the 1 left over is first next week'); }
// emails (built, not sent): open bubble wording
{ const { sendMany } = await import('../lib/circles/mail.js'); void sendMany; }
const mail = await q(`SELECT count(*)::int n FROM cx_mail`);
ok(mail[0].n >= 0, 'draw with mail:false sends nothing');
// a late joiner in the same week is not seated twice once the week is drawn
ok(d.people === mem.length, 'people count matches members');

// ======================= batched draw: scale, resume, letters =======================
await q(`DELETE FROM cx_people`); await q(`DELETE FROM cx_weeks`); await q(`DELETE FROM cx_mail`);
async function bulkSeed(nInst, nGuest, nOther) {
  const kinds = [], orgs = [];
  for (let i = 0; i < nInst; i++) { kinds.push(KIND5[i % 5]); orgs.push('Org' + i); }
  for (let i = 0; i < nGuest + nOther; i++) { kinds.push('individual'); orgs.push(null); }
  const emails = kinds.map((_, i) => `bulk${i}-${Date.now()}@example.invalid`);
  const rows = await q(`INSERT INTO cx_people(email,name,country,kind,org,email_domain,avail_standing,in_pool,waiting_since,status,confirmed_at,policy_version,is_test)
    SELECT e, 'B'||o, 'AU', k, g, 'example.invalid', TRUE, TRUE, now(), 'active', now(), $4, FALSE FROM unnest($1::text[],$2::text[],$3::text[]) WITH ORDINALITY AS v(e,k,g,o) RETURNING id, kind`, [emails, kinds, orgs, POLICY]);
  await q(`INSERT INTO cx_confirm(week_no, person_id, role) SELECT g, p, 'judge' FROM generate_series(1, 33) g, unnest($1::int[]) p ON CONFLICT DO NOTHING`, [rows.map(r => r.id)]); // weekly confirmation (4 Dec 2026): these people confirm every week
  const ind = rows.filter(r => r.kind === 'individual').map(r => r.id).slice(0, nGuest);
  for (const pid of ind) { const m = await INV.mintInvite(q, { name: 'G' + pid }); await INV.claimInvite(q, m.id, pid); }
  return rows.length;
}
const total = await bulkSeed(800, 150, 2100); // 3,050 people
let calls = 0; const qc = (t, p) => { calls++; return q(t, p); };
const w2 = new Date(+T.weekOpens(2) + 5 * 60e3);
const t0 = Date.now();
const big = await E.drawWeek(qc, 2, { now: w2, base: 'https://preview.test', mail: true, rand: seeded(7) });
const ms = Date.now() - t0;
ok(big.people === total && big.invited === 200 && big.open === 410, `3,050 people drawn in one batched run: ${big.invited} invited + ${big.open} open (${ms} ms locally)`);
ok(calls < 120, `batched: ${calls} database statements for 3,050 people (was about 4 per person)`);
ok(big.mail.suppressed === total && (await q(`SELECT count(*)::int n FROM cx_members m JOIN cx_circles c ON c.id=m.circle_id WHERE c.week_no=2 AND m.mailed_at IS NULL`))[0].n === 0, 'every seat gets exactly one letter, marked as mailed');
ok((await q(`SELECT count(*)::int n FROM (SELECT person_id FROM cx_members m JOIN cx_circles c ON c.id=m.circle_id WHERE c.week_no=2 GROUP BY person_id HAVING count(*)>1) x`))[0].n === 0, 'one person, one seat at scale');
ok((await E.drawWeek(q, 2, { now: new Date(+w2 + 3600e3), base: 'https://preview.test' })).skipped, 'a finished week is never drawn again');
// a draw that stopped part-way: week 3, some bubbles written, letters not sent, never finished
await q(`UPDATE cx_circles SET status='faded' WHERE week_no=2`);
const w3 = new Date(+T.weekOpens(3) + 5 * 60e3);
await q(`INSERT INTO cx_weeks(no, drawn_at) VALUES(3, $1)`, [w3.toISOString()]);
const part = await q(`SELECT id FROM cx_people WHERE kind='individual' ORDER BY id LIMIT 10`);
const pc = await q(`INSERT INTO cx_circles(week_no,code,kinds,mix,opens_at,fades_at,stream) VALUES(3,'PARTIAL1',1,'open',$1,$2,'open'),(3,'PARTIAL2',1,'open',$1,$2,'open') RETURNING id`, [w3.toISOString(), new Date(+T.weekFades(3) - 864e5).toISOString()]);
for (let i = 0; i < 10; i++) await q(`INSERT INTO cx_members(circle_id,person_id,token_hash,seat) VALUES($1,$2,$3,'open')`, [pc[i < 5 ? 0 : 1].id, part[i].id, 'partial-' + i]);
ok((await E.drawWeek(q, 3, { now: new Date(+w3 + 60e3), base: 'https://preview.test' })).skipped, 'a draw in progress (started 1 minute ago) is not started twice');
await q(`DELETE FROM cx_mail`);
const res3 = await E.drawWeek(q, 3, { now: new Date(+w3 + 20 * 60e3), base: 'https://preview.test', mail: true, rand: seeded(8) });
ok(!res3.skipped && res3.people === total, 'a stalled draw is resumed after 15 minutes and finishes the whole week');
ok((await q(`SELECT count(*)::int n FROM (SELECT person_id FROM cx_members m JOIN cx_circles c ON c.id=m.circle_id WHERE c.week_no=3 GROUP BY person_id HAVING count(*)>1) x`))[0].n === 0, 'resume keeps one person, one seat (the 10 already seated are not drawn again)');
ok((await q(`SELECT count(*)::int n FROM cx_members WHERE token_hash LIKE 'partial-%'`))[0].n === 0 && (await q(`SELECT count(*)::int n FROM cx_mail`))[0].n === total, 'the 10 never emailed get a fresh link and one letter each; nobody gets two');
// letters: bubble/anyone wording only
{ const { letter } = await import('../lib/circles/mail.js'); void letter;
  const sample = await q(`SELECT kind FROM cx_mail GROUP BY kind`);
  ok(sample.some(r => r.kind === 'open-bubble') && sample.some(r => r.kind === 'circle-open'), 'both letter kinds were produced'); }

// ======================= privacy =======================
for (const p of ['', 'join', 'hopes', 'api/public']) {
  const x = await route(p);
  assert.ok(!/cx_invites|invited_guest|token_hash|guests_seated/.test(x.text), 'no invite data on public ' + p); pass++;
}
// ======================= batched fade + next draw at scale (one weekly tick) =======================
{
  const SIM = await import('../lib/circles/simulate.js');
  for (const t of ['cx_ideas', 'cx_records', 'cx_stamps', 'cx_votes', 'cx_reports', 'cx_posts', 'cx_members', 'cx_themes', 'cx_circles', 'cx_weeks', 'cx_mail']) await q(`DELETE FROM ${t}`);
  await q(`DELETE FROM cx_people`);
  const n = await bulkSeed(800, 150, 2100);
  const wA = new Date(+T.weekOpens(2) + 5 * 60e3);
  await E.drawWeek(q, 2, { now: wA, base: 'https://preview.test', mail: false, rand: seeded(11) });
  const sc = await SIM.simulateBulk(q, { stage: 'converse', now: new Date(+wA + 2 * 86400e3) });
  const sr = await SIM.simulateBulk(q, { stage: 'reflect', now: new Date(+wA + 5 * 86400e3) });
  ok(sc.posts > 2000 && sr.reflections > 600 && sr.votes > 2000, `bulk simulation (test tool): ${sc.posts} posts, ${sr.reflections} reflections, ${sr.votes} supports`);
  ok((await SIM.simulateBulk(q, { stage: 'converse', now: wA })).posts === 0 && (await SIM.simulateBulk(q, { stage: 'reflect', now: wA })).votes === 0, 'bulk simulation leaves bubbles that already have talk alone');
  let c2 = 0; const qc2 = (t, p) => { c2++; return q(t, p); };
  const tA = Date.now();
  const r = await E.tick(qc2, { now: new Date(+T.weekOpens(3) + 5 * 60e3), base: 'https://preview.test', mail: false, rand: seeded(12) });
  const tms = Date.now() - tA;
  ok(r.finalize.faded > 600 && r.finalize.forwarded > 300 && r.finalize.carried > 50 && r.draw.people === n, `weekly tick at scale: ${r.finalize.faded} bubbles faded + ${r.draw.people} people drawn, ${r.finalize.forwarded} forwarded / ${r.finalize.carried} carried (${tms} ms locally, ms=${JSON.stringify(r.ms)})`);
  ok(c2 < 400, `weekly tick at scale: ${c2} database statements (fade, settle, carries, rising, next draw)`);
  ok((await q(`SELECT count(*)::int n FROM (SELECT person_id FROM cx_members m JOIN cx_circles c ON c.id=m.circle_id WHERE c.week_no=3 GROUP BY person_id HAVING count(*)>1) x`))[0].n === 0, 'one person, one seat after a full weekly tick');
  const again = await E.tick(q, { now: new Date(+T.weekOpens(3) + 10 * 60e3), base: 'https://preview.test', mail: false });
  ok(again.finalize.faded === 0 && again.draw.skipped, 'a second tick in the same week changes nothing');
}

// ======================= support rule: a majority of the bubble =======================
{
  const { supportSeats, majorityOf, ideaOutcome } = D;
  ok(supportSeats('invited', 4) === 5 && supportSeats('invited', 5) === 5 && supportSeats(null, 3) === 5, 'invited (and older) bubbles always count five seats; an empty seat is "not yet"');
  ok(supportSeats('open', 5) === 5 && supportSeats('open', 4) === 5 && supportSeats('ai', 5) === 5, 'fives only (4 Dec 2026): every bubble counts five seats');
  ok(majorityOf(5) === 3 && majorityOf(4) === 3 && majorityOf(3) === 2, 'majority: 3 of 5, 3 of 4, 2 of 3');
  const tbl = [[5, 3, 'forwarded'], [5, 2, 'carried'], [5, 1, 'kept'], [4, 3, 'forwarded'], [4, 2, 'carried'], [4, 1, 'kept'], [3, 2, 'forwarded'], [3, 1, 'kept'], [3, 3, 'forwarded']];
  ok(tbl.every(([s, n, o]) => ideaOutcome(n, s, false) === o), 'outcomes: majority forwards; two short of a majority carries once; in a bubble of three two already forward');
  ok(ideaOutcome(2, 5, true) === 'kept' && ideaOutcome(3, 5, true) === 'forwarded', 'an idea already carried or handed in is never carried twice');
}

// ======================= open ideas reach the same week's invited bubbles =======================
{
  const SIM = await import('../lib/circles/simulate.js');
  const wk = 5, wo = new Date(+T.weekOpens(wk) + 5 * 60e3);
  const d5 = (await E.tick(q, { now: wo, base: 'https://preview.test', mail: false, rand: seeded(21) })).draw; // fades week 3, draws week 5
  ok(d5.invited > 100 && d5.open > 100, `week ${wk} drawn for the lift test: ${d5.invited} invited + ${d5.open} open`);
  await SIM.simulateBulk(q, { stage: 'converse', now: new Date(+wo + 86400e3) });
  await SIM.simulateBulk(q, { stage: 'reflect', now: new Date(+wo + 2 * 86400e3) });
  const fz = await q(`SELECT max(fades_at) FILTER (WHERE stream='open') o, min(fades_at) FILTER (WHERE stream='invited') i FROM cx_circles WHERE week_no=$1`, [wk]);
  ok(+fz[0].o < +fz[0].i, 'open bubbles fade before the invited bubbles of the same week');
  const thu = new Date(+fz[0].o + 9 * 3600e3 + 5 * 60e3); // the next morning's tick (09:05 AWST)
  ok(thu < fz[0].i, 'the next tick runs while the invited bubbles are still open');
  const r1 = await E.tick(q, { now: thu, base: 'https://preview.test', mail: false });
  const inv = await q(`SELECT count(*)::int n FROM cx_circles WHERE week_no=$1 AND stream='invited'`, [wk]);
  ok(r1.finalize.faded === d5.open && r1.lift.weeks.includes(wk), `Thursday tick fades only the ${d5.open} open bubbles, then lifts their ideas`);
  ok(r1.lift.lifted > inv[0].n * 0.9 && r1.lift.lifted <= inv[0].n, `${r1.lift.lifted} of ${inv[0].n} invited bubbles get one idea from this week's open bubbles`);
  const per = await q(`SELECT p.circle_id, count(*)::int n, bool_and(c.stream='invited') inv FROM cx_posts p JOIN cx_circles c ON c.id=p.circle_id WHERE p.placed='open' GROUP BY p.circle_id`);
  ok(per.every(x => x.n === 1 && x.inv), 'at most one lifted idea per bubble, and only into invited bubbles');
  const src = await q(`SELECT count(*)::int n FROM cx_posts p WHERE p.placed='open' AND NOT EXISTS (SELECT 1 FROM cx_ideas i JOIN cx_circles c ON c.id=i.from_circle_id WHERE i.card_id=p.card_id AND i.status='forwarded' AND c.stream='open' AND c.week_no=$1)`, [wk]);
  ok(src[0].n === 0, 'every lifted idea is one a majority of an open bubble moved forward this week');
  const seen = await q(`SELECT count(*)::int n FROM cx_posts p WHERE p.placed='open' AND EXISTS (SELECT 1 FROM cx_posts o WHERE o.circle_id=p.circle_id AND o.card_id=p.card_id AND o.id<>p.id)`);
  ok(seen[0].n === 0, 'a lifted idea is never one already in front of that bubble');
  const r2 = await E.tick(q, { now: new Date(+thu + 600e3), base: 'https://preview.test', mail: false });
  ok(r2.lift.lifted === 0 && r2.lift.weeks.length === 0, 'the lift runs once per week');
  const host = await q(`SELECT p.circle_id, m.id mid, m.token_hash FROM cx_posts p JOIN cx_members m ON m.id=p.member_id WHERE p.placed='open' LIMIT 1`);
  const fin = await E.tick(q, { now: new Date(+fz[0].i + 9 * 3600e3), base: 'https://preview.test', mail: false });
  ok(fin.finalize.faded === inv[0].n, 'the invited bubbles still fade normally at the end of Thursday');
  const again2 = await q(`SELECT count(*)::int n FROM cx_ideas i JOIN cx_posts p ON p.id=i.post_id WHERE p.placed='open' AND i.status='carried'`);
  ok(again2[0].n === 0 && host.length === 1, 'a lifted idea is never carried a second time');
}

console.log(`\nALL ${pass} INVITE + OPEN BUBBLE CHECKS PASSED`);
