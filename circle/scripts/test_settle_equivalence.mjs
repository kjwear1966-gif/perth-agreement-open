// The batched settle (settleMany) must give exactly the same cards, hearings and idea outcomes as the
// one-bubble-at-a-time path. Four simulated weeks, same seed, both ways. Run: node scripts/test_settle_equivalence.mjs
import assert from 'node:assert/strict';
process.env.SESSION_SECRET ||= 'local-sim-secret-0123456789abcdef'; process.env.CIRCLES_TEST_MODE = '1';
for (const k of ['DATABASE_URL', 'POSTGRES_URL', 'RESEND_API_KEY', 'VERCEL_ENV']) delete process.env[k];
const { PGlite } = await import('@electric-sql/pglite');
const { circlesSchema, POLICY } = await import('../lib/circles/schema.js');
const E = await import('../lib/circles/engine.js');
const S = await import('../lib/circles/simulate.js');
const T = await import('../lib/circles/time.js');
const { seeded } = await import('../lib/circles/relay.js');
async function run(legacy) {
  process.env.CIRCLES_SETTLE_LEGACY = legacy ? '1' : '0';
  const pg = new PGlite('memory://'); const q = async (t, p = []) => (await pg.query(t, p)).rows;
  await q(`CREATE TABLE IF NOT EXISTS hits(k TEXT NOT NULL, ts TIMESTAMPTZ NOT NULL DEFAULT now())`);
  await circlesSchema(q);
  const K = ['student', 'university', 'company', 'faith', 'nation'], kinds = [], orgs = [];
  for (let i = 0; i < 200; i++) { kinds.push(K[i % 5]); orgs.push('O' + i); }
  for (let i = 0; i < 500; i++) { kinds.push('individual'); orgs.push(null); }
  await q(`INSERT INTO cx_people(email,name,country,kind,org,email_domain,avail_standing,in_pool,waiting_since,status,confirmed_at,policy_version,is_test)
    SELECT 'x'||o||'@example.invalid','N'||o,'AU',k,g,'example.invalid',TRUE,TRUE,'2026-12-01','active','2026-12-01',$3,FALSE FROM unnest($1::text[],$2::text[]) WITH ORDINALITY v(k,g,o)`, [kinds, orgs, POLICY]);
  await q(`INSERT INTO cx_confirm(week_no, person_id, role) SELECT g, p.id, 'judge' FROM generate_series(1, 33) g, cx_people p`); // weekly confirmation (4 Dec 2026): everyone confirms every week
  const fin = [];
  for (let w = 1; w <= 5; w++) {
    const now = new Date(+T.weekOpens(w) + 300e3);
    const r = await E.tick(q, { now, base: 'https://x', mail: false, rand: seeded(w) });
    fin.push(r.finalize);
    if (w < 5) { await S.simulate(q, { stage: 'converse', now: new Date(+now + 86400e3) }); await S.simulate(q, { stage: 'reflect', now: new Date(+now + 2 * 86400e3) }); }
  }
  return {
    fin: JSON.stringify(fin.map(f => [f.faded, f.forwarded, f.carried, f.kept, f.quiet, f.reflections])),
    cards: JSON.stringify(await q(`SELECT origin_post_id, parent_id IS NOT NULL par, first_week, examined, backed, seat_back::text sb, round(points::numeric, 4) pts, round(even::numeric, 4) ev, rankings FROM cx_cards ORDER BY origin_post_id`)),
    hearings: JSON.stringify(await q(`SELECT c.origin_post_id, h.circle_id, h.week_no, h.yes, h.yes_seats, h.outcome, round(h.points::numeric, 4) pts, round(h.even::numeric, 4) ev, h.rankers FROM cx_hearings h JOIN cx_cards c ON c.id=h.card_id ORDER BY 1,2`)),
    ranked: (await q(`SELECT count(*)::int n FROM cx_hearings WHERE outcome='ranked'`))[0].n,
    ideas: JSON.stringify(await q(`SELECT post_id, from_circle_id, status, support_count, carry_count, card_id IS NOT NULL hc, to_week FROM cx_ideas ORDER BY post_id`)),
    n: (await q(`SELECT (SELECT count(*)::int FROM cx_cards) c, (SELECT count(*)::int FROM cx_hearings) h, (SELECT count(*)::int FROM cx_ideas) i`))[0]
  };
}
const a = await run(true), b = await run(false);
console.log('legacy', JSON.stringify(a.n), 'batched', JSON.stringify(b.n));
assert.ok(a.n.c > 100 && a.n.h > 100 && a.n.i > 100, 'the simulation produced real ideas and hearings');
assert.equal(b.fin, a.fin, 'finalize totals match'); console.log('PASS finalize totals match');
assert.equal(b.cards, a.cards, 'cards match'); console.log('PASS cards, parents and scores match');
assert.equal(b.hearings, a.hearings, 'hearings match'); console.log('PASS every hearing matches');
{ const A = JSON.parse(a.ideas), B = JSON.parse(b.ideas); const i = A.findIndex((x, k) => JSON.stringify(x) !== JSON.stringify(B[k])); if (i >= 0) console.log("first diff", i, JSON.stringify(A[i]), JSON.stringify(B[i]), A.length, B.length); }
assert.equal(b.ideas, a.ideas, 'idea outcomes match'); console.log('PASS idea outcomes (forwarded / carried / kept) match');
console.log('ranked hearings in the simulation:', a.ranked, b.ranked);

