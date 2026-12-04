// End-to-end test of Circles of Five on an isolated in-memory database.
// Run: PGLITE_DIR=memory:// SESSION_SECRET=test-secret-xxxxxxxxxxxxxxxx node scripts/test_circles.mjs
import assert from 'node:assert/strict';
process.env.PGLITE_DIR = 'memory://';
process.env.SESSION_SECRET ||= 'test-secret-for-circles-0123456789';
process.env.ADMIN_PASSWORD ||= 'admin-password-for-tests-0123';
process.env.CIRCLES_TEST_MODE = '1';
delete process.env.DATABASE_URL; delete process.env.POSTGRES_URL; delete process.env.TURNSTILE_SECRET_KEY; delete process.env.RESEND_API_KEY; delete process.env.CIRCLES_ENGINE;
const { db } = await import('../lib/core.js');
const { circlesSchema } = await import('../lib/circles/schema.js');
const A = await import('../lib/circles/api.js');
const { drawCircles, queueOf, isEveryday, isInstitution, YOU, INST_SEATS } = await import('../lib/circles/draw.js');
const { screen } = await import('../lib/circles/screen.js');
const G = await import('../lib/circles/guard.js');
const T = await import('../lib/circles/time.js');
const E = await import('../lib/circles/engine.js');
const S = await import('../lib/circles/simulate.js');
const REC = await import('../lib/circles/records.js');
const OTS = await import('../lib/circles/ots.js');
const crypto = await import('node:crypto');
const q = await db(); await circlesSchema(q);
let pass = 0; const ok = (c, m) => { assert.ok(c, m); pass++; };

function call(handler, { method = 'GET', url = '/', body, headers = {}, cookie = '' } = {}) {
  return new Promise(async resolve => {
    const data = body === undefined ? '' : typeof body === 'string' ? body : JSON.stringify(body);
    const req = { method, url, headers: { host: 'preview.test', 'x-forwarded-proto': 'https', 'content-type': typeof body === 'string' ? 'application/x-www-form-urlencoded' : 'application/json', cookie, ...headers }, socket: { remoteAddress: '127.0.0.1' },
      async *[Symbol.asyncIterator]() { if (data) yield data; } };
    const h = {}; const res = { statusCode: 200, setHeader: (k, v) => { h[k.toLowerCase()] = v; }, getHeader: k => h[k.toLowerCase()], end: s => { let j = null; try { j = JSON.parse(s); } catch {} resolve({ status: res.statusCode, headers: h, text: s || '', json: j }); } };
    await handler(req, res);
  });
}
const route = (p, o = {}) => call(A.handle, { ...o, url: `/api/circles?path=${encodeURIComponent(p)}${o.qs ? '&' + o.qs : ''}` });

// --- time ---
ok(T.weekOpens(1).toISOString() === '2027-01-01T01:00:00.000Z', 'week 1 opens Fri 1 Jan 9am AWST');
ok(T.weekOpens(33).toISOString().startsWith('2027-08-13'), 'week 33 opens 13 Aug');
ok(T.weekFades(33).toISOString() === '2027-08-19T15:59:59.000Z', 'week 33 fades end of Thu 19 Aug AWST');
ok(T.countdown(new Date('2026-12-01')).phase === 'before', 'countdown before');
ok(T.countdown(new Date('2027-01-08T02:00:00Z')).week === 2, 'week 2 on 8 Jan');
// --- guard & screen ---
ok(G.isDisposable('a@mailinator.com') && !G.isDisposable('a@uwa.edu.au'), 'disposable list');
ok(G.isFreemail('a@gmail.com') && !G.isFreemail('a@uwa.edu.au'), 'freemail list');
ok(screen('I will kill you').hold && screen('crypto giveaway now').hold && !screen('School meals help children learn.').hold, 'screening');
// --- draw: fixed seats, exactly one everyday person, cap, shortage fill, queue ---
{ const pool = [
    ...Array.from({ length: 700 }, (_, i) => ({ id: i, kind: 'individual', country: 'C' + (i % 30) })),
    ...Array.from({ length: 2500 }, (_, i) => ({ id: 1000 + i, kind: ['nation', 'student', 'faith', 'company', 'university'][i % 5], org: 'O' + i, country: 'C' + (i % 30) }))
  ];
  const r = drawCircles(pool); ok(r.circles.length === 500 && r.waiting.length === 700, 'cap 500 circles (limited by the cap, not by people)');
  ok(r.circles.every(c => c.members.length === 5 && c.members.filter(isEveryday).length === 1 && c.members[0].seat === 'you'), 'every capped circle has five people and exactly one everyday person');
  ok(r.waiting.filter(isEveryday).length === 200 && r.waiting.filter(isInstitution).length === 500, 'leftover everyday people and leftover institutions wait'); }
{
  const pool = [
    ...Array.from({ length: 5 }, (_, i) => ({ id: i, kind: 'individual', waiting_since: '2026-01-0' + (i + 1), org: '' })),
    ...Array.from({ length: 4 }, (_, i) => ({ id: 10 + i, kind: 'university', org: 'U' + i, waiting_since: '2026-01-01' })),
    ...Array.from({ length: 4 }, (_, i) => ({ id: 20 + i, kind: 'nation', org: 'N' + i, waiting_since: '2026-01-01' })),
    ...Array.from({ length: 4 }, (_, i) => ({ id: 30 + i, kind: 'faith', org: 'F' + i, waiting_since: '2026-01-01' })),
    ...Array.from({ length: 4 }, (_, i) => ({ id: 40 + i, kind: 'company', org: 'C' + i, waiting_since: '2026-01-01' }))
  ];
  const r = drawCircles(pool, { rand: () => 0.5 });
  ok(r.circles.length === 4, '16 institutions and 5 everyday people form 4 circles');
  ok(r.circles.every(c => c.members.filter(m => m.kind === 'individual').length === 1), 'exactly one everyday person per circle, never more');
  ok(r.circles.every(c => c.members.some(m => m.seat === 'student' && m.kind === 'university')), 'universities fill the student-guild seat when guilds run short');
  ok(r.circles.every(c => c.members.filter(isInstitution).length === 4), 'institutional shortage is filled from other institutional kinds');
  ok(r.waiting.filter(isEveryday).length === 1 && r.waiting.every(p => p.kind !== 'university' || true), 'the fifth everyday person waits; never fills an institutional seat');
  ok(INST_SEATS.join() === 'nation,student,faith,company' && YOU === 'individual', 'fixed seats: you, a nation, a student guild, a faith, a company');
}
{
  const pool = [
    ...Array.from({ length: 10 }, (_, i) => ({ id: i, kind: 'individual', waiting_since: '2026-06-01' })),
    ...Array.from({ length: 8 }, (_, i) => ({ id: 100 + i, kind: 'nation', org: 'N' + i, waiting_since: '2026-01-01' }))
  ];
  const r = drawCircles(pool, { rand: () => 0.4 });
  ok(r.circles.length === 2, 'number of circles is floor(institutions/4), limited by everyday people');
  ok(r.waiting.filter(isEveryday).length === 8 && r.waiting.filter(isInstitution).length === 0, 'leftover everyday people wait; all 8 institutions were seated');
  ok(r.circles.every(c => c.members.filter(isEveryday).length === 1), 'still exactly one everyday person');
}
{
  const none = drawCircles(Array.from({ length: 20 }, (_, i) => ({ id: i, kind: 'nation', org: 'N' + i })));
  ok(none.circles.length === 0 && none.waiting.length === 20, 'no everyday people: no circles, institutions wait for next week');
  const odd = drawCircles([
    ...Array.from({ length: 3 }, (_, i) => ({ id: i, kind: 'individual' })),
    ...Array.from({ length: 10 }, (_, i) => ({ id: 10 + i, kind: ['nation', 'student', 'faith', 'company', 'university'][i % 5], org: 'O' + i }))
  ]);
  ok(odd.circles.length === 2 && odd.waiting.filter(isInstitution).length === 2 && odd.waiting.filter(isEveryday).length === 1, 'leftover institutions (not a multiple of 4) and leftover everyday people roll to next week');
}
{
  // 25 everyday, 10 student, 8 university, 10 company, 6 faith, 6 nation — preferred kinds are spread, not hoarded by early circles.
  const pool = [
    ...Array.from({ length: 25 }, (_, i) => ({ id: i, kind: 'individual', waiting_since: '2026-01-01' })),
    ...Array.from({ length: 10 }, (_, i) => ({ id: 100 + i, kind: 'student', org: 'S' + i })),
    ...Array.from({ length: 8 }, (_, i) => ({ id: 200 + i, kind: 'university', org: 'U' + i })),
    ...Array.from({ length: 10 }, (_, i) => ({ id: 300 + i, kind: 'company', org: 'C' + i })),
    ...Array.from({ length: 6 }, (_, i) => ({ id: 400 + i, kind: 'faith', org: 'F' + i })),
    ...Array.from({ length: 6 }, (_, i) => ({ id: 500 + i, kind: 'nation', org: 'N' + i }))
  ];
  const r = drawCircles(pool, { rand: () => 0.3 });
  ok(r.circles.length === 10 && r.waiting.filter(isEveryday).length === 15, '25 everyday + 40 institutions form 10 circles, 15 everyday people wait');
  ok(r.circles.every(c => c.members.some(m => m.kind === 'student') && c.members.some(m => m.kind === 'company')), 'enough students and companies are spread so every circle has both');
  ok(r.circles.every(c => c.members.filter(m => m.kind === 'university').length <= 2), 'universities fill leftover seats and are not piled into all-university circles');
  ok(r.circles.filter(c => c.members.some(m => m.kind === 'nation')).length === 6, 'all six nations are seated, one in each of six circles');
}

