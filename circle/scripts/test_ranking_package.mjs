// The ranking package (4 Dec 2026): fives only, weekly confirmation with two choices, proposers spread, no self-vote
// with no-decision re-hearing, safe merge, +tag stripping, reader translation switch OFF. Isolated in-memory database.
// CIRCLES_ENGINE / RELAY / OTS stay off. No email is sent.
import assert from 'node:assert/strict';
process.env.PGLITE_DIR = 'memory://';
process.env.SESSION_SECRET ||= 'test-secret-for-circles-0123456789';
process.env.ADMIN_PASSWORD ||= 'admin-password-for-tests-0123';
process.env.CIRCLES_TEST_MODE = '1';
for (const k of ['DATABASE_URL', 'POSTGRES_URL', 'TURNSTILE_SECRET_KEY', 'RESEND_API_KEY', 'CIRCLES_ENGINE', 'CIRCLES_RELAY', 'CIRCLES_OTS', 'CIRCLES_TRANSLATE', 'CIRCLES_TRANSLATE_PROVIDER', 'DEEPL_API_KEY']) delete process.env[k];
const { db } = await import('../lib/core.js');
const { circlesSchema } = await import('../lib/circles/schema.js');
const D = await import('../lib/circles/draw.js');
const E = await import('../lib/circles/engine.js');
const R = await import('../lib/circles/rise.js');
const WK = await import('../lib/circles/weekly.js');
const A = await import('../lib/circles/api.js');
const T = await import('../lib/circles/time.js');
const G = await import('../lib/circles/guard.js');
const { normPracticeEmail } = await import('../lib/circles/practice-method-b.js');
const { t } = await import('../lib/circles/i18n.js');
let pass = 0; const ok = (c, m) => { assert.ok(c, m); pass++; console.log('PASS', m); };
const seeded = s => () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; };

// ---------- 1. Draw: fives only ----------
const KINDS = ['nation', 'student', 'faith', 'company'];
let nid = 1;
const mk = (kind, extra = {}) => ({ id: nid++, kind, country: ['AU', 'FR', 'KE', 'BR', 'IN', 'JP'][nid % 6], waiting_since: new Date(Date.UTC(2026, 11, 1 + (nid % 20))).toISOString(), ...extra });
for (const [ni, nyou, nai, seed] of [[0, 23, 0, 1], [41, 79, 0, 2], [7, 3, 0, 3], [400, 30, 12, 4], [3, 1, 0, 5], [16, 4, 9, 6], [0, 0, 4, 7], [2100, 900, 503, 8]]) {
  const pool = [...Array.from({ length: ni }, (_, i) => mk(KINDS[i % 4], { proposer: i % 3 === 0 })), ...Array.from({ length: nyou }, (_, i) => mk('individual', { proposer: i % 4 === 0 })), ...Array.from({ length: nai }, () => mk('ai'))];
  const r = D.drawStreams(pool, { rand: seeded(seed), cap: 400 });
  const seated = r.circles.reduce((a, c) => a + c.members.length, 0);
  ok(r.circles.every(c => c.members.length === 5), `pool ${ni}+${nyou}+${nai}: every bubble has exactly five`);
  ok(seated + r.waiting.length === pool.length, `pool ${ni}+${nyou}+${nai}: everyone is seated or waiting`);
  const peopleWait = r.waiting.filter(p => p.kind !== 'ai').length, aiWait = r.waiting.filter(p => p.kind === 'ai').length;
  ok(peopleWait <= 4 && aiWait <= 4, `pool ${ni}+${nyou}+${nai}: at most four people (and four AIs) wait (${peopleWait}, ${aiWait})`);
  ok(r.invited.every(c => c.members.filter(m => m.seat === 'you').length === 1 && c.members.filter(m => D.isInstitution(m)).length === 4), `pool ${ni}+${nyou}+${nai}: invited bubbles are four institutions plus the seat kept for anyone`);
  ok(r.ai.every(c => c.members.every(m => m.kind === 'ai')) && r.open.every(c => c.members.every(m => m.kind !== 'ai')), `pool ${ni}+${nyou}+${nai}: AIs never mix with people`);
  const ppl = [...r.invited, ...r.open];
  if (ppl.length > 1) {
    const counts = ppl.map(c => c.members.filter(m => m.proposer).length);
    const swappableExists = ppl.some(c => c.members.some(m => m.kind === 'individual')) ;
    if (swappableExists && ni < 1000) ok(Math.max(...counts) - Math.min(...counts) <= 2, `pool ${ni}+${nyou}+${nai}: proposers spread (${Math.min(...counts)}..${Math.max(...counts)})`);
  }
}
{ // longest-waiting first: the four left over are the newest
  const pool = Array.from({ length: 14 }, (_, i) => ({ id: 1000 + i, kind: 'individual', country: 'AU', waiting_since: new Date(Date.UTC(2026, 11, 1 + i)).toISOString() }));
  const r = D.drawStreams(pool, { rand: seeded(9) });
  ok(r.waiting.map(p => p.id).sort().join() === '1010,1011,1012,1013', 'the people left waiting are the most recent; the longest-waiting are seated');
}
{ // spreading: 5 proposers in one queue position block are spread one per bubble
  const pool = Array.from({ length: 25 }, (_, i) => ({ id: 2000 + i, kind: 'individual', country: 'AU', waiting_since: '2026-12-01', proposer: i < 5 }));
  const r = D.drawStreams(pool, { rand: () => 0.0001 });
  ok(r.circles.every(c => c.members.filter(m => m.proposer).length === 1), 'five proposers in five bubbles: one each');
}
ok(D.supportSeats('open', 3) === 5 && D.supportSeats('invited', 4) === 5, 'every bubble counts five seats');