// ---------- ranked ideas: one bubble at a time vs batched, against hand-worked numbers (23 Nov 2026) ----------
// B1: 1 idea; B2: 2 ideas; B3: 5 ideas and a member who left (their picks do not count); B4: nobody ranked;
// B5: one idea lifted in after the picks were saved (no points, no even share from those picks).
// Card A is handed to both B1 and B3, so its record adds up over two bubbles.
const R = await import('../lib/circles/rise.js');
async function ranked(batched) {
  const pg = new PGlite('memory://'); const q = async (t, p = []) => (await pg.query(t, p)).rows;
  await q(`CREATE TABLE IF NOT EXISTS hits(k TEXT NOT NULL, ts TIMESTAMPTZ NOT NULL DEFAULT now())`);
  await circlesSchema(q);
  const saved = '2027-01-04T02:00:00Z', before = '2027-01-01T02:00:00Z', late = '2027-01-07T01:00:00Z';
  const card = async name => (await q(`INSERT INTO cx_cards(first_week, body, backed) VALUES(1, $1, 1) RETURNING id`, [name]))[0].id;
  const C = {}; for (const n of ['A', 'Y1', 'Y2', 'Z2', 'Z3', 'Z4', 'Z5', 'W1', 'W2', 'V1', 'V2']) C[n] = await card(n);
  const spec = {
    B1: { ideas: ['A'], picks: [[1, 'A', 1], [2, 'A', 1]] },
    B2: { ideas: ['Y1', 'Y2'], picks: [[1, 'Y1', 1], [1, 'Y2', 2], [2, 'Y2', 1]] },
    B3: { ideas: ['A', 'Z2', 'Z3', 'Z4', 'Z5'], picks: [[1, 'A', 1], [1, 'Z2', 2], [1, 'Z3', 3], [2, 'A', 1], [2, 'Z4', 2], [2, 'Z5', 3], [3, 'Z5', 1], [3, 'Z4', 2], [3, 'Z3', 3]], left: 3 },
    B4: { ideas: ['W1', 'W2'], picks: [] },
    B5: { ideas: ['V1', 'V2'], picks: [[1, 'V1', 1]], late: 'V2' }
  };
  const circles = [], seatsOf = new Map();
  let e = 0;
  for (const [code, b] of Object.entries(spec)) {
    const c = (await q(`INSERT INTO cx_circles(week_no, code, opens_at, fades_at, status) VALUES(1, $1, $2, '2027-01-07T15:59:59Z', 'faded') RETURNING id, week_no`, [code, before]))[0];
    circles.push(c); seatsOf.set(c.id, 3);
    const mids = [];
    for (let m = 1; m <= 3; m++) { const pid = (await q(`INSERT INTO cx_people(email,name,country,status,policy_version,is_test) VALUES($1,'T','AU','active',$2,TRUE) RETURNING id`, [`r${++e}@example.invalid`, POLICY]))[0].id;
      mids.push((await q(`INSERT INTO cx_members(circle_id, person_id, token_hash, status) VALUES($1,$2,$3,$4) RETURNING id`, [c.id, pid, 'h' + e, b.left === m ? 'left' : 'member']))[0].id); }
    const post = {};
    for (const n of b.ideas) post[n] = (await q(`INSERT INTO cx_posts(circle_id, member_id, body, is_idea, status, card_id, placed, created_at) VALUES($1,$2,$3,TRUE,'visible',$4,'rising',$5) RETURNING id`, [c.id, mids[0], n, C[n], b.late === n ? late : before]))[0].id;
    for (const [m, n, rank] of b.picks) await q(`INSERT INTO cx_ranks(circle_id, member_id, post_id, rank, created_at) VALUES($1,$2,$3,$4,$5)`, [c.id, mids[m - 1], post[n], rank, saved]);
  }
  if (batched) await R.recordHearingsMany(q, circles, { seatsOf });
  else for (const c of circles) await R.recordHearings(q, c, { seats: 3 });
  const H = {}; for (const r of await q(`SELECT c.body n, k.code, h.points, h.even, h.rankers, h.outcome FROM cx_hearings h JOIN cx_cards c ON c.id=h.card_id JOIN cx_circles k ON k.id=h.circle_id ORDER BY k.code, c.body`)) H[r.code + ':' + r.n] = [+(+r.points).toFixed(4), +(+r.even).toFixed(4), r.rankers, r.outcome];
  const cards = await R.allCards(q);
  return { H, cards: Object.fromEntries(cards.map(c => [c.body, [+c.points.toFixed(4), +c.even.toFixed(4), c.rankings, c.examined]])), order: R.rankCards(cards).map(c => c.body).join(' > ') };
}
const one = await ranked(false), many = await ranked(true);
assert.deepEqual(many.H, one.H, 'ranked hearings match'); console.log('PASS ranked hearings (points, even share, rankers) match, one at a time and batched');
assert.deepEqual(many.cards, one.cards, 'ranked cards match'); console.log('PASS ranked cards (points, even share, rankings, bubbles) match');
assert.equal(many.order, one.order, 'rank order matches'); console.log('PASS the ranked order matches: ' + one.order);
const want = {
  'B1:A': [6, 6, 2, 'ranked'], 'B2:Y1': [3, 4, 2, 'ranked'], 'B2:Y2': [5, 4, 2, 'ranked'],
  'B3:A': [6, 2.4, 2, 'ranked'], 'B3:Z2': [2, 2.4, 2, 'ranked'], 'B3:Z3': [1, 2.4, 2, 'ranked'], 'B3:Z4': [2, 2.4, 2, 'ranked'], 'B3:Z5': [1, 2.4, 2, 'ranked'],
  'B4:W1': [0, 0, 0, 'ranked'], 'B4:W2': [0, 0, 0, 'ranked'], 'B5:V1': [3, 3, 1, 'ranked'], 'B5:V2': [0, 0, 0, 'ranked'] };
assert.deepEqual(one.H, want, 'hand-worked numbers'); console.log('PASS the numbers match the hand-worked ones (1, 2 and 5 ideas; nobody ranked; a member who left; a late idea)');
assert.deepEqual(one.cards.A, [12, 8.4, 4, 2]); console.log('PASS an idea seen by two bubbles adds up: 12 points, even share 8.4, 4 people, 2 bubbles');
assert.ok(R.scoreOfPoints({ points: 0, even: 0 }) === 1 && one.cards.W1[3] === 1 && one.cards.V2[0] === 0 && one.cards.V2[1] === 0, 'nobody ranked / late'); console.log('PASS a bubble where nobody ranked counts as a look with no points; the late idea keeps an even score');

console.log('\nALL 11 SETTLE EQUIVALENCE CHECKS PASSED');
