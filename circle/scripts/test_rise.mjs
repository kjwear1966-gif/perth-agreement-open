// How the best ideas rise: scorecard, ranking by share, breadth, fair hearing, improve/object, privacy.
// Run: node scripts/test_rise.mjs   (isolated in-memory database, no email, engine stays off)
import assert from 'node:assert/strict';
process.env.PGLITE_DIR = 'memory://';
process.env.SESSION_SECRET ||= 'test-secret-for-circles-0123456789';
process.env.ADMIN_PASSWORD ||= 'admin-password-for-tests-0123';
process.env.CIRCLES_TEST_MODE = '1';
delete process.env.DATABASE_URL; delete process.env.POSTGRES_URL; delete process.env.TURNSTILE_SECRET_KEY; delete process.env.RESEND_API_KEY; delete process.env.CIRCLES_ENGINE;
const { db } = await import('../lib/core.js');
const { circlesSchema, POLICY } = await import('../lib/circles/schema.js');
const A = await import('../lib/circles/api.js');
const E = await import('../lib/circles/engine.js');
const R = await import('../lib/circles/rise.js');
const G = await import('../lib/circles/guard.js');
const q = await db(); await circlesSchema(q);
let pass = 0; const ok = (c, m) => { assert.ok(c, m); pass++; console.log('PASS', m); };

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