// ---------- 2. The gate: no self-vote ----------
const G1 = o => D.gateOutcome({ authorId: 1, ...o }).outcome;
ok(G1({ yesIds: [1, 2, 3, 4], noIds: [5] }) === 'forwarded', '3 Yes of the other 4 forwards (the author’s own Yes is ignored)');
ok(G1({ yesIds: [1, 2, 3], noIds: [4, 5] }) === 'carried', '2 Yes, 2 No from the others carries once');
ok(D.gateOutcome({ authorId: 1, yesIds: [2, 3], noIds: [4, 5], alreadyCarried: true }).outcome === 'kept', 'an idea already carried is not carried again');
ok(G1({ yesIds: [2, 3], noIds: [4] }) === 'forwarded', 'one of the others silent: 2 of 3 forwards');
ok(G1({ yesIds: [2], noIds: [3, 4] }) === 'kept', 'one silent: 1 of 3 does not');
ok(G1({ yesIds: [1, 2, 3] }) === 'nodecision', 'two of the others silent: no decision (the author’s Yes never makes up the count)');
ok(G1({ yesIds: [2, 3, 4, 5] }) === 'forwarded' && G1({ noIds: [2, 3, 4, 5] }) === 'kept', '4 of 4 forwards; 0 of 4 is kept');
ok(D.gateOutcome({ authorId: null, yesIds: [1, 2, 3], noIds: [4, 5] }).outcome === 'forwarded', 'an idea from elsewhere: 3 of 5 forwards');
ok(D.gateOutcome({ authorId: 1, yesIds: [2], noIds: [2, 3, 4] }).cast === 3, 'a member with both a Yes and a No counts once');