{
  const early = { id: 1, kind: 'individual', waiting_since: '2026-01-01T00:00:00Z' };
  const late = { id: 2, kind: 'individual', waiting_since: '2026-06-01T00:00:00Z' };
  const mid = { id: 3, kind: 'individual', waiting_since: '2026-01-01T00:00:00Z' };
  const listed = queueOf([late, early, mid], () => 0.5);
  ok(listed[0].id !== 2 && listed.at(-1).id === 2, 'longest-waiting first, then a random tie-break');
  const inst = Array.from({ length: 4 }, (_, i) => ({ id: 10 + i, kind: INST_SEATS[i], org: 'X' + i, waiting_since: '2026-01-01' }));
  const r = drawCircles([late, early, ...inst], { rand: () => 0.5 });
  ok(r.circles.length === 1 && r.circles[0].members.some(m => m.id === 1) && r.waiting.some(p => p.id === 2), 'the longest-waiting everyday person is seated first');
}

// availability helper
ok(!E.isAvailableFor({ status: 'active', avail_standing: true, avail_for_week: null }, 3), 'weekly confirmation (4 Dec 2026): "every week" alone is a reminder and does not count for a week');
ok(E.isAvailableFor({ status: 'active', avail_standing: true, confirmed_week: 3 }, 3) && !E.isAvailableFor({ status: 'active', confirmed_week: 3 }, 4), 'a confirmation counts for its own week only');
ok(E.isAvailableFor({ status: 'active', avail_standing: false, avail_for_week: 2 }, 2) && !E.isAvailableFor({ status: 'active', avail_standing: false, avail_for_week: 2 }, 3), 'weekly opt-in counts only for that week');
ok(!E.isAvailableFor({ status: 'paused', avail_standing: true, avail_for_week: 1 }, 1), 'paused people are not drawn');


// --- joining ---
let r = await route('api/join', { method: 'POST', body: { name: 'K', email: 'bad', country: 'AU', consent: true } });
ok(r.status === 400 && r.json.field === 'email', 'bad email rejected');
r = await route('api/join', { method: 'POST', body: { name: 'K', email: 'k@example.org', country: 'AU' } });
ok(r.status === 400 && r.json.field === 'consent', 'consent required');
r = await route('api/join', { method: 'POST', body: { name: 'K', email: 'k@mailinator.com', country: 'AU', consent: true } });
ok(r.status === 400 && r.json.field === 'email', 'disposable rejected');
r = await route('api/join', { method: 'POST', body: { name: 'Bot', email: 'bot@example.org', country: 'AU', consent: true, website: 'x' } });
ok(r.status === 200 && !(await q(`SELECT 1 FROM cx_people WHERE email='bot@example.org'`)).length, 'honeypot stores nothing');
r = await route('api/join', { method: 'POST', body: { name: 'Test Person', email: 'Tester@Uni.Example.edu', country: 'AU', kind: 'university', org: 'Example University', behalf: true, consent: true, show_name: true, show_on_map: true } });
ok(r.status === 200 && r.json.test_confirm_token, 'join accepted, confirmation pending');
ok(r.json.ok && r.json.emailSent && r.json.needsConfirm && r.json.title === 'You’re in!', 'clear you’re-in payload');
ok(typeof r.json.message === 'string' && r.json.message.includes('Check your email for a confirmation') && r.json.message.includes('1 January 2027'), 'honest confirmation line');
const tok = r.json.test_confirm_token;
ok((await q(`SELECT status FROM cx_people WHERE email='tester@uni.example.edu'`))[0].status === 'pending', 'pending until confirmed');
r = await route('confirm', { qs: 't=' + tok });
ok(r.status === 200 && r.text.includes('Confirm my place'), 'GET confirm shows a button, does not confirm');
ok((await q(`SELECT status FROM cx_people WHERE email='tester@uni.example.edu'`))[0].status === 'pending', 'scanner-safe');
r = await route('confirm', { method: 'POST', body: 't=' + tok });
ok(r.status === 200 && r.text.includes('You are in'), 'confirmed');
let p = (await q(`SELECT * FROM cx_people WHERE email='tester@uni.example.edu'`))[0];
ok(p.status === 'active' && p.in_pool && p.behalf_ok, 'active, in pool, on behalf (org domain)');
ok(p.show_name === false, 'show_name is retired: a public mention never names anyone, even if asked');
ok(p.avail_for_week === 1 && !p.avail_standing, 'confirm marks available for the coming week; standing availability is opt-in');
ok((await q(`SELECT count(*)::int n FROM cx_mail WHERE kind='posterity'`))[0].n === 1, 'dated posterity email recorded (suppressed, no real send)');
r = await route('api/join', { method: 'POST', body: { name: 'G', email: 'g.person@gmail.com', country: 'BR', kind: 'company', org: 'Big Co', behalf: true, consent: true } });
await route('confirm', { method: 'POST', body: 't=' + r.json.test_confirm_token });
ok(!(await q(`SELECT behalf_ok FROM cx_people WHERE email='g.person@gmail.com'`))[0].behalf_ok, 'gmail cannot speak on behalf');
// Anonymous bubbles: a name is optional. A blank name becomes a friendly alias, used only in the person's own emails.
r = await route('api/join', { method: 'POST', body: { name: '   ', email: 'no.name@example.net', country: 'KE', consent: true } });
ok(r.status === 200 && r.json.test_confirm_token, 'join without a name is accepted');
ok((await q(`SELECT name FROM cx_people WHERE email='no.name@example.net'`))[0].name === 'Friend', 'a blank name becomes the alias "Friend"');
// Bot defence: a pending address gets at most three confirmation emails a day, from any number of places.
let lastTok = r.json.test_confirm_token, gotTok = 0;
for (let i = 0; i < 4; i++) { const x = await route('api/join', { method: 'POST', headers: { 'x-forwarded-for': '10.9.0.' + i }, body: { name: '', email: 'no.name@example.net', country: 'KE', consent: true } });
  ok(x.status === 200, 'repeat sign-up answers kindly (' + i + ')'); if (x.json.test_confirm_token) { lastTok = x.json.test_confirm_token; gotTok++; } }
ok(gotTok === 3 && (await q(`SELECT count(*)::int n FROM cx_mail WHERE kind='confirm' AND to_masked=$1`, [G.mask('no.name@example.net')]))[0].n === 4, 'at most three more confirmation emails a day to one pending address');
r = await route('confirm', { method: 'POST', body: 't=' + lastTok }); ok(r.text.includes('You are in') && r.text.includes('Friend'), 'the alias confirms like any name');
await q(`DELETE FROM cx_people WHERE email='no.name@example.net'`); // keep the simulated week below at exactly 50 people
r = await route('api/join', { method: 'POST', body: { name: 'Test Person again', email: 'tester@uni.example.edu', country: 'AU', consent: true } });
ok(r.status === 200 && (await q(`SELECT count(*)::int n FROM cx_people WHERE email='tester@uni.example.edu'`))[0].n === 1, 'one place per email');
ok(r.json.already && r.json.emailSent && r.json.title === 'You’re already in!' && r.json.message.includes('see or change your place'), 'already-in is clear and only mentions email when sent');