// ---------- pure rules ----------
ok(R.outcomeOf(3) === 'forward' && R.outcomeOf(5) === 'forward', 'a majority of five (3) moves an idea forward');
ok(R.outcomeOf(2) === 'carry' && R.outcomeOf(2, { alreadyCarried: true }) === 'kept', 'two Yes short of a majority: carried once, only once');
ok(R.outcomeOf(1) === 'kept' && R.outcomeOf(0) === 'kept', 'fewer than two: kept, never thrown away');
ok(R.outcomeOf(2, { need: 2 }) === 'forward', 'a three-member bubble: 2 Yes is a majority and moves the idea forward (FORWARD=3 mismatch fixed)');
ok(R.applyHearing({ examined: 0, backed: 0, seat_back: {} }, { yesSeats: ['you', 'nation'], need: 2 }).card.backed === 1, 'the private record counts a 2-of-3 majority as backed');
const full = { you: 1, nation: 1, student: 1, faith: 1, company: 1 };
const C = (id, examined, backed, seat_back = full, first_week = 1, status = 'active', points = 0, even = 0, rankings = 0) => ({ id, examined, backed, seat_back, first_week, status, points, even, rankings });
{
  ok(R.pointsFor(1) === 3 && R.pointsFor(2) === 2 && R.pointsFor(3) === 1 && R.pointsFor(4) === 0, '1st = 3 points, 2nd = 2, 3rd = 1');
  ok(R.PRIOR === 10, 'PRIOR is 10 (two full rooms of 5)');
  ok(Math.abs(R.scoreOfPoints(C(1, 0, 1)) - 1) < 1e-9, 'a new idea starts at an even score of 1');
  // 40 people ranked A at twice an even share; B was ranked by 3 people, each giving it 1st.
  const A = C(1, 10, 1, full, 1, 'active', 96, 48, 40), B = C(2, 1, 1, full, 30, 'active', 9, 3.6, 3);
  ok(R.scoreOfPoints(A) > R.scoreOfPoints(B) && R.scoreOfPoints(B) > 1, 'one lucky bubble does not outrank long, strong evidence, but lifts a new idea above even');
  const late = C(3, 4, 1, full, 25, 'active', 60, 24, 20);
  ok([...[A, late, B].sort((a, b) => R.scoreOfPoints(b) - R.scoreOfPoints(a) || (b.rankings - a.rankings))][0].id === 3, 'shadow points scores are averages, not totals: a week-25 idea ranked highly by 20 people outranks an early idea with more points');
  const lateB = { ...late, ts_mu: 32, ts_sigma: 3, ranking_passes: 20 }, earlyB = { ...A, ts_mu: 26, ts_sigma: 5, ranking_passes: 40 };
  ok(R.rankCards([earlyB, lateB, B])[0].id === 3, 'Method B ranks by cautious skill, not by total points');
  ok(R.rankCards([A, C(4, 1, 0)]).length === 1, 'only ideas a majority backed somewhere are in the ranked list');
  const r = R.rankingOf([10, 11, 12, 13, 14], [{ member_id: 1, post_id: 10, rank: 1 }, { member_id: 1, post_id: 11, rank: 2 }, { member_id: 1, post_id: 12, rank: 3 }, { member_id: 2, post_id: 11, rank: 1 }]);
  ok(r.points.get(10) === 3 && r.points.get(11) === 5 && r.points.get(13) === 0 && r.people === 2 && [10, 11, 12, 13, 14].every(id => r.rankersOf.get(id) === 2 && Math.abs(r.evenOf.get(id) - 9 / 5) < 1e-9), 'one bubble: points per idea, people who ranked, and an even share of the points given');
  const none = R.rankingOf([10, 11], []);
  ok(none.people === 0 && [10, 11].every(id => none.evenOf.get(id) === 0 && none.rankersOf.get(id) === 0), 'a bubble where nobody ranked adds no points and no even share');
  // Open ideas lifted on Thursday (verifier, 23 Nov 2026): 5 people ranked the 5 earlier ideas on Monday; one
  // open idea arrives on Thursday. Nobody who ranked before it arrived counts for it, either way.
  const MON = Date.parse('2027-01-04T02:00:00Z'), THU = Date.parse('2027-01-07T01:00:00Z'), FRI = THU + 864e5;
  const early = [1, 2, 3, 4, 5], open = 6, all = [...early, open], arrived = new Map([...early.map(id => [id, MON - 864e5]), [open, THU]]);
  const monPicks = [1, 2, 3, 4, 5].flatMap(m => [1, 2, 3].map(rank => ({ member_id: m, post_id: early[(m + rank) % 5], rank, at: MON })));
  const v = R.rankingOf(all, monPicks, arrived);
  ok(v.points.get(open) === 0 && v.evenOf.get(open) === 0 && v.rankersOf.get(open) === 0, 'Thursday open idea: people who ranked on Monday give it neither points nor an even share');
  ok(R.scoreOfPoints(R.applyRanking(C(9, 1, 1), R.rankShare(v, open))) === 1, 'Thursday open idea: it does not score below even just for arriving late (score stays exactly 1)');
  ok(early.every(id => v.rankersOf.get(id) === 5) && Math.abs(early.reduce((a, id) => a + v.evenOf.get(id), 0) - 30) < 1e-9 && Math.abs(v.evenOf.get(1) - 6) < 1e-9, 'the five earlier ideas share the Monday points evenly among themselves (30 points, 6 each)');
  const old = R.rankingOf(all, monPicks.map(({ at, ...x }) => x), arrived);
  ok(old.evenOf.get(open) === 5 && R.scoreOfPoints(R.applyRanking(C(9, 1, 1), R.rankShare(old, open))) < 1, 'without save times (the old rule) the late idea would have been marked down: even share 5, score below 1');
  const fri = monPicks.filter(x => x.member_id > 2).concat([{ member_id: 1, post_id: open, rank: 1, at: FRI }, { member_id: 1, post_id: 1, rank: 2, at: FRI }, { member_id: 2, post_id: 2, rank: 1, at: FRI }]);
  const w = R.rankingOf(all, fri, arrived);
  ok(w.rankersOf.get(open) === 2 && w.points.get(open) === 3 && Math.abs(w.evenOf.get(open) - (5 / 6 + 3 / 6)) < 1e-9, 'people who saved again after Thursday count for the open idea: points if they picked it, an even share either way');
  ok(R.scoreOfPoints(R.applyRanking(C(9, 1, 1), R.rankShare(w, open))) > 1 && early.every(id => w.rankersOf.get(id) === 5), 'an open idea picked 1st after arriving rises above even; the earlier ideas still count all five people');
  const same = R.rankingOf(all, monPicks, new Map(all.map(id => [id, MON - 864e5])));
  ok(all.every(id => Math.abs(same.evenOf.get(id) - 30 / 6) < 1e-9 && same.rankersOf.get(id) === 5), 'with no late ideas the even share is exactly points given / ideas ranked, as before');
  ok(R.applyRanking(C(5, 1, 1), { points: 5, even: 1.8, rankers: 2 }).rankings === 2, 'a ranking adds points, even share and rankings to the private record');
  ok(R.applyRanking(C(5, 1, 1), { points: 5, even: 1.8, rankers: 2 }).ranking_passes === 1, 'a ranking adds one ranking_passes, distinct from Yes/No examinations');
}
{
  const cards = [];
  for (let i = 1; i <= 40; i++) cards.push(C(i, i % 7, 1, full, 1 + (i % 5), 'active', i, 10, 5));
  cards.push(C(99, 1, 0)); // never backed by a majority
  const ids = Array.from({ length: 20 }, (_, i) => 100 + i);
  let n = 0; const rand = () => ((n = (n * 9301 + 49297) % 233280) / 233280);
  const { plan, leaders } = R.planWeek(cards, ids, { rand });
  ok(leaders.length === 5, 'leaders shortlist still returned for older callers (about one for every 10 showings, at least 5)');
  ok([...plan.values()].every(s => s.length === 5 && new Set(s).size === 5), 'each bubble gets five different ideas (new rotation mix)');
  ok([...plan.values()].every(s => !s.includes(99)), 'an idea no majority backed is never handed on');
  ok(new Set([...plan.values()].map(s => s.join(','))).size > 1, 'rooms rotate, so many ideas get a look');
  const least = R.leastSeen(cards).slice(0, 3).map(c => c.examined);
  ok(least.every(e => e === 0), 'least-seen ideas come first in the fair queue');
  const avoid = new Map([[100, new Set(leaders.slice(0, 3))]]);
  const p2 = R.planWeek(cards, [100], { avoid, rand }).plan.get(100);
  ok(!p2.some(id => avoid.get(100).has(id)), 'a bubble never meets an idea its own people have already met');
  const unsure = C(50, 1, 1, full, 30, 'active', 3, 1.2, 1), sure = C(51, 30, 1, full, 1, 'active', 140, 120, 100);
  ok(R.scoreOfPoints(unsure) < R.scoreOfPoints(sure), 'the shadow points score still rises with more evidence');
  const uB = { ...unsure, ts_mu: 25, ts_sigma: 8 }, sB = { ...sure, ts_mu: 28, ts_sigma: 3 };
  ok(R.scoreOf(uB) < R.scoreOf(sB), 'Method B: a tight rating outranks a cautious wide one');
}
// ---------- Simulation 2 upgrades: boards, original-card safety, rotation ----------
{
  ok((R.rankMinPasses() === 5), 'CIRCLES_RANK_MIN defaults to 5 ranking passes for the established board');
  const low = C(1, 1, 1, full, 1, 'active', 12, 6, 5); low.ranking_passes = 1;
  const mid = C(2, 4, 1, full, 2, 'active', 20, 12, 10); mid.ranking_passes = 5; mid.ts_mu = 27; mid.ts_sigma = 4;
  const high = C(3, 8, 1, full, 3, 'active', 48, 24, 20); high.ranking_passes = 8; high.ts_mu = 30; high.ts_sigma = 3;
  const fresh = C(4, 1, 1, full, 8, 'active', 0, 0, 0); fresh.ranking_passes = 0;
  low.ts_mu = 22; low.ts_sigma = 7;
  const boards = R.boardsOf([low, mid, high, fresh]);
  ok(boards.established.map(c => c.id).join() === '3,2' && boards.testing.map(c => c.id).join() === '1,4', 'established board is CIRCLES_RANK_MIN passes; newly entered stay on their own shelf');
  ok(R.rankCards([low, mid, high, fresh], { minPasses: 2 }).every(c => R.passesOf(c) >= 2), 'rankCards({ minPasses: 2 }) keeps only established ideas');
  ok(boards.established[0].rank === 1 && boards.testing[0].rank === 1, 'each shelf numbers from #1, so Day 1 has a #1 without an empty established box');
}