// ---------- 3. Confirmation, draw, gate and re-hearing on the database ----------
const q = await db(); await circlesSchema(q);
const before = new Date(+WK.confirmCutoff(1) - 3600e3);
ok(WK.confirmWeek(before) === 1 && WK.confirmWeek(new Date(+WK.confirmCutoff(1) + 1000)) === 2, 'confirmations close 24 hours before a week opens; after that they count for the next week');
ok(+T.weekOpens(1) - +WK.confirmCutoff(1) === 24 * 3600e3, 'the cutoff is exactly 24 hours before the week opens');
const people = [];
for (let i = 0; i < 23; i++) {
  const r = await q(`INSERT INTO cx_people(email,name,country,kind,status,avail_standing,repeat,in_pool,waiting_since,lang,policy_version) VALUES($1,$2,$3,'individual','active',TRUE,TRUE,TRUE,$4,'en','test') RETURNING *`,
    [`p${i}@example.org`, `P${i}`, ['AU', 'FR', 'KE'][i % 3], new Date(Date.UTC(2026, 10, 1 + i)).toISOString()]);
  people.push(r[0]);
}
for (let i = 0; i < 20; i++) ok((await WK.confirmFor(q, people[i], { role: i < 4 ? 'idea' : 'judge', now: before })).week === 1, `person ${i} confirms for week 1`) ;
ok((await WK.confirmFor(q, people[0], { role: 'maybe', now: before })).error, 'only the two choices are accepted');
ok((await WK.confirmFor(q, people[22], { role: 'judge', now: new Date(+WK.confirmCutoff(1) + 60e3) })).week === 2, 'a confirmation after the cutoff counts for week 2');
const r1 = await E.drawWeek(q, 1, { now: T.weekOpens(1), mail: false, base: 'https://x.test', rand: seeded(11) });
ok(r1.circles === 4 && r1.people === 20 && r1.waiting === 0, `20 confirmed people make four bubbles of five (${r1.circles}, ${r1.people})`);
const seatedIds = new Set((await q(`SELECT person_id FROM cx_members WHERE week_no=1`)).map(r => r.person_id));
ok(![20, 21, 22].some(i => seatedIds.has(people[i].id)), 'people with "every week" switched on but no confirmation are not drawn');
const circ = await q(`SELECT id FROM cx_circles WHERE week_no=1 ORDER BY id`);
const propPer = [];
for (const c of circ) propPer.push((await q(`SELECT count(*)::int n FROM cx_members m JOIN cx_confirm k ON k.person_id=m.person_id AND k.week_no=1 WHERE m.circle_id=$1 AND k.role='idea'`, [c.id]))[0].n);
ok(propPer.every(n => n === 1), `four proposers are spread one per bubble (${propPer.join(',')})`);
// Bubble A: author's idea, author Yes + 2 others Yes + 1 No (cast 3 by others: forwards). Bubble B: only 2 others vote (no decision).
const memsOf = async cid => q(`SELECT id, person_id FROM cx_members WHERE circle_id=$1 ORDER BY id`, [cid]);
const [A1, B1, C1] = [await memsOf(circ[0].id), await memsOf(circ[1].id), await memsOf(circ[2].id)];
await q(`UPDATE cx_members SET posts=1`);
const post = async (cid, mid, body) => (await q(`INSERT INTO cx_posts(circle_id,member_id,body,is_idea,status) VALUES($1,$2,$3,TRUE,'visible') RETURNING id`, [cid, mid, body]))[0].id;
const yes = (cid, mid, pid) => q(`INSERT INTO cx_votes(circle_id,member_id,post_id) VALUES($1,$2,$3)`, [cid, mid, pid]);
const no = (cid, mid, pid) => q(`INSERT INTO cx_objections(post_id,circle_id,member_id,week_no,reason) VALUES($1,$2,$3,1,'')`, [pid, cid, mid]);
const pa = await post(circ[0].id, A1[0].id, 'School gardens that feed every child a hot lunch, grown and cooked by the community together');
await yes(circ[0].id, A1[0].id, pa); await yes(circ[0].id, A1[1].id, pa); await yes(circ[0].id, A1[2].id, pa); await no(circ[0].id, A1[3].id, pa);
const pb = await post(circ[1].id, B1[0].id, 'A daily meal card that works in every market stall in every village');
await yes(circ[1].id, B1[0].id, pb); await yes(circ[1].id, B1[1].id, pb); await yes(circ[1].id, B1[2].id, pb);
const pc = await post(circ[2].id, C1[0].id, 'Mothers and babies first: a guaranteed meal for every pregnant woman');
await yes(circ[2].id, C1[1].id, pc); await yes(circ[2].id, C1[2].id, pc); await no(circ[2].id, C1[3].id, pc); await no(circ[2].id, C1[4].id, pc);
// The API refuses the author's own vote.
ok(A.OWN_VOTE_MSG && /own idea/.test(A.OWN_VOTE_MSG), 'there is a plain message for an author trying to vote on their own idea');
const f1 = await E.finalize(q, { now: new Date(+T.weekFades(1) + 1000), mail: false, base: 'https://x.test' });
const st = async pid => (await q(`SELECT status, support_count, votes_cast, nd_count FROM cx_ideas WHERE post_id=$1`, [pid]))[0];
const sa = await st(pa), sb = await st(pb), sc = await st(pc);
ok(sa.status === 'forwarded' && sa.support_count === 2 && sa.votes_cast === 3, `author Yes ignored; 2 of the 3 others who voted forwards (${JSON.stringify(sa)})`);
ok(sb.status === 'nodecision' && sb.nd_count === 1, `only two of the others voted: no decision (${JSON.stringify(sb)})`);
ok(sc.status === 'carried', `2 Yes, 2 No from the others carries once (${sc.status})`);
const hb = await q(`SELECT 1 FROM cx_hearings h JOIN cx_posts p ON p.card_id=h.card_id WHERE p.id=$1`, [pb]);
ok(!hb.length, 'no decision records no hearing, so the idea is not marked down');
ok(f1.nodecision === 1 && f1.forwarded >= 1 && f1.merge && f1.merge.remaining === 0, `finalize reports no-decision ideas and the merge step (${JSON.stringify(f1.merge)})`);
// Week 2: confirm 15, draw; the no-decision and carried ideas are heard again in fresh bubbles.
const before2 = new Date(+WK.confirmCutoff(2) - 3600e3);
for (let i = 0; i < 15; i++) await WK.confirmFor(q, people[i], { role: 'judge', now: before2 });
const r2 = await E.drawWeek(q, 2, { now: T.weekOpens(2), mail: false, base: 'https://x.test', rand: seeded(12) });
ok(r2.circles === 3 && r2.carries === 2, `week 2: three bubbles, the carried idea and the no-decision idea are placed again (${r2.carries})`);
const re = await q(`SELECT p.circle_id, i.status FROM cx_ideas i JOIN cx_posts p ON p.id=i.to_post_id WHERE i.post_id=$1`, [pb]);
ok(re.length === 1, 'the no-decision idea is re-heard in a week-2 bubble');
// In week 2 the re-heard idea gets no votes again -> nodecision 2; a third time -> stops after twice.
await E.finalize(q, { now: new Date(+T.weekFades(2) + 1000), mail: false, base: 'https://x.test' });
const nd2 = (await q(`SELECT i.status, i.nd_count FROM cx_ideas i JOIN cx_posts p ON p.id=i.post_id WHERE p.carry_of=(SELECT id FROM cx_ideas WHERE post_id=$1)`, [pb]))[0];
ok(nd2.status === 'nodecision' && nd2.nd_count === 2, `heard again, still no decision: count 2 (${JSON.stringify(nd2)})`);
// Waiting: 7 confirm for week 3 -> 5 seated, 2 wait and are confirmed for week 4 automatically.
const before3 = new Date(+WK.confirmCutoff(3) - 3600e3);
for (let i = 0; i < 7; i++) await WK.confirmFor(q, people[i], { role: 'judge', now: before3 });
const r3 = await E.drawWeek(q, 3, { now: T.weekOpens(3), mail: false, base: 'https://x.test', rand: seeded(13) });
ok(r3.circles === 1 && r3.waiting === 2, `week 3: one bubble of five, two wait (${r3.circles}, ${r3.waiting})`);
const w4 = await q(`SELECT count(*)::int n FROM cx_confirm WHERE week_no=4 AND source='waiting'`);
ok(w4[0].n === 2, 'the two left waiting are confirmed for week 4 automatically: first in line');
ok(r3.carries >= 1, 'the second no-decision idea is heard again (its second re-hearing)');
await E.finalize(q, { now: new Date(+T.weekFades(3) + 1000), mail: false, base: 'https://x.test' });
const nd3 = await q(`SELECT i.status, i.nd_count FROM cx_ideas i WHERE i.nd_count=3`);
for (let i = 0; i < 10; i++) await WK.confirmFor(q, people[i], { role: 'judge', now: new Date(+WK.confirmCutoff(4) - 3600e3) });
const r4 = await E.drawWeek(q, 4, { now: T.weekOpens(4), mail: false, base: 'https://x.test', rand: seeded(14) });
ok(nd3.length === 1 && !(await q(`SELECT 1 FROM cx_ideas WHERE nd_count=3 AND to_circle_id IS NOT NULL`)).length, 'after two re-hearings with no decision, it is not placed again');