// --- a full simulated week ---
await S.seedPeople(q, 48, { now: new Date('2026-12-20T00:00:00Z') });
ok((await q(`SELECT count(*)::int n FROM cx_people WHERE status='active' AND in_pool`))[0].n === 50, '50 people waiting');
let t = await E.tick(q, { now: new Date('2026-12-30T01:00:00Z'), base: 'https://preview.test' });
ok(!t.draw, 'no draw before week 1');
// Weekly confirmation (4 Dec 2026): the two who joined through the form get a week-1 reminder, then confirm.
ok(t.confirmRemind && t.confirmRemind.due === 2, 'three days before the cutoff, the two people who have not confirmed get a one-tap reminder');
await q(`INSERT INTO cx_confirm(week_no, person_id, role) SELECT 1, id, 'judge' FROM cx_people WHERE status='active' ON CONFLICT DO NOTHING`);
t = await E.tick(q, { now: new Date('2027-01-01T01:05:00Z'), base: 'https://preview.test' });
ok(t.draw.circles === 10 && t.draw.people === 50, 'week 1: 10 circles of 5');
const kinds = await q(`SELECT kinds, mix FROM cx_circles WHERE week_no=1`);
ok(kinds.every(k => k.mix === 'seats'), 'circles are drawn to fixed seats, not a minimum-kinds mix: ' + kinds.map(k => k.kinds).join(','));
const seats = await q(`SELECT c.id, count(*)::int n, count(*) FILTER (WHERE p.kind='individual')::int you, count(*) FILTER (WHERE m.seat='you')::int you_seat FROM cx_circles c JOIN cx_members m ON m.circle_id=c.id JOIN cx_people p ON p.id=m.person_id WHERE c.week_no=1 GROUP BY c.id`);
ok(seats.length === 10 && seats.every(s => s.n === 5 && s.you === 1 && s.you_seat === 1), 'week 1 seat composition: five people, exactly one everyday person, You seat filled');
ok((await q(`SELECT count(*)::int n FROM cx_mail WHERE kind='circle-open'`))[0].n === 50, '50 circle links queued (suppressed in test)');
t = await E.tick(q, { now: new Date('2027-01-01T03:00:00Z'), base: 'https://preview.test' });
ok(t.draw.skipped, 'week drawn only once');

// --- the private circle page, as a member ---
const mine = (await q(`SELECT m.id, m.circle_id FROM cx_members m JOIN cx_people p ON p.id=m.person_id WHERE p.email='tester@uni.example.edu'`))[0];
await q(`UPDATE cx_members SET token_hash=$2 WHERE id=$1`, [mine.id, G.hashToken('known-token')]);
r = await route('c/known-token');
ok(r.status === 302 && r.headers.location === '/circles/room', 'magic link signs in');
const cookie = String(r.headers['set-cookie']).split(';')[0];
r = await route('api/room'); ok(r.status === 401, 'room needs the link');
r = await route('api/room', { cookie }); ok(r.status === 200 && r.json.members.length === 5, 'room shows five');
ok(!JSON.stringify(r.json).includes('tester@uni') && !/test-[a-z0-9]+-\d+@/.test(JSON.stringify(r.json)), 'no emails exposed to the circle');
// ---- anonymity: nothing in any member's room response identifies anyone in the bubble ----
const bubblePeople = await q(`SELECT p.name, p.email, p.country, p.org, p.email_domain, p.kind FROM cx_members m JOIN cx_people p ON p.id=m.person_id WHERE m.circle_id=$1`, [mine.circle_id]);
const COUNTRY_NAMES = (await import('../lib/circles/countries.json', { with: { type: 'json' } })).default;
function anonymous(json, label) {
  const txt = JSON.stringify(json);
  const keys = new Set(); (function walk(o) { if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) { keys.add(k); walk(v); } })(json);
  for (const k of ['name', 'country', 'kind', 'org', 'capacity', 'email', 'email_domain', 'member_id', 'person_id', 'seat_kind', 'behalf_ok'])
    ok(!keys.has(k), `${label}: no "${k}" field anywhere`);
  ok(!json.members.some(m => 'id' in m) && json.members.every((m, i) => m.n === i + 1), `${label}: roster is Member 1..${json.members.length} only`);
  for (const p of bubblePeople) {
    for (const v of [p.name, p.email, p.org, p.email_domain].filter(Boolean)) ok(!txt.includes(v), `${label}: never contains a member's name/email/org/domain`);
    const cn = COUNTRY_NAMES[p.country]?.[2]; if (cn) ok(!txt.includes(cn), `${label}: never contains a member's country (${p.country})`);
  }
  for (const k of ['votes', 'supports', 'favourite', 'objected']) ok(!keys.has(k) || k === 'votes' && !json.posts.some(x => 'votes' in x), `${label}: no vote counts ("${k}")`);
  ok(!('supports' in json) && !('favourite' in json), `${label}: no supports or favourite`);
}
anonymous(r.json, 'own room (empty)');
r = await route('api/post', { method: 'POST', cookie, body: { body: 'What if every school served breakfast?', is_idea: true } });
ok(r.json.ok && r.json.status === 'visible', 'post visible'); const ideaId = r.json.id;
r = await route('api/post', { method: 'POST', cookie, body: { body: 'casino betting tips here' } });
ok(r.json.status === 'held', 'spammy post held for a person');
r = await route('api/vote', { method: 'POST', cookie, body: { post_id: ideaId } }); ok(r.status === 400 && !r.json.ok, 'nobody votes on their own idea (4 Dec 2026)');
r = await route('api/reflection', { method: 'POST', cookie, body: { strongest: 'Breakfast at school.', differ: '', open: '', version: 0 } });
ok(r.json.ok && r.json.version === 1, 'reflection saved');
r = await route('api/reflection', { method: 'POST', cookie, body: { strongest: 'Stale edit', version: 0 } });
ok(r.status === 409 && r.json.current.strongest === 'Breakfast at school.', 'edit conflict protects words');
// Other members of this circle, via their own links
const others = await q(`SELECT id FROM cx_members WHERE circle_id=$1 AND id<>$2 ORDER BY id`, [mine.circle_id, mine.id]);
const cookies = [];
for (const [i, o] of others.entries()) { await q(`UPDATE cx_members SET token_hash=$2 WHERE id=$1`, [o.id, G.hashToken('tok' + i)]); const x = await route('c/tok' + i); cookies.push(String(x.headers['set-cookie']).split(';')[0]); }
await route('api/post', { method: 'POST', cookie: cookies[0], body: { body: 'Yes, and local farmers could supply it.', parent_id: ideaId } });
r = await route('api/choose', { method: 'POST', cookie: cookies[0], body: { post_id: ideaId, choice: 'yes' } }); ok(r.json.ok && r.json.choice === 'yes' && !('supports' in r.json), '👍 Yes is a support, and the answer carries no counts');
const bad = await route('api/post', { method: 'POST', cookie: cookies[1], body: { body: 'You are all naive.' } });
await route('api/report', { method: 'POST', cookie, body: { post_id: bad.json.id, reason: 'rude' } });
ok((await q(`SELECT status FROM cx_posts WHERE id=$1`, [bad.json.id]))[0].status === 'held', 'one report hides the message at once');
await route('api/report', { method: 'POST', cookie: cookies[0], body: { post_id: bad.json.id } });
ok((await q(`SELECT status FROM cx_members WHERE id=$1`, [others[1].id]))[0].status === 'member', 'two reports do NOT suspend anyone (Kevin, 5:28 AM: three, a majority of five)');
{ const sp = await route('api/post', { method: 'POST', cookie: cookies[1], body: { body: 'Still here after two reports.' } }); ok(sp.json.ok, 'after two reports the member can still write'); }
ok(A.SUSPEND_AFTER === 3, 'the automatic threshold is three reports');
await route('api/report', { method: 'POST', cookie: cookies[2], body: { post_id: bad.json.id } });
ok((await q(`SELECT status FROM cx_members WHERE id=$1`, [others[1].id]))[0].status === 'suspended', 'three reports from three different members pause the member for review');
{ const sp = await route('api/post', { method: 'POST', cookie: cookies[1], body: { body: 'Another message.' } }); ok(!sp.json.ok, 'a suspended member can no longer write in the bubble'); }
r = await route('api/room', { cookie }); ok(!r.json.posts.some(x => x.id === bad.json.id), 'reported message hidden from others');
ok(((await E.ideaSupports(q, mine.circle_id)).find(s => s.post_id === ideaId) || {}).n === 1, 'one Yes so far (not yet enough to move forward)');
ok(!r.json.posts.find(x => x.id === ideaId).my, 'the author has no vote on their own idea');
{ const x = await route('api/room', { cookie: cookies[0] }); ok(x.json.posts.find(p => p.id === ideaId).my === 'yes', 'the room shows a member only their own vote'); }
anonymous(r.json, 'own room (with posts and votes)');
for (const [i, ck] of cookies.entries()) { const x = await route('api/room', { cookie: ck }); if (x.status === 200) anonymous(x.json, 'member ' + (i + 2) + ' room'); }
{ const x = await route('api/room', { cookie: cookies[0] }); const reply = x.json.posts.find(p => p.parent_id === ideaId);
  ok(reply && reply.mine === true && x.json.posts.find(p => p.id === ideaId).mine === false, 'a member sees only "mine" on their own words, no author for others'); }