{
  const card = C(11, 2, 1, full, 1, 'active', 0, 0, 0);
  const pool = [card];
  const copy = R.rankCards(pool)[0];
  R.applyRanking(copy, { points: 3, even: 1.2, rankers: 5 });
  ok(card.points === 0 && (card.ranking_passes || 0) === 0, 'rankCards returns a shallow copy: applying a ranking to it leaves the original untouched');
  const next = R.applyRankingIn(pool, 11, { points: 3, even: 1.2, rankers: 5 });
  ok(card.points === 3 && card.ranking_passes === 1 && next === card, 'applyRankingIn writes points and ranking_passes onto the original card');
}

{
  // 1 never-ranked, 3 one-pass, 8 mid-pack, 5 established Top-5 (high score, many passes)
  const cards = [];
  cards.push(Object.assign(C(1, 1, 1, full, 1, 'active', 0, 0, 0), { ranking_passes: 0 })); // never-ranked, oldest
  cards.push(Object.assign(C(2, 1, 1, full, 2, 'active', 0, 0, 0), { ranking_passes: 0 })); // never-ranked, newer
  for (let i = 3; i <= 5; i++) cards.push(Object.assign(C(i, 1, 1, full, 3, 'active', 6, 3.6, 5), { ranking_passes: 1 }));
  for (let i = 6; i <= 13; i++) cards.push(Object.assign(C(i, 4, 1, full, 4, 'active', 10 + i, 12, 15), { ranking_passes: 3 }));
  for (let i = 14; i <= 18; i++) cards.push(Object.assign(C(i, 10, 1, full, 1, 'active', 80 + i, 30, 40), { ranking_passes: 6 })); // Top 5 by score
  const first = R.selectCarried(cards, 5, () => 0.5, { prevIds: [], appearCounts: {}, roomsSoFar: 12 });
  const roles = first.map(c => c.id);
  ok(first.filter(c => (c.ranking_passes || 0) < 5).length >= 4, 'Method B seats unsettled ideas first (a new idea is guaranteed five rooms)');
  ok(first.some(c => (c.ranking_passes || 0) === 0), 'a never-ranked idea is seated before its score settles');
  ok(first.length === 5 && new Set(roles).size === 5, 'five distinct places are filled');

  const cap = R.appearanceCap(20); // ceil(0.40 * 23) = 10
  ok(cap === 10, 'appearance cap is ~40% of rooms so far (plus a short lookahead)');
  const hog = { 14: 10, 15: 10, 16: 10, 17: 10, 18: 10, 6: 10, 7: 10, 8: 10, 9: 10, 10: 10, 11: 10, 12: 10, 13: 10, 3: 10, 4: 10, 5: 10, 1: 10 };
  const capped = R.selectCarried(cards, 5, Math.random, { prevIds: [], appearCounts: hog, roomsSoFar: 20 });
  ok(capped.some(c => (hog[c.id] || 0) < cap), 'strict cap: an under-cap idea is chosen when one exists (idea 2 has no appearances)');
  ok(capped.map(c => c.id).includes(2), 'the uncapped never-ranked idea is preferred over ideas already at the cap');

  // Small pool: 4 eligible ideas, 5 wanted, previous room used 3 of them, all at/over a tight cap.
  const tiny = cards.filter(c => c.id <= 4);
  const tight = R.selectCarried(tiny, 5, Math.random, { prevIds: [1, 2, 3], appearCounts: { 1: 8, 2: 8, 3: 8, 4: 8 }, roomsSoFar: 20, cap: 3 });
  ok(tight.length === 4 && new Set(tight.map(c => c.id)).size === 4, 'small-pool fallback: cooldown and cap relax so the room still fills from the eligible ideas');
}