// ---------- 4. Place page: two choices, reminder wording, no seat from "every week" ----------
const tok = G.newToken();
await q(`UPDATE cx_people SET manage_hash=$2 WHERE id=$1`, [people[22].id, G.hashToken(tok)]);
const call = (handler, { method = 'GET', url = '/', body } = {}) => new Promise(async resolve => {
  const data = body ? new URLSearchParams(body).toString() : '';
  const req = { method, url, headers: { host: 'x.test', 'x-forwarded-proto': 'https', 'content-type': 'application/x-www-form-urlencoded', cookie: '' }, socket: { remoteAddress: '127.0.0.1' }, async *[Symbol.asyncIterator]() { if (data) yield data; } };
  const h = {}; const res = { statusCode: 200, setHeader: (k, v) => { h[k.toLowerCase()] = v; }, getHeader: k => h[k.toLowerCase()], end: s => resolve({ status: res.statusCode, headers: h, text: s || '' }) };
  await handler(req, res, q);
});
const pg = await call(A.manage, { url: `/circles/manage?t=${tok}` });
ok(pg.text.includes('I have an idea to share') && pg.text.includes('I’m here to judge') && pg.text.includes('confirm-idea'), 'the place page offers the two choices');
ok(pg.text.includes('Stop the weekly reminder') && pg.text.includes('one-tap reminder'), 'with "every week" on, the place page says it is a reminder that does not seat anyone');
const wk = WK.confirmWeek(new Date());
const posted = await call(A.manage, { method: 'POST', url: '/circles/manage', body: { t: tok, op: 'confirm-idea' } });
ok(posted.status === 303 && (await WK.confirmationOf(q, people[22].id, wk))?.role === 'idea', 'pressing "I have an idea to share" confirms for the coming week');
await call(A.manage, { method: 'POST', url: '/circles/manage', body: { t: tok, op: 'avail-no' } });
ok(!(await WK.confirmationOf(q, people[22].id, wk)), '"I can’t take part" removes the confirmation');
await call(A.manage, { method: 'POST', url: '/circles/manage', body: { t: tok, op: 'avail-yes' } });
ok((await WK.confirmationOf(q, people[22].id, wk))?.role === 'judge', 'the older one-button form in letters already sent still works (as a judge)');
const av = await call(A.available, { url: `/circles/available?t=${tok}` });
ok(av.text.includes('I have an idea to share') && av.text.includes('Confirmations close'), 'the one-tap page from a reminder shows the two choices and the cutoff');
ok(t('I have an idea to share', 'fr') !== 'I have an idea to share' && t('You have not confirmed for week {week}. To be in a bubble that week, choose one of the two buttons below before {cutoff}.', 'ja').includes('{cutoff}'), 'new wording is translated');