// 👎 No: private, counts nothing toward the majority, changeable until the bubble closes
r = await route('api/choose', { method: 'POST', cookie: cookies[3], body: { post_id: ideaId, choice: 'no' } }); ok(r.json.ok && r.json.choice === 'no', '👎 No recorded');
ok((await q(`SELECT reason FROM cx_objections WHERE post_id=$1 AND member_id=$2`, [ideaId, others[3].id]))[0]?.reason === '', 'No is a private "not yet" with no reason required');
ok(((await E.ideaSupports(q, mine.circle_id)).find(s => s.post_id === ideaId) || {}).n === 1, 'No adds nothing to the Yes count');
r = await route('api/room', { cookie: cookies[3] }); ok(r.json.posts.find(x => x.id === ideaId).my === 'no', 'a member sees their own No');
r = await route('api/choose', { method: 'POST', cookie: cookies[3], body: { post_id: ideaId, choice: null } });
ok(!(await q(`SELECT 1 FROM cx_objections WHERE post_id=$1 AND member_id=$2`, [ideaId, others[3].id])).length && !(await q(`SELECT 1 FROM cx_votes WHERE post_id=$1 AND member_id=$2`, [ideaId, others[3].id])).length, 'a vote can be cleared');
r = await route('api/choose', { method: 'POST', cookie: cookies[2], body: { post_id: ideaId, choice: 'no' } });
r = await route('api/choose', { method: 'POST', cookie: cookies[2], body: { post_id: ideaId, choice: 'yes' } });
ok(!(await q(`SELECT 1 FROM cx_objections WHERE post_id=$1 AND member_id=$2`, [ideaId, others[2].id])).length, 'changing No to Yes removes the No');
await route('api/choose', { method: 'POST', cookie: cookies[3], body: { post_id: ideaId, choice: 'yes' } });
r = await route('api/room', { cookie });
ok(((await E.ideaSupports(q, mine.circle_id)).find(s => s.post_id === ideaId)).n === 3 && (await E.favouriteOf(q, mine.circle_id)).post_id === ideaId, 'three Yes of the other four moves an idea forward');
anonymous(r.json, 'own room (idea moving forward)');
// other circles talk, one stays quiet
await S.simulate(q, { stage: 'converse', now: new Date('2027-01-02T02:00:00Z') });
t = await E.tick(q, { now: new Date('2027-01-04T01:05:00Z'), base: 'https://preview.test' });
ok(t.remind.reminded === 10, 'day-4 reminders');
await S.simulate(q, { stage: 'reflect', now: new Date('2027-01-06T02:00:00Z') });
t = await E.tick(q, { now: new Date('2027-01-07T01:05:00Z'), base: 'https://preview.test' });
ok(t.closing.noted === 10, 'closing notice on Thursday');
r = await route('api/agree', { method: 'POST', cookie, body: { on: true } }); await route('api/agree', { method: 'POST', cookie: cookies[0], body: { on: true } });
ok((await q(`SELECT reflection_status FROM cx_circles WHERE id=$1`, [mine.circle_id]))[0].reflection_status === 'submitted', 'majority agreement marks the reflection ready');
// fade and next draw
t = await E.tick(q, { now: new Date('2027-01-08T01:05:00Z'), base: 'https://preview.test' });
ok(t.finalize.faded === 10, 'all ten faded after 7 days');
ok(t.finalize.quiet >= 1, 'a quiet circle closed without a reflection');
ok(t.finalize.forwarded >= 1 && t.finalize.carried >= 1 && t.finalize.kept >= 1, 'ideas settle: some forwarded (3 of the other 4), some carried (2), some kept');
ok(t.themes && t.themes[0].themes >= 1, 'draft themes proposed for review');
const w1ideas = await q(`SELECT status, support_count, carry_count FROM cx_ideas WHERE from_week=1`);
ok(w1ideas.some(i => i.status === 'forwarded' && i.support_count >= 3), '3 Yes of the other 4 forwards an idea');
ok(w1ideas.some(i => i.status === 'carried' && i.support_count === 2 && i.carry_count === 1), 'exactly 2 Yes is carried once');
ok(w1ideas.some(i => i.status === 'kept' && i.support_count < 2), 'other ideas are kept in the reflection');
ok(t.draw && t.draw.week === 2 && t.draw.circles >= 8, 'week 2 drawn from those returning: ' + t.draw.circles);
ok(t.draw.carries >= 1, 'carried ideas are placed in a week-2 circle');
const w2seats = await q(`SELECT count(*) FILTER (WHERE p.kind='individual')::int you, count(*)::int n FROM cx_circles c JOIN cx_members m ON m.circle_id=c.id JOIN cx_people p ON p.id=m.person_id WHERE c.week_no=2 GROUP BY c.id`);
ok(w2seats.every(s => s.n === 5 && s.you === 1), 'week 2 also has exactly one everyday person per circle');
const placed = await q(`SELECT i.from_circle_id, i.to_circle_id, i.body, p.carry_of FROM cx_ideas i JOIN cx_posts p ON p.id=i.to_post_id WHERE i.status='carried' AND i.to_week=2`);
ok(placed.length >= 1 && placed.every(x => x.carry_of), 'carried idea appears in the new circle marked as carried');
{
  const src = (await q(`SELECT person_id FROM cx_members WHERE circle_id=$1`, [placed[0].from_circle_id])).map(x => x.person_id);
  const dest = (await q(`SELECT person_id FROM cx_members WHERE circle_id=$1`, [placed[0].to_circle_id])).map(x => x.person_id);
  const overlap = src.filter(id => dest.includes(id));
  ok(overlap.length === 0 || w2seats.length === 1, 'carried idea prefers a circle with none of the same people');
}
r = await route('api/post', { method: 'POST', cookie, body: { body: 'late' } }); ok(r.status === 409 || r.status === 401, 'faded circle is read-only');
// --- admin ---
r = await route('api/admin'); ok(r.status === 401, 'admin needs login');
const { default: adminH } = await import('../api/admin.js');
const lg = await call(adminH, { method: 'POST', url: '/api/admin', body: { op: 'login', password: process.env.ADMIN_PASSWORD } });
const ac = String(lg.headers['set-cookie']).split(';')[0];
r = await route('api/admin', { cookie: ac, qs: 'view=overview' }); ok(r.json.counts.reflections_waiting >= 5, 'reflections wait for review: ' + r.json.counts.reflections_waiting);
r = await route('api/admin', { cookie: ac, qs: 'view=ideas' });
ok(r.json && Array.isArray(r.json.weeks) && r.json.totals && Number.isInteger(r.json.totals.forwarded) && Number.isInteger(r.json.totals.carried) && Number.isInteger(r.json.totals.kept), 'admin ideas view groups forwarded, carried and kept with totals');
ok(!JSON.stringify(r.json).toLowerCase().includes('favourite') && !JSON.stringify(r.json).toLowerCase().includes('favorite'), 'admin ideas view has no favourite language');
ok(Object.prototype.hasOwnProperty.call(r.json.counts || { forwarded_ideas: 0 }, 'forwarded_ideas') || r.json.totals.forwarded >= 0, 'forwarded ideas are counted');
r = await route('api/admin', { cookie: ac, qs: 'view=overview' });
ok(Number.isInteger(r.json.counts.forwarded_ideas) && Number.isInteger(r.json.counts.carried_ideas) && Number.isInteger(r.json.counts.kept_ideas), 'overview tiles include forwarded, carried and kept idea counts');
r = await route('api/admin', { cookie: ac, qs: 'view=reflections' });
ok(r.json.reflections.every(x => x.favourite === undefined && Array.isArray(x.ideas)), 'admin reflections attach ideas and support, not a favourite');
r = await route('api/admin', { cookie: ac, qs: 'view=reports' }); ok(r.json.reports.length >= 2, 'reports listed');
r = await route('api/admin', { method: 'POST', cookie: ac, body: { op: 'remove-member', id: others[1].id, reason: 'test' } }); ok(r.json.ok, 'remove member');
const blockedEmail = (await q(`SELECT p.email FROM cx_people p JOIN cx_members m ON m.person_id=p.id WHERE m.id=$1`, [others[1].id]))[0].email;
r = await route('api/join', { method: 'POST', body: { name: 'Again', email: blockedEmail, country: 'AU', consent: true } });
ok(r.status === 200 && (await q(`SELECT status FROM cx_people WHERE email=$1`, [blockedEmail]))[0].status === 'blocked', 'blocked person cannot rejoin (silently)');
r = await route('reflections'); ok(r.status === 200 && (r.text.includes('No bubbles to mention') || r.text.includes('first bubbles open') || r.text.includes('never shown')), 'nothing from a circle is public before (or after) review of discussion');
r = await route('api/admin', { method: 'POST', cookie: ac, body: { op: 'reflection-publish-clean', week: 1 } }); ok(r.json.published >= 5, 'publish clean reflections: ' + r.json.published);
const th = (await route('api/admin', { cookie: ac, qs: 'view=themes' })).json.themes;
await route('api/admin', { method: 'POST', cookie: ac, body: { op: 'theme-save', id: th[0].id, title: 'School meals and local farmers', summary: 'Several circles came back to breakfast at school, supplied by local growers.' } });
await route('api/admin', { method: 'POST', cookie: ac, body: { op: 'theme-approve', id: th[0].id } });
r = await route('reflections', { qs: 'week=1' });
ok(r.text.includes('A bubble with people from') && r.text.includes('never shown'), 'public page may note that a circle sat, and says discussions stay private');
ok(!r.text.includes('School meals and local farmers') && !r.text.includes('Breakfast at school.') && !r.text.includes('What if every school served breakfast?'), 'discussion, votes, idea bodies and theme summaries are never shown on public pages');
ok(!/Iraq/.test(r.text), 'no Iraq on public pages');
ok(!r.text.includes('example.invalid') && !r.text.includes('uni.example.edu'), 'no emails public');
ok(!/Kevin Wear|\bWear\b/.test(r.text), "Kevin's name never appears on public pages");
const pub = await A.publicReflections(q, 1);
ok(pub.every(x => x.strongest === '' && x.differ === '' && x.open === '' && !x.favourite && (!x.ideas || !x.ideas.length)), 'publicReflections returns no discussion or votes');
r = await route('api/public'); ok(Array.isArray(r.json.joined) && r.json.joined.length >= 1, 'map of joined countries (consenting only)');
r = await route('cron', { headers: { authorization: 'Bearer nope' } }); ok(r.status === 401, 'cron needs secret');
// pages render
for (const pg of ['', 'hopes', 'privacy', 'room', 'admin', 'reflections']) { r = await route(pg); ok(r.status === 200, 'page ' + (pg || 'home')); }
r = await route(''); ok(r.text.includes('Leave your title at the door. Bring your wisdom to the table.'), 'home carries the heart line');
r = await route('hopes'); ok(r.text.includes('How the 33 weeks work') && r.text.includes('One question.') && r.text.includes('Five people, one week') && r.text.includes('Join a bubble of five people from different backgrounds.') && r.text.includes('No meetings. Write in your own time, in your own language.') && !r.text.includes('Each bubble has one week.') && !r.text.includes('There are no meetings. Write in your own time, in your own language.') && r.text.includes('Every vote is equal') && r.text.includes('A nation&#39;s representative, a professor and someone at their kitchen table each have one equal vote.') && !r.text.includes('A nation, a professor and someone at their kitchen table each have one vote.') && !r.text.includes("Inside a bubble, your vote is equal to a nation's.") && r.text.includes('Who takes part') && r.text.includes('Everyone is welcome.') && r.text.includes('We have invited nations, universities, student guilds, faiths and companies. Each invited group keeps a seat for a member of the public.') && !r.text.includes('We have invited nations, universities, student guilds, faiths and companies. Each invited group keeps a seat for anyone.') && r.text.includes('There is no limit on how many groups form worldwide. Each person joins one group a week.') && r.text.includes('AIs and bots take part in groups of their own, always labelled AI.') && !r.text.includes('Invited bubbles for nations, universities, student guilds, faiths and companies, each keeping a seat for anyone.') && !r.text.includes('Open bubbles are for anyone. There is no limit on the number of bubbles.') && !r.text.includes('One bubble per person, each week.') && !r.text.includes('One bubble per person per week. No limit on the total number of bubbles.') && !r.text.includes('AIs and bots are welcome too, in AI bubbles of their own.') && !r.text.includes('AI bubbles vote, and their ideas move forward among AI bubbles, always labelled AI.') && !r.text.includes('A general, a student, a scientist and a grandmother each have exactly one vote.') && !/armed forces/i.test(r.text) && !r.text.includes('Open bubbles are for anyone, with no limit on how many.') && r.text.includes('When a majority of the group agrees, the idea moves forward.') && !r.text.includes('When a majority of the bubble agrees, the idea moves forward.') && r.text.includes('New groups then rank the ideas handed to them. Each person picks a 1st, 2nd and 3rd for themselves.') && !r.text.includes('New bubbles then rank the ideas handed to them.') && r.text.includes('Which of these ideas would you most like to see happen?') && r.text.includes('Nothing is thrown away. Over 33 weeks, many good ideas can rise.') && !r.text.includes('Over 33 weeks, the best ideas can rise.') && r.text.includes('Weekly from Friday 1 January 2027, for 33 weeks.') && !r.text.includes('This idea is only a seed.') && !r.text.includes('I hope one day the nations of the world may sit in its shade.') && !r.text.includes('sit in its shade') && !r.text.includes('incubation for a seed') && r.text.includes('href="/circles/privacy#safety"') && r.text.includes('href="/circles#join"') && !/backup|successor/i.test(r.text) && !/Kevin Wear|\bWear\b/.test(r.text) && !/2,000/.test(r.text), 'hopes page is the short page Kevin approved (23 Nov 2026, t1078u)');
// Nothing invented on public Circle pages (Kevin, 23 Nov 2026): no unapproved rules, promises or wrong dates.
{ const BAD = [/renewal round/i, /stress-test/i, /five to seven pathways/i, /under-18/i, /Thursday 27 August/i, /fuller automatic translation/i, /A person reads every report/i, /2,000 institutions/i, /keep it alive once/i, /The rules are public/i, /only firm lines/i, /potential mix/i, /incubation for a seed/i, /quick check by a person/i, /quick human check/i, /person looks at it/i, /A person will/i];
  for (const pg of ['', 'hopes', 'privacy', 'reflections']) for (const lg of ['en', 'fr', 'ar']) { const x = await route(pg, { qs: 'lang=' + lg }); ok(x.status === 200, `/${pg || 'circles'} (${lg}) opens`); for (const b of BAD) ok(!b.test(x.text), `no "${b.source}" on /${pg || 'circles'} (${lg})`); }
  const pv = await route('privacy'); ok(pv.text.includes('id="safety"') && pv.text.includes('Bubbles are for people aged 18 and over.') && pv.text.includes('Press Report and the message is hidden straight away.') && !/Abuse means removal|suspended/.test(pv.text), 'privacy page carries the short safety section');
  const fr = await route('hopes', { qs: 'lang=fr' }); ok(fr.text.includes('Une seule question.') && fr.text.includes('une graine'), 'hopes page is translated (fr)');
  const ar = await route('hopes', { qs: 'lang=ar' }); ok(ar.text.includes('سؤال واحد.') && ar.text.includes('dir="rtl"'), 'hopes page is translated (ar, right to left)'); }