ok(!R.resultsOpen(new Date('2027-08-19T15:00:00Z')) && R.resultsOpen(new Date('2027-08-20T00:00:00Z')), 'results open only after week 33 fades');

// ---------- database: one week, then the next ----------
const people = [];
async function person(i, kind) {
  const r = await q(`INSERT INTO cx_people(email,name,country,kind,org,repeat,avail_standing,in_pool,waiting_since,status,confirmed_at,policy_version,is_test,manage_hash)
    VALUES($1,$2,'AU',$3,$4,TRUE,TRUE,TRUE,$5,'active',$5,$6,FALSE,$7) RETURNING *`,
    [`rise-${i}@example.invalid`, `P${i}`, kind, kind === 'individual' ? null : 'Org' + i, '2026-12-01T00:00:00Z', POLICY, G.hashToken(G.newToken())]);
  // Weekly confirmation (4 Dec 2026): these test people stand in for "available every week", so they are confirmed for every week.
  await q(`INSERT INTO cx_confirm(week_no, person_id, role) SELECT w, $1, 'judge' FROM generate_series(1, 33) w ON CONFLICT DO NOTHING`, [r[0].id]);
  people.push(r[0]); return r[0];
}
const seatOf = { individual: 'you', nation: 'nation', student: 'student', faith: 'faith', company: 'company' };
const kinds = ['individual', 'nation', 'student', 'faith', 'company'];
const now1 = new Date('2027-01-01T02:00:00Z');
const circles = [];
for (let c = 0; c < 6; c++) {
  const cid = (await q(`INSERT INTO cx_circles(week_no,code,kinds,mix,opens_at,fades_at,status) VALUES(1,$1,5,'seats',$2,$3,'open') RETURNING id`, ['RISE' + c, now1.toISOString(), '2027-01-07T15:59:59Z']))[0].id;
  const mem = [];
  for (const [k, kind] of kinds.entries()) {
    const p = await person(c * 10 + k, kind);
    const m = (await q(`INSERT INTO cx_members(circle_id,person_id,token_hash,seat,posts) VALUES($1,$2,$3,$4,1) RETURNING id`, [cid, p.id, G.hashToken(`rise-tok-${c}-${k}`), seatOf[kind]]))[0];
    mem.push(m.id);
  }
  circles.push({ id: cid, mem });
}
// Circle 0 uses the real member API: offer, back, object with a reason, improve.
let r = await route('c/rise-tok-0-0'); const ck = i => route('c/rise-tok-0-' + i).then(x => String(x.headers['set-cookie']).split(';')[0]);
const cookies = []; for (let i = 0; i < 5; i++) cookies.push(await ck(i));
r = await route('api/post', { method: 'POST', cookie: cookies[0], body: { body: 'Breakfast at every school', is_idea: true } });
const idea0 = r.json.id; ok(r.json.ok, 'member offers an idea');
r = await route('api/vote', { method: 'POST', cookie: cookies[0], body: { post_id: idea0 } });
ok(r.status === 400 && /own idea/.test(r.json.error), 'the author cannot vote on their own idea (no self-vote, 4 Dec 2026)');
for (const i of [1, 2]) await route('api/vote', { method: 'POST', cookie: cookies[i], body: { post_id: idea0 } });
r = await route('api/object', { method: 'POST', cookie: cookies[3], body: { post_id: idea0, reason: '' } });
ok(r.status === 400, 'rejecting needs a reason');
r = await route('api/object', { method: 'POST', cookie: cookies[3], body: { post_id: idea0, reason: 'Who pays in poor districts?' } });
ok(r.json.ok, 'member rejects with a reason');
r = await route('api/improve', { method: 'POST', cookie: cookies[4], body: { post_id: idea0, body: 'Breakfast at every school, funded by a global pool' } });
const improved = r.json.id; ok(r.json.ok && improved, 'member improves an idea, creating a new version');
for (const i of [1, 3]) await route('api/vote', { method: 'POST', cookie: cookies[i], body: { post_id: improved } });
await route('api/object', { method: 'POST', cookie: cookies[2], body: { post_id: improved, reason: 'Needs a funding source first.' } });
r = await route('api/room', { cookie: cookies[3] });
ok(r.json.posts.find(p => p.id === idea0).my === 'no' && r.json.posts.find(p => p.id === improved).improves === idea0, 'room shows my objection and the improvement link');
// Circles 1..5: one idea each (no self-vote since 4 Dec 2026: the author never votes, the other four do).
// Circles 1-3 back theirs 3 of the other 4 (with every seat across them), circle 4 gives 2 Yes 2 No (carried once), circle 5 gives 1 of 4.
const yesBy = { 1: [0, 1, 2], 2: [2, 3, 4], 3: [0, 3, 4], 4: [1, 2], 5: [0] };
const authorOf = { 1: 4, 2: 0, 3: 1, 4: 0, 5: 4 };
const idOf = {};
for (let c = 1; c < 6; c++) {
  const p = (await q(`INSERT INTO cx_posts(circle_id,member_id,body,is_idea,status) VALUES($1,$2,$3,TRUE,'visible') RETURNING id`, [circles[c].id, circles[c].mem[authorOf[c]], 'Idea from circle ' + c]))[0].id;
  idOf[c] = p;
  for (const k of yesBy[c]) await q(`INSERT INTO cx_votes(circle_id,member_id,post_id) VALUES($1,$2,$3)`, [circles[c].id, circles[c].mem[k], p]);
  for (let k = 0; k < 5; k++) if (k !== authorOf[c] && !yesBy[c].includes(k)) await q(`INSERT INTO cx_objections(post_id,circle_id,member_id,week_no,reason) VALUES($1,$2,$3,1,'')`, [p, circles[c].id, circles[c].mem[k]]);
}
const fin = await E.finalize(q, { now: new Date('2027-01-08T00:00:00Z'), base: 'https://preview.test', mail: false });
ok(fin.faded === 6 && fin.forwarded === 5 && fin.carried === 1, `week 1 settles: 3-of-5 forwarded (${fin.forwarded}), 2-of-5 carried once (${fin.carried})`);
const cards = await R.allCards(q);
ok(cards.length === 7 && cards.every(c => c.examined === 1), 'every idea gets a private record, examined once');
const impCard = cards.find(c => c.origin_post_id === improved), origCard = cards.find(c => c.origin_post_id === idea0);
ok(impCard.parent_id === origCard.id, 'the improved version is linked to the original');
ok((await q(`SELECT 1 FROM cx_objections WHERE card_id=$1`, [origCard.id])).length === 1, 'the objection travels with the original idea');
ok(origCard.backed === 1 && !origCard.seat_back.you && origCard.seat_back.nation === 1 && origCard.seat_back.student === 1, 'seat backing records who said yes (the author, in the seat kept for anyone, did not vote)');
const again = await E.finalize(q, { now: new Date('2027-01-08T00:00:01Z'), base: 'https://preview.test', mail: false });
ok(again.faded === 0 && (await R.allCards(q)).every(c => c.examined === 1), 'a hearing is never counted twice');
// Week 2 draw: new people only; carried idea placed once, leaders/fair hearing handed in.
for (let c = 0; c < 3; c++) for (const [k, kind] of kinds.entries()) await person(500 + c * 10 + k, kind);
await q(`UPDATE cx_people SET avail_standing=FALSE, avail_for_week=NULL WHERE email LIKE 'rise-%' AND email NOT LIKE 'rise-5__@%'`);
await q(`DELETE FROM cx_confirm k USING cx_people p WHERE p.id=k.person_id AND p.email LIKE 'rise-%' AND p.email NOT LIKE 'rise-5__@%'`);
const d = await E.drawWeek(q, 2, { now: new Date('2027-01-08T01:30:00Z'), base: 'https://preview.test', mail: false });
ok(d.circles === 3 && d.rising > 0, `week 2: ${d.circles} new circles, ${d.rising} rising ideas handed in, ${d.carries} carried`);
const w2 = await q(`SELECT c.id, count(p.*) FILTER (WHERE p.placed='rising')::int rising, count(p.*) FILTER (WHERE p.placed='carry')::int carry, count(DISTINCT p.card_id)::int distinct_cards, count(p.card_id)::int with_card
  FROM cx_circles c LEFT JOIN cx_posts p ON p.circle_id=c.id WHERE c.week_no=2 GROUP BY c.id`);