// ---------- 5. Safe merge ----------
const card = async body => (await q(`INSERT INTO cx_cards(first_week, body) VALUES(1,$1) RETURNING id`, [body]))[0].id;
const c1 = await card('Free breakfast at every primary school in every country on earth today');
const c2 = await card('Free breakfast at every primary school in every country on earth today!');
const c3 = await card('A completely different idea about rainwater tanks for village gardens');
const m0 = await R.mergePendingCxCards(q, { budgetMs: -1, report: true });
ok(m0.checked === 0 && m0.remaining >= 3, 'out of time: nothing is lost; progress waits for the next run');
const m1 = await R.mergePendingCxCards(q, { report: true });
const k1 = (await q(`SELECT status, merged_into FROM cx_cards WHERE id=$1`, [c2]))[0];
ok(m1.merged === 1 && k1.status === 'merged' && k1.merged_into === c1, 'the same words merge into the older idea, which keeps its number');
ok(m1.remaining === 0 && (await R.mergePendingCxCards(q, { report: true })).checked === 0, 'checked ideas are not checked again');
const c4 = await card('Free breakfast at every primary school in every country on earth today.');
ok((await R.mergePendingCxCards(q, { report: true })).merged === 1, 'a new duplicate is caught on the next run');
ok((await q(`SELECT status FROM cx_cards WHERE id=$1`, [c3]))[0].status === 'active', 'a different idea is never merged');