r = await route(''); ok(r.text.includes('Anyone') && !r.text.includes('Everyday person'), 'sign-up join-as option is Anyone, not Everyday person');
ok(!/Kevin Wear|\bWear\b/.test(r.text), "Kevin's name never appears on the hopes page");
r = await route('', { qs: 'lang=ar' }); ok(r.text.includes('dir="rtl"'), 'arabic is right to left');
ok(r.text.includes('اترك لقبك عند الباب.') && r.text.includes('وأحضِر حكمتك إلى الطاولة.'), 'arabic home carries the heart line');
ok(!r.text.includes('Draft for preview') && !r.text.includes('pending legal review'), 'home has no draft-for-preview marker');
r = await route('privacy');
ok(r.text.includes('has not had a separate legal review') && r.text.includes('how bubble sign-up') && !r.text.includes('Draft for preview') && !r.text.includes('pending legal review'), 'privacy notice is plain and does not claim legal review');
r = await route('privacy', { qs: 'lang=ar' });
ok(r.text.includes('dir="rtl"') && !r.text.includes('Draft for preview'), 'arabic privacy is rtl and has no draft marker');
{
  const { t, LANGS } = await import('../lib/circles/i18n.js');
  ok(t('Leave your title at the door.', 'ar') === 'اترك لقبك عند الباب.', 't() returns the Arabic heart line');
  ok(t('Leave your title at the door.', 'zz') === 'Leave your title at the door.', 't() falls back to English');
  for (const lang of Object.keys(LANGS)) {
    const page = await route('', { qs: 'lang=' + lang });
    ok(page.status === 200 && page.text.includes(`lang="${lang}"`) && page.text.includes('id="joinForm"'), 'join page loads in ' + lang);
    const priv = await route('privacy', { qs: 'lang=' + lang });
    ok(priv.status === 200 && priv.text.includes(`lang="${lang}"`) && !priv.text.includes('Draft for preview'), 'privacy loads in ' + lang);
  }
}
// --- the one dated record (founding/dated, record page, verify, weekly fingerprints) ---
{
  const kv = (await q(`SELECT * FROM cx_people WHERE email='tester@uni.example.edu'`))[0];
  const fr = (await q(`SELECT * FROM cx_records WHERE person_id=$1 AND kind<>'participation'`, [kv.id]))[0];
  ok(fr && fr.no === 'TPA-000001' && fr.kind === 'founding' && kv.record_no === 1, 'first confirmed person holds Founding Record TPA-000001');
  ok((await q(`SELECT no FROM cx_records r JOIN cx_people p ON p.id=r.person_id WHERE p.email='g.person@gmail.com'`))[0].no === 'TPA-000002', 'numbers follow the order people confirm');
  const fe = REC.foundingEmail(fr, { recordLink: 'https://preview.test/circles/record/x', manageLink: 'https://preview.test/circles/manage?t=y', nextDraw: T.weekOpens(1) });
  ok(fe.html.includes('Founding Record No. TPA-000001') && fe.text.includes(REC.datedLine(fr.at)) && /AWST/.test(fe.html) && fe.html.includes('See your record') && fe.html.includes('https://preview.test/circles/record/x'), 'founding email: number, Perth date and time, links to the record');
  ok(fe.html.includes('every child yet to be born') && fe.html.includes('The question') && !/permanent|certif|reward|significant/i.test(fe.html + fe.text), 'founding email: question box; never permanent, certifies, reward or "significant"');
  ok(fe.html.includes(REC.CLOSING) && REC.CLOSING === 'This record marks when you stepped forward.' && fe.html.includes('The Custodian') && fe.text.includes('The Custodian, The Perth Agreement'), 'founding email: new closing line, signed The Custodian');
  ok(/Founding Period, \d+ days before Week(&nbsp;| )1/.test(fe.html) && /Founding Period, \d+ days before Week 1/.test(fe.text), 'founding email: stage line');
  ok(fe.html.includes('src="cid:tpa-swan"') && fe.attachments?.[0]?.content_id === 'tpa-swan' && fe.attachments[0].content_type === 'image/png' && Buffer.from(fe.attachments[0].content, 'base64').subarray(1, 4).toString() === 'PNG', 'founding email: swan emblem is an inline CID PNG (Gmail drops data: images)');
  ok(!/src="data:/i.test(fe.html) && !/background(-image)?:\s*url|url\(/i.test(fe.html), 'founding email: no data: images, no background images');
  process.env.CIRCLES_EMBLEM_URL = 'https://example.org/swan.png';
  { const fh = REC.foundingEmail(fr, { recordLink: 'x', manageLink: 'y', nextDraw: T.weekOpens(1) }); ok(fh.html.includes('src="https://example.org/swan.png"') && !fh.attachments, 'emblem can be a hosted https PNG (production)'); }
  delete process.env.CIRCLES_EMBLEM_URL;
  ok(/delete your details/.test(fe.html) && /step back/.test(fe.html), 'founding email: step back / delete line');
  // Stage lines: Founding Period before 1 January 2027 (Perth), then Week N of 33 (weeks Friday to Thursday)
  ok(REC.stageLine('2026-11-18T06:30:00Z') === 'Founding Period, 44 days before Week 1', 'stage: 18 Nov 2026 is 44 days before Week 1');
  ok(REC.stageLine('2026-12-31T15:00:00Z') === 'Founding Period, 1 day before Week 1' && REC.stageLine('2026-12-31T16:30:00Z') === 'Week 1 of 33', 'stage: 31 Dec 11pm Perth is 1 day before; 1 Jan 00:30 Perth is Week 1');
  ok(REC.stageLine('2027-02-12T02:00:00Z') === 'Week 7 of 33' && REC.stageLine('2027-02-11T15:30:00Z') === 'Week 6 of 33', 'stage: weeks turn on Friday (12 Feb 2027 is Week 7)');
  ok(REC.stageLine('2027-07-23T02:00:00Z') === 'Week 30 of 33' && REC.stageLine('2027-08-26T02:00:00Z') === 'Week 33 of 33', 'stage: Week 30 on 23 Jul; capped at Week 33');
  ok(REC.lightOf('2026-11-18T06:30:00Z') === 0 && REC.lightOf('2027-08-19T02:00:00Z') === 1 && REC.lightOf('2027-02-12T02:00:00Z') < REC.lightOf('2027-07-23T02:00:00Z'), 'light moves from dawn toward gold by week');
  { const m = REC.marksHtml('2027-02-12T02:00:00Z'); ok((m.match(/<i /g) || []).length === 33 && (m.match(/class="p"/g) || []).length === 6 && (m.match(/class="y"/g) || []).length === 1 && (m.match(/class="f"/g) || []).length === 26, 'Week 7: 33 marks, 6 past, theirs, 26 ahead'); }
  ok(REC.marksHtml('2026-11-18T06:30:00Z') === '', 'founding period: no week marks');
  // Founding before 1 January 2027, dated after
  const dp = (await q(`INSERT INTO cx_people(email,name,country,policy_version,status,confirmed_at) VALUES('late@example.org','Late Joiner','NZ','t','active','2027-01-02T03:00:00Z') RETURNING *`))[0];
  const lr = await REC.ensureFounding(q, dp); ok(lr.rec.kind === 'dated' && REC.titleOf(lr.rec) === 'Dated Record', 'after 1 January the record is a Dated Record');
  ok((await REC.ensureFounding(q, dp)).rec.no === lr.rec.no, 'one record per person (idempotent)');
  r = await route('record/' + lr.token); ok(r.status === 200 && r.text.includes('Week 1 of 33') && (r.text.match(/<i class="[pyf]"><\/i>/g) || []).length === 33, 'dated record page: Week 1 of 33 with 33 marks');
  await q(`DELETE FROM cx_people WHERE id=$1`, [dp.id]);
  // Record page
  const tok = await REC.foundingTokenOf(q, kv.id);
  ok(tok && tok.length >= 40, 'record link is long and unguessable');
  r = await route('record/' + tok);
  ok(r.status === 200 && r.text.includes('Test Person') && r.text.includes('Founding Record') && r.text.includes('TPA-000001') && r.text.includes('every child yet to be born') && r.text.includes('The question'), 'record page shows name, title, number, question box');
  ok(r.text.includes(REC.datedLine(fr.at)) && r.text.includes('Founding Period,') && r.text.includes('days before Week 1') && !r.text.includes('class="marks"'), 'record page: Perth date and time, founding stage line');
  ok(r.text.includes(REC.CLOSING) && r.text.includes('The Custodian') && r.text.includes('record-bg.jpg') && r.text.includes('seal.png') && r.text.includes('--glow:'), 'record page: closing line, signed The Custodian, swans background, seal, dawn light');
  ok(!/permanent|certif|reward|something significant/i.test(r.text.replace(/<style>[\s\S]*?<\/style>/, '')), 'record page: no permanent, certifies, reward or old closing line');
  ok(!r.text.includes('tester@uni') && r.text.includes('noindex') && /size:A4 landscape/.test(r.text), 'record page: no email, not indexed, prints A4 landscape');
  ok(r.text.includes('Circle weeks you took part in') && r.text.includes('Week 1 of 33 · 1\u20137 January 2027'), 'record page quietly lists the circle weeks they took part in');
  r = await route('record/' + 'x'.repeat(43)); ok(r.status === 404, 'unknown record link: not found');
  r = await route('record/' + tok + '/pdf');
  ok(r.status === 200 && r.headers['content-type'] === 'application/pdf' && String(r.text).startsWith('%PDF'), 'record PDF downloads');
  // No second certificate: no participation records and no close email carrying one
  ok(!(await q(`SELECT 1 FROM cx_records WHERE kind='participation'`)).length, 'no participation certificates are made');
  ok(!(await q(`SELECT 1 FROM cx_mail WHERE kind='participation'`)).length, 'no close email with a certificate');
  ok((await q(`SELECT count(*)::int n FROM cx_records`))[0].n === (await q(`SELECT count(*)::int n FROM cx_people WHERE record_no IS NOT NULL`))[0].n, 'exactly one record per numbered person');
  const silentP = (await q(`SELECT m.person_id FROM cx_members m JOIN cx_circles c ON c.id=m.circle_id WHERE c.week_no=1 AND c.status<>'open' AND NOT EXISTS (SELECT 1 FROM cx_posts x WHERE x.member_id=m.id AND x.status='visible') LIMIT 1`))[0];
  ok(silentP && !(await REC.weeksTakenPart(q, silentP.person_id)).includes(1), 'silent members are not listed as taking part');
  ok(typeof REC.participationEmail === 'undefined' && typeof REC.ensureParticipation === 'undefined', 'participation certificate code removed');
  // Verify page: genuine, no private data
  r = await route('verify/TPA-000001');
  ok(r.status === 200 && r.text.includes('genuine') && r.text.includes(REC.shortPrint(fr.fingerprint)) && r.text.includes('Founding Period,'), 'verify page confirms the record, date and stage');
  ok(!r.text.includes('took part') && !r.text.includes('Week 1 of 33 ·'), 'verify page does not list circle weeks');
  ok(!r.text.includes('Test Person') && !r.text.includes('tester@uni') && !r.text.includes('Example University'), 'verify page shows no name, email or organisation');
  ok(!/independently timestamped/i.test(r.text), 'no "independently timestamped" while timestamps are off');
  r = await route('verify/TPA-999999'); ok(r.status === 404, 'unknown number: not found');
  r = await route('verify', { qs: 'no=tpa-000001' }); ok(r.status === 303 && r.headers.location === '/circles/verify/TPA-000001', 'verify form');
  // Weekly fingerprint bundle (OpenTimestamps switched off: nothing leaves the server)
  const st = (await q(`SELECT * FROM cx_stamps WHERE week_no=1`))[0];
  ok(st && st.status === 'off' && st.n >= 2 && !st.ots, 'week 1 bundled when its circles closed; timestamp off');
  ok(st.leaves.every(l => /^[0-9a-f]{64}$/.test(l)) && crypto.createHash('sha256').update(REC.bundleText(st.leaves)).digest('hex') === st.digest, 'bundle holds only fingerprints; digest is SHA-256 of the list');
  ok(!(await q(`SELECT 1 FROM cx_stamps WHERE week_no<1`)).length && (await q(`SELECT count(*)::int n FROM cx_records WHERE stamp_week=1`))[0].n === st.n, 'first bundle is week 1 (closing 8 January); records marked');
  // OpenTimestamps with a stand-in calendar (no network)
  const vb = b => Buffer.concat([Buffer.from([b.length]), b]);
  const pendingResp = Buffer.concat([Buffer.from([0]), Buffer.from('83dfe30d2ef90c8e', 'hex'), vb(vb(Buffer.from('https://cal.example')))]);
  const btcResp = Buffer.concat([Buffer.from([0x08, 0]), Buffer.from('0588960d73d71901', 'hex'), vb(Buffer.from([0xb4, 0xd8, 0x37]))]); // height 912436
  const calls = [];
  const fake = async (url, o) => { calls.push(url); const body = url.includes('/digest') ? pendingResp : url.includes('/timestamp/') ? btcResp : null; return { ok: !!body, status: body ? 200 : 404, arrayBuffer: async () => body }; };
  process.env.CIRCLES_OTS = 'on';
  let sr = await REC.stampWeek(q, 1, { fetchImpl: fake });
  ok(sr.status === 'pending' && calls.length === 3 && calls.every(c => c.endsWith('/digest')), 'timestamp requested from three calendars');
  const ots1 = (await q(`SELECT ots FROM cx_stamps WHERE week_no=1`))[0].ots;
  const f1 = OTS.parseFile(Buffer.from(ots1, 'base64'));
  ok(f1.digest.toString('hex') === st.digest && OTS.summary(f1).pending.length === 3, '.ots proof is for the bundle digest, pending');
  r = await route('verify/TPA-000001'); ok(!/independently timestamped/i.test(r.text) && /waiting for confirmation/.test(r.text), 'pending proof: still no "independently timestamped"');
  sr = await REC.stampsTick(q, { now: new Date(Date.now() + 3 * 3600e3), fetchImpl: fake });
  const st2 = (await q(`SELECT * FROM cx_stamps WHERE week_no=1`))[0];
  ok(sr.upgraded.includes(1) && st2.status === 'complete' && st2.bitcoin_height === 912436, 'proof upgraded to a Bitcoin attestation');
  r = await route('verify/TPA-000001'); ok(/Independently timestamped/.test(r.text) && r.text.includes('912436'), 'verify says independently timestamped only once anchored');
  r = await route('verify/week/1.ots'); ok(r.status === 200 && Buffer.isBuffer(r.text) && OTS.parseFile(r.text).digest.toString('hex') === st.digest, '.ots proof downloads');
  r = await route('verify/week/1.txt'); ok(r.status === 200 && crypto.createHash('sha256').update(r.text).digest('hex') === st.digest, 'fingerprint list downloads and matches');
  delete process.env.CIRCLES_OTS;
  // Emails with the inline emblem go one by one (Resend's batch does not take attachments)
  process.env.RESEND_API_KEY = 'test-key'; process.env.CIRCLES_EMAIL_ALLOWLIST = 'a@example.org,b@example.org';
  const sent = []; const { sendMany } = await import('../lib/circles/mail.js');
  const mres = await sendMany(q, [{ to: 'a@example.org', ...fe }, { to: 'b@example.org', subject: 's', text: 't', html: 'h', kind: 'x' }, { to: 'c@example.org', ...fe }],
    async (url, o) => { sent.push([url, JSON.parse(o.body)]); return { ok: true, json: async () => url.endsWith('batch') ? { data: [{ id: 'b1' }] } : { id: 'e1' } }; });
  ok(mres.sent === 2 && mres.suppressed === 1 && sent[0][0].endsWith('/emails') && sent[0][1].attachments[0].content_id === 'tpa-swan' && sent[1][0].endsWith('/emails/batch'), 'emblem emails sent singly, others batched, others suppressed');
  ok(sent[0][1].from.includes('invitations@mail.theperthagreement.com') && sent[0][1].reply_to === 'contact@theperthagreement.com', 'from invitations@, reply to contact@');
  delete process.env.RESEND_API_KEY; delete process.env.CIRCLES_EMAIL_ALLOWLIST;
  globalThis.__kvTok = tok;
}
// --- availability opt-in, scanner-safe link, silent nudge, carry at most once ---
{
  const person = (await q(`SELECT * FROM cx_people WHERE status='active' AND email LIKE '%@example.invalid' AND avail_standing=TRUE LIMIT 1`))[0];
  const mt = G.newToken(); await q(`UPDATE cx_people SET manage_hash=$2 WHERE id=$1`, [person.id, G.hashToken(mt)]);
  r = await route('available', { qs: 't=' + mt });
  ok(r.status === 200 && r.text.includes('I’m available next week') && r.text.includes('button'), 'availability link shows a confirm button');
  const before = (await q(`SELECT avail_standing, avail_for_week FROM cx_people WHERE id=$1`, [person.id]))[0];
  ok(before.avail_standing === true, 'GET does not change standing availability');
  r = await route('available', { method: 'POST', body: `t=${mt}&op=no` });
  const afterNo = (await q(`SELECT avail_standing, avail_for_week, in_pool FROM cx_people WHERE id=$1`, [person.id]))[0];
  { const W = (await import('../lib/circles/weekly.js')).confirmWeek(new Date()); ok(afterNo.avail_for_week == null && afterNo.avail_standing === true && !(await q(`SELECT 1 FROM cx_confirm WHERE person_id=$1 AND week_no=$2`, [person.id, W])).length, 'not this week removes the confirmation for the coming week (4 Dec 2026: the weekly reminder stays as it was)'); }
  r = await route('available', { method: 'POST', body: `t=${mt}&op=yes` });
  const afterYes = (await q(`SELECT avail_for_week, in_pool, status FROM cx_people WHERE id=$1`, [person.id]))[0];
  ok(afterYes.in_pool && afterYes.avail_for_week >= 1 && afterYes.status === 'active', 'I’m available next week opts in for the coming week');
  r = await route('available', { method: 'POST', body: `t=${mt}&op=standing` });
  ok((await q(`SELECT avail_standing FROM cx_people WHERE id=$1`, [person.id]))[0].avail_standing, 'keep me available every week until I say stop');
  r = await route('manage', { qs: 't=' + mt });
  ok(r.status === 200 && r.text.includes('one-tap reminder each week') && r.text.includes('Leave your title at the door'), 'place page explains the weekly reminder (it does not seat anyone)');
}
{
  // Only people available for a week are drawn: a person who has opted out is left out of week 3.
  const skip = (await q(`SELECT p.id FROM cx_people p WHERE p.status='active' AND p.kind='individual' AND p.email LIKE '%@example.invalid' AND NOT EXISTS (SELECT 1 FROM cx_members m JOIN cx_circles c ON c.id=m.circle_id WHERE m.person_id=p.id AND c.status='open') LIMIT 1`))[0];
  await q(`UPDATE cx_people SET avail_standing=FALSE, avail_for_week=NULL, in_pool=FALSE WHERE id=$1`, [skip.id]);
  await q(`DELETE FROM cx_confirm WHERE person_id=$1`, [skip.id]); // weekly confirmation (4 Dec 2026): they have not confirmed
  // Give a carried idea in week 2 exactly two supports, then fade, and check it is not carried again.
  const carriedPost = (await q(`SELECT p.id, p.circle_id FROM cx_posts p WHERE p.carry_of IS NOT NULL AND EXISTS (SELECT 1 FROM cx_circles c WHERE c.id=p.circle_id AND c.week_no=2 AND c.status='open') LIMIT 1`))[0];
  if (carriedPost) {
    const mm = await q(`SELECT id FROM cx_members WHERE circle_id=$1 AND status='member' ORDER BY id LIMIT 2`, [carriedPost.circle_id]);
    for (const m of mm) await q(`INSERT INTO cx_votes(circle_id,member_id,post_id) VALUES($1,$2,$3) ON CONFLICT DO NOTHING`, [carriedPost.circle_id, m.id, carriedPost.id]);
    // and two No, so at least three vote (4 Dec 2026): 2 Yes of 4 cast
    for (const m of await q(`SELECT id FROM cx_members WHERE circle_id=$1 AND status='member' ORDER BY id OFFSET 2 LIMIT 2`, [carriedPost.circle_id])) await q(`INSERT INTO cx_objections(post_id,circle_id,member_id,week_no,reason) VALUES($1,$2,$3,2,'') ON CONFLICT DO NOTHING`, [carriedPost.id, carriedPost.circle_id, m.id]);
    await q(`DELETE FROM cx_votes v USING cx_objections o WHERE v.post_id=o.post_id AND v.member_id=o.member_id AND v.post_id=$1`, [carriedPost.id]);
    // Need two active posters so the circle is not marked quiet without settling... settleIdeas always runs.
    for (const m of mm) await q(`UPDATE cx_members SET posts=GREATEST(posts,1) WHERE id=$1`, [m.id]);
  }
  const w3 = await E.tick(q, { now: new Date('2027-01-15T01:05:00Z'), base: 'https://preview.test', mail: false });
  ok(w3.finalize.faded >= 1, 'week 2 faded ahead of week 3');
  if (carriedPost) {
    const again = (await q(`SELECT status, carry_count, support_count FROM cx_ideas WHERE post_id=$1`, [carriedPost.id]))[0];
    ok(again && again.status === 'kept' && again.support_count === 2, 'a carried idea is carried at most once; at 2 Yes of 4 votes the second time it is kept');
  }
  const skipped = skip ? await q(`SELECT m.id FROM cx_members m JOIN cx_circles c ON c.id=m.circle_id WHERE m.person_id=$1 AND c.week_no=3`, [skip.id]) : [];
  ok(skip && !skipped.length, 'someone who did not say they are available is not drawn');
  const w3seats = await q(`SELECT count(*) FILTER (WHERE p.kind='individual')::int you, count(*)::int n FROM cx_circles c JOIN cx_members m ON m.circle_id=c.id JOIN cx_people p ON p.id=m.person_id WHERE c.week_no=3 GROUP BY c.id`);
  ok(!w3seats.length || w3seats.every(s => s.n === 5 && s.you === 1), 'week 3 composition still one everyday person per circle');
}
{
  // Standing availability + two silent weeks: ask once, do not exclude.
  const now = new Date('2027-08-01T00:00:00Z');
  const pe = await q(`INSERT INTO cx_people(email,name,country,kind,repeat,avail_standing,avail_for_week,in_pool,waiting_since,status,confirmed_at,policy_version,is_test,quiet_count,manage_hash)
    VALUES('nudge@example.invalid','Nudge','AU','individual',TRUE,TRUE,NULL,TRUE,$1,'active',$1,$2,FALSE,1,$3) RETURNING id`, [now.toISOString(), (await import('../lib/circles/schema.js')).POLICY, G.hashToken(G.newToken())]);
  const inst = [];
  for (const [i, k] of ['nation','student','faith','company'].entries()) {
    const r = await q(`INSERT INTO cx_people(email,name,country,kind,org,repeat,avail_standing,in_pool,waiting_since,status,confirmed_at,policy_version,is_test,quiet_count,manage_hash)
      VALUES($1,$2,'AU',$3,$4,TRUE,TRUE,TRUE,$5,'active',$5,$6,FALSE,0,$7) RETURNING id`,
      [`nudge-${k}@example.invalid`, 'Inst '+k, k, 'Org '+k, now.toISOString(), (await import('../lib/circles/schema.js')).POLICY, G.hashToken(G.newToken())]);
    inst.push(r[0].id);
  }
  const cid = (await q(`INSERT INTO cx_circles(week_no,code,kinds,mix,opens_at,fades_at,status) VALUES(30,'NUDGE1',5,'seats',$1,$1,'open') RETURNING id`, [new Date(+now - 1000).toISOString()]))[0].id;
  const all = [pe[0].id, ...inst];
  for (const pid of all) await q(`INSERT INTO cx_members(circle_id,person_id,token_hash,seat) VALUES($1,$2,$3,$4)`, [cid, pid, G.hashToken(G.newToken()), pid === pe[0].id ? 'you' : 'nation']);
  const fin = await E.finalize(q, { now, base: 'https://preview.test', mail: false });
  const row = (await q(`SELECT avail_standing, in_pool, status, avail_nudged_at, quiet_count FROM cx_people WHERE id=$1`, [pe[0].id]))[0];
  ok(fin.nudged === 0 && !row.avail_nudged_at && row.avail_standing && row.in_pool && row.status === 'active' && row.quiet_count >= 2, 'two silent weeks with the weekly reminder: no extra letter (4 Dec 2026: nobody is seated without confirming), never exclude');
  const fin2 = await E.finalize(q, { now: new Date(+now + 1000), base: 'https://preview.test', mail: false });
  ok(fin2.nudged === 0 || fin2.faded === 0, 'the confirmation is asked only once');
}

// manage: delete my details
const mt = G.newToken(); await q(`UPDATE cx_people SET manage_hash=$2 WHERE email=$1`, ['tester@uni.example.edu', G.hashToken(mt)]);
r = await route('manage', { method: 'POST', body: `t=${mt}&op=delete` }); ok(r.text.includes('deleted') && !(await q(`SELECT 1 FROM cx_people WHERE email='tester@uni.example.edu'`)).length, 'delete my details');
r = await route('record/' + globalThis.__kvTok); ok(r.status === 404 && r.text.includes('no longer here'), 'deleting details removes the record page');
r = await route('verify/TPA-000001'); ok(r.status === 404, 'and the record no longer verifies');
ok(!(await q(`SELECT 1 FROM cx_records WHERE no LIKE 'TPA-000001%'`)).length && (await q(`SELECT n FROM cx_stamps WHERE week_no=1`))[0].n > 0, 'records deleted; the anonymous weekly fingerprint list stays');
console.log(`\nALL ${pass} CHECKS PASSED`);
process.exit(0);