ok(w2.every(c => c.rising + c.carry <= 6 && c.rising <= 5 && c.distinct_cards === c.with_card), 'each new circle gets a small set, never the same idea twice');
ok(w2.reduce((a, c) => a + c.carry, 0) === 1, 'the 2-of-5 idea is carried into exactly one new circle');
const placedPost = (await q(`SELECT p.id, p.circle_id FROM cx_posts p JOIN cx_circles c ON c.id=p.circle_id WHERE c.week_no=2 AND p.placed='rising' LIMIT 1`))[0];
const host = (await q(`SELECT id FROM cx_members WHERE circle_id=$1 ORDER BY id LIMIT 1`, [placedPost.circle_id]))[0];
await q(`UPDATE cx_members SET token_hash=$2 WHERE id=$1`, [host.id, G.hashToken('rise-host')]);
const hc = String((await route('c/rise-host')).headers['set-cookie']).split(';')[0];
r = await route('api/room', { cookie: hc });
const pp = r.json.posts.find(p => p.id === placedPost.id);
ok(pp.rising === true && !('examined' in pp) && !('backed' in pp) && !('share' in pp), 'in the room, a handed-in idea is labelled as from earlier circles, with no scores shown');

// ---------- ranking ideas from earlier bubbles (week 2) ----------
{
  ok(pp.ranked === true && pp.myRank === null && !('points' in pp) && !('score' in pp), 'an idea from earlier bubbles is marked for ranking, with no points or scores shown');
  const cid = placedPost.circle_id;
  const toRank = (await q(`SELECT id FROM cx_posts WHERE circle_id=$1 AND placed IN ('rising','open') AND is_idea ORDER BY id`, [cid])).map(x => x.id);
  let x = await route('api/choose', { method: 'POST', cookie: hc, body: { post_id: toRank[0], choice: 'yes' } });
  ok(x.status === 400, 'Yes / No is not offered on ideas handed in to be ranked');
  x = await route('api/rank', { method: 'POST', cookie: hc, body: { post_id: toRank[0], rank: 1 } });
  ok(x.json.ok && x.json.ranks.length === 1 && x.json.ranks[0].rank === 1, 'a person picks a 1st');
  if (toRank.length > 1) {
    x = await route('api/rank', { method: 'POST', cookie: hc, body: { post_id: toRank[1], rank: 1 } });
    ok(x.json.ranks.length === 1 && x.json.ranks[0].post_id === toRank[1], 'each place is used once: picking 1st again moves it to the new idea');
    x = await route('api/rank', { method: 'POST', cookie: hc, body: { post_id: toRank[0], rank: 2 } });
    ok(x.json.ranks.map(r => r.rank).join() === '1,2', 'then a 2nd');
  }
  x = await route('api/rank', { method: 'POST', cookie: hc, body: { post_id: toRank[0], rank: 7 } });
  { // light limit on picking: the 121st change in an hour is refused politely (shared by vote, choose and rank)
    await q(`INSERT INTO hits(k) SELECT 'cxpick:' || $1 FROM generate_series(1, 200)`, [host.id]);
    const lim = await route('api/rank', { method: 'POST', cookie: hc, body: { post_id: toRank[0], rank: 2 } });
    const lim2 = await route('api/choose', { method: 'POST', cookie: hc, body: { post_id: toRank[0], choice: 'yes' } });
    ok(lim.status === 429 && lim2.status === 429 && lim.json.error === 'Please wait a little.', 'picking has a light rate limit (120 changes an hour), shared by Yes / No and 1st / 2nd / 3rd');
    await q(`DELETE FROM hits WHERE k = 'cxpick:' || $1`, [host.id]);
  }
  ok(x.status === 400, 'only 1st, 2nd or 3rd');
  x = await route('api/rank', { method: 'POST', cookie: hc, body: { post_id: toRank[0], rank: Math.min(3, toRank.length) + 1 } });
  ok(x.status === 400, 'never more places than there are ideas to rank');
  const own = (await q(`SELECT id FROM cx_posts WHERE circle_id=$1 AND placed IS NULL LIMIT 1`, [cid]))[0];
  if (own) { x = await route('api/rank', { method: 'POST', cookie: hc, body: { post_id: own.id, rank: 3 } }); ok(x.status === 400, 'a bubble\'s own new idea is voted Yes / No, not ranked'); }
  r = await route('api/room', { cookie: hc });
  ok(r.json.posts.filter(p => p.ranked && p.myRank).length === Math.min(2, toRank.length), 'the room shows only my own places');
  const other = (await q(`SELECT id FROM cx_members WHERE circle_id=$1 ORDER BY id OFFSET 1 LIMIT 1`, [cid]))[0];
  await q(`UPDATE cx_members SET token_hash=$2, posts=1 WHERE id=$1`, [other.id, G.hashToken('rise-other')]);
  await q(`UPDATE cx_members SET posts=1 WHERE id=$1`, [host.id]);
  const oc = String((await route('c/rise-other')).headers['set-cookie']).split(';')[0];
  r = await route('api/room', { cookie: oc });
  ok(r.json.posts.filter(p => p.myRank).length === 0, 'nobody sees anyone else\'s places');
  await route('api/rank', { method: 'POST', cookie: oc, body: { post_id: toRank[0], rank: 1 } });
  const card0 = (await q(`SELECT card_id FROM cx_posts WHERE id=$1`, [toRank[0]]))[0].card_id;
  const before = (await R.allCards(q)).find(c => c.id === card0);
  // An open idea lifted in after everyone had saved their picks (as on Thursday): it is ranked, not voted, and
  // nobody counts for it, so it is not marked down for arriving late.
  const lateCard = (await q(`INSERT INTO cx_cards(first_week, body, backed) VALUES(1, 'A late open idea for the ranking test.', 1) RETURNING id`))[0].id;
  const latePost = (await q(`INSERT INTO cx_posts(circle_id,member_id,body,is_idea,status,card_id,placed,created_at) VALUES($1,$2,'A late open idea for the ranking test.',TRUE,'visible',$3,'open',now()+interval '1 hour') RETURNING id`, [cid, host.id, lateCard]))[0].id;
  await q(`UPDATE cx_circles SET fades_at='2027-01-14T15:59:59Z' WHERE week_no=2`);
  const f2 = await E.finalize(q, { now: new Date('2027-01-15T00:00:00Z'), base: 'https://preview.test', mail: false });
  ok(f2.faded === 3, 'week 2 fades');
  const after = (await R.allCards(q)).find(c => c.id === card0);
  const h = (await q(`SELECT points, even, rankers, outcome FROM cx_hearings WHERE card_id=$1 AND circle_id=$2`, [card0, cid]))[0];
  const expect = toRank.length > 1 ? 2 + 3 : 3 + 3;
  ok(h.outcome === 'ranked' && h.rankers === 2 && h.points === expect, `the ranking is recorded privately: ${h.points} points from 2 people`);
  const hostGave = toRank.length > 1 ? 5 : 3, expectEven = hostGave / toRank.length + 3 / toRank.length;
  ok(Math.abs(h.even - expectEven) < 1e-6, `the late open idea does not change the even share of ideas people ranked before it came (${h.even.toFixed(3)})`);
  const hl = (await q(`SELECT points, even, rankers, outcome FROM cx_hearings WHERE card_id=$1 AND circle_id=$2`, [lateCard, cid]))[0];
  ok(hl && hl.outcome === 'ranked' && hl.points === 0 && hl.even === 0 && hl.rankers === 0, 'the late open idea is heard as ranked, with no points and no even share from people who ranked before it arrived');
  ok(Math.abs(R.scoreOf((await R.allCards(q)).find(c => c.id === lateCard)) - R.scoreOf({})) < 1e-9, 'a late idea nobody could rank is not marked down: its Method B score stays at the unrated start');
  ok(after.points === before.points + expect && after.rankings === before.rankings + 2 && after.examined === before.examined + 1, 'the idea\'s private record adds the points, the even share and one more bubble');
  const st = (await q(`SELECT status, support_count FROM cx_ideas WHERE post_id=$1`, [toRank[0]]))[0];
  ok(st.status === 'kept' && st.support_count === 0, 'a ranked idea is never "moved forward" by ranking; shared-idea status stays tied to majority entry');
}