// ---------- 6. Accounts ----------
ok(normPracticeEmail('Pat+bubbles@Outlook.com') === 'pat@outlook.com' && normPracticeEmail('a+x@icloud.com') === 'a@icloud.com' && normPracticeEmail('a+x@fastmail.com') === 'a@fastmail.com' && normPracticeEmail('a+x@proton.me') === 'a@proton.me', '+tags are stripped for Outlook, iCloud, Fastmail and Proton');
ok(normPracticeEmail('a.b+x@gmail.com') === 'ab@gmail.com' && normPracticeEmail('a.b+x@example.org') === 'a.b+x@example.org', 'Gmail unchanged; other providers untouched');
ok(await G.turnstileOk('', '1.1.1.1') === true, 'Turnstile is off only when no secret is configured (it is configured in production)');

// ---------- 7. Reader translation stays OFF ----------
ok(!WK.translationOn() && WK.translateProvider({ CIRCLES_TRANSLATE: 'provider', CIRCLES_TRANSLATE_PROVIDER: 'deepl' }) === null && WK.translateProvider({ CIRCLES_TRANSLATE: 'provider', CIRCLES_TRANSLATE_PROVIDER: 'deepl', DEEPL_API_KEY: 'k:fx' }) === 'deepl', 'translation provider is off unless the switch and a key are both set');
const fakeFetch = async (url, o) => ({ ok: true, json: async () => ({ translations: JSON.parse(o.body).text.map(s => ({ text: 'FR:' + s })) }) });
ok((await WK.callProvider('deepl', ['hello'], 'fr', { env: { DEEPL_API_KEY: 'k:fx' }, fetchImpl: fakeFetch }))[0] === 'FR:hello', 'provider call shape (DeepL, fake network)');
ok(!process.env.CIRCLES_ENGINE && !process.env.CIRCLES_RELAY && !process.env.CIRCLES_OTS, 'engine, relay and OTS stay off');
// ---------- the board: a leading group of about ten ----------
{ const mkC = (id, mu) => ({ id, ts_mu: mu, ts_sigma: 1, backed: 1, ranking_passes: 3, rankings: 3, examined: 3, points: 0, even: 0 });
  const cs = Array.from({ length: 20 }, (_, i) => mkC(100 - i, 40 - i));
  const ranked = R.rankCards(cs), lead = R.leadingGroup(ranked);
  ok(R.LEADING_GROUP === 10 && lead.length === 10 && lead.every((c, i, a) => !i || a[i - 1].id < c.id), 'the board shows a leading group of ten, in no particular order (by number)');
  ok(new Set(lead.map(c => c.id)).size === 10 && lead.every(c => ranked.slice(0, 10).includes(c)), 'the leading group is the top ten by score');
  const tie = R.rankCards([...cs.slice(0, 10), mkC(5, 31), mkC(6, 31)]);
  ok(R.leadingGroup(tie).length === 12, 'ideas tied with the last one in join the group (about ten)');
  ok(R.leadingGroup([]).length === 0, 'no ideas, no group'); }
console.log(`\n${pass} passed`);