// ---------- privacy: no scorecard on public pages or public APIs ----------
// "objection" as a data key only: the published page copy says "serious objections" (pre-existing false positive, fixed 22 Nov 2026).
// "share" as a numeric data key only: the client phrase "Share":"Share" (a button label, practice round) is not a score.
const bad = /examined|"backed"|seat_back|"share"\s*:\s*[\d.]|cx_cards|"objections?"\s*:|Who pays in poor districts|"rank"/i;
for (const p of ['', 'join', 'hopes', 'privacy', 'api/public', 'reflections']) {
  const x = await route(p);
  ok(!bad.test(x.text), `public ${p || 'landing'} shows no scorecard data (status ${x.status})`);
}
r = await route('api/admin', { qs: 'view=rise' }); ok(r.status === 401, 'private scorecard view needs the custodian login');
const { default: adminH } = await import('../api/admin.js');
const lg = await call(adminH, { method: 'POST', url: '/api/admin', body: { op: 'login', password: process.env.ADMIN_PASSWORD } });
const ac = String(lg.headers['set-cookie']).split(';')[0];
r = await route('api/admin', { cookie: ac, qs: 'view=rise' });
ok(r.status === 200 && r.json.private === true && r.json.total >= 7 && Array.isArray(r.json.ranked), 'custodian view lists ideas with history and objections, marked private');

// ===================== room, letters and wording for ranking (23 Nov 2026) =====================
{
  const fs = await import('node:fs');
  const room = fs.readFileSync(new URL('../public/circles-assets/room.js', import.meta.url), 'utf8');
  const css = fs.readFileSync(new URL('../public/circles-assets/circles.css', import.meta.url), 'utf8');
  const eng = fs.readFileSync(new URL('../lib/circles/engine.js', import.meta.url), 'utf8');
  const llms = fs.readFileSync(new URL('../public/llms.txt', import.meta.url), 'utf8');
  const { t, phrases } = await import('../lib/circles/i18n.js');
  const Q = 'Which of these ideas would you most like to see happen?';
  ok(room.includes("T('Ideas from earlier bubbles')") && room.includes("T('New ideas')") && room.includes(`T('${Q}')`), 'room: two sections, with Kevin\'s exact question');
  ok(room.includes("api('rank',{post_id:id,rank:rk})") && room.includes('aria-pressed') && room.includes('role="group"'), 'room: 1st/2nd/3rd buttons are a labelled group, pressed state, and call the rank API');
  ok(/!p\.ranked\}\)/.test(room) && /&&p\.ranked\}\)/.test(room), 'room: ranked ideas never get Yes / No; own and carried ideas keep it');
  ok(!/\.rk[^{]*\{[^}]*(margin-left|margin-right|padding-left|padding-right|left:|right:)/.test(css) && /\.rkb\{[^}]*min-height:52px/.test(css), 'css: ranking buttons use no left/right rules (right-to-left safe) and are large enough to tap');
  ok(eng.includes("rankHere.has(m.circle_id) ? [T(m, 'Ideas from earlier bubbles are waiting for your 1st, 2nd and 3rd: which would you most like to see happen?')]") && eng.includes("took && rankHere.has(c.id) ? [T(m, 'Your 1st, 2nd and 3rd picks are counted privately, with no names.')]"), 'letters mention ranking only to bubbles that have ideas to rank');
  ok(llms.includes(Q) && !/most good/i.test(llms + room), 'llms.txt has the exact question; "the most good" is used nowhere');
  const keys = [Q, 'New ideas', 'Ideas from earlier bubbles', 'Pick your 1st, 2nd and 3rd.', 'Pick your 1st and 2nd.', 'Pick your 1st.', '1st', '2nd', '3rd', 'Your pick for this idea',
    '1st gets 3 points, 2nd gets 2 and 3rd gets 1. You can change your picks until the bubble closes. Picks are private: no counts and no names.'];
  for (const l of ['fr', 'es', 'ar', 'zh', 'ru', 'pt', 'hi', 'id', 'ja', 'de', 'sw']) { const ph = phrases(l);
    ok(keys.every(k => ph[k] && ph[k] !== k && t(k, l) === ph[k]), `room ranking wording is translated and shipped to the page (${l})`); }
}
console.log(`\nALL ${pass} RISE CHECKS PASSED`);
process.exit(0);
