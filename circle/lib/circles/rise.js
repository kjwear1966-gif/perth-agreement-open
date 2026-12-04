// How the best ideas rise. Hearing (Yes / No, majority, carry) is unchanged. Ranking (1st / 2nd / 3rd) uses
// Method B, the same method as practice (4–5 Dec 2026): TrueSkill public score μ−3σ plus a modest aggregate
// breadth bonus; Thompson sampling for which ideas a bubble sees; every new idea is guaranteed five ranking
// rooms before its score settles; near-duplicates can be merged with credit, in a public log after results open.
// 1st / 2nd / 3rd still move the idea. Optional lenses never enter the score. Nothing is deleted.
// Tested over 33 weeks at 20, 200 and 2,000 bubbles a week: scripts/sim_ranking_33.mjs.
// PRIVACY: nothing here is ever shown on public pages or public APIs before the end of week 33. Only the
// private admin view uses it, and never any one bubble's points.
import { TOTAL_WEEKS, weekFades } from './time.js';
import { mergeStep } from './weekly.js';
import { gateOutcome } from './draw.js';
import { publicScore, thompsonSelect, mulberry32, rateByPoints, NEW_IDEA_MIN_ROOMS, isNearDuplicate, normalizeIdeaText, MU, SIGMA } from './practice-method-b.js';

export const SEATS = ['you', 'nation', 'student', 'faith', 'company'];
export const FORWARD = 3; // a majority of a five-seat bubble (kept for older callers; the rule is majorityOf(seats))
export const CARRY = 2;   // two Yes, short of a majority, carries an idea once to a fresh bubble
export const RANK_POINTS = [3, 2, 1];
export const PRIOR = 10;       // every idea starts as if 10 people (two full rooms of 5) had ranked it at an even share
export const EVEN_FIVE = 1.2;  // an even share of one person's 6 points among 5 ideas
export const UNSURE = 0.35;    // bonus for ideas with few rankings yet, when choosing leaders (not in the score)
export const RANKED_PLACES = ['rising', 'open'];
export const isRanked = p => RANKED_PLACES.includes(p && p.placed);
export const cfg = () => ({
  leaders: Math.max(0, parseInt(process.env.CIRCLES_LEADERS || '2', 10)),
  least: Math.max(0, parseInt(process.env.CIRCLES_LEAST || '2', 10)),
  random: Math.max(0, parseInt(process.env.CIRCLES_RANDOM || '1', 10)),
  perLeader: Math.max(1, parseInt(process.env.CIRCLES_PER_LEADER || '10', 10)),
  // minExamined kept for older callers; the established board uses rankMinPasses (default: five ranking rooms).
  minExamined: Math.max(1, parseInt(process.env.CIRCLES_RANK_MIN || String(NEW_IDEA_MIN_ROOMS), 10) || NEW_IDEA_MIN_ROOMS),
  rankMinPasses: Math.max(1, parseInt(process.env.CIRCLES_RANK_MIN || String(NEW_IDEA_MIN_ROOMS), 10) || NEW_IDEA_MIN_ROOMS)
});
export const APPEAR_CAP = 0.40; // soft cap on how often one idea may appear across rooms
export const rankMinPasses = () => cfg().rankMinPasses;
/** Distinct ranking rooms that have scored this card. Not the same as Yes/No examinations. */
export function passesOf(c) {
  if (c && c.ranking_passes != null && c.ranking_passes !== '') return Math.max(0, +c.ranking_passes || 0);
  return 0;
}

// ---------- pure functions (no database) ----------
export const shareOf = c => (c.examined > 0 ? c.backed / c.examined : 0);
/** Wilson lower bound (kept for the relay study code; ranking no longer uses it). */
export function fairShare(c, z = 1.96) {
  const n = c.examined; if (!n) return 0;
  const p = c.backed / n, z2 = z * z;
  return (p + z2 / (2 * n) - z * Math.sqrt((p * (1 - p) + z2 / (4 * n)) / n)) / (1 + z2 / n);
}
/** Breadth: backed by yes-votes from all five kinds of seat holder (shown in the private report only). */
export const hasBreadth = c => SEATS.every(s => ((c.seat_back || {})[s] || 0) > 0);

/** Outcome of one bubble's Yes / No hearing. need = a majority of the bubble (majorityOf(supportSeats(...))). */
export function outcomeOf(yes, { alreadyCarried = false, need = FORWARD } = {}) {
  if (yes >= need) return 'forward';
  if (yes >= CARRY && !alreadyCarried) return 'carry';
  return 'kept';
}

/** Shadow / audit score from the earlier points method (not used to rank). 1 = an even share. */
export const scoreOfPoints = c => ((+c.points || 0) + PRIOR * EVEN_FIVE) / ((+c.even || 0) + PRIOR * EVEN_FIVE);
/** Public Method B score: cautious μ−3σ plus a modest aggregate breadth bonus. Lenses never enter this. */
export const scoreOf = c => publicScore({
  ts_mu: c.ts_mu != null ? +c.ts_mu : MU,
  ts_sigma: c.ts_sigma != null ? +c.ts_sigma : SIGMA,
  regions: c.regions || [],
  sectors: c.sectors || [],
  clusters: c.clusters || Object.keys(c.seat_back || {}).filter(s => (c.seat_back[s] || 0) > 0),
  cross_pairs: c.cross_pairs || 0
});
/** Used only to choose which ideas are shown as leaders in reports: the score plus a small bonus while few have ranked it. */
export const lookScore = c => scoreOf(c) + UNSURE / Math.sqrt((c.rankings || 0) + 1);
/** Points one person gives an idea from the place they picked (1st, 2nd, 3rd), else 0. */
export const pointsFor = rank => RANK_POINTS[rank - 1] || 0;
/** An idea can be handed on once a majority of some bubble backed it. */
export const eligible = c => c.status !== 'withdrawn' && c.status !== 'merged' && !c.merged_into && c.backed > 0;

/** The ranked list: every eligible idea, highest score first, then more rankings, then older. Many ideas rise.
 *  Shallow copies only — never apply a ranking to a card returned from here; use applyRankingIn or the original row.
 *  Pass { minPasses } to keep only the established board (default 0: every eligible idea, for callers that split later). */
export function rankCards(cards, { minPasses = 0 } = {}) {
  const need = Math.max(0, +minPasses || 0);
  return cards.filter(eligible)
    .filter(c => passesOf(c) >= need)
    .map(c => ({ ...c, score: scoreOf(c), breadth: hasBreadth(c) }))
    .sort((a, b) => (b.score - a.score) || ((b.rankings || 0) - (a.rankings || 0)) || (a.id - b.id))
    .map((c, i) => ({ ...c, rank: i + 1 }));
}
/** Split a pool into the established board (CIRCLES_RANK_MIN ranking passes, default 2) and the newly-entered shelf. */
export function boardsOf(cards, minPasses = rankMinPasses()) {
  const all = rankCards(cards, { minPasses: 0 });
  return {
    established: all.filter(c => passesOf(c) >= minPasses).map((c, i) => ({ ...c, rank: i + 1, board: 'established' })),
    testing: all.filter(c => passesOf(c) < minPasses).map((c, i) => ({ ...c, rank: i + 1, board: 'testing' }))
  };
}
/** Least-seen first (fewest bubbles), then newest. */
export function leastSeen(cards) {
  return cards.filter(eligible).sort((a, b) => (a.examined - b.examined) || (b.first_week - a.first_week) || (b.id - a.id));
}

/** Soft ~40% appearance cap across rooms already run, plus a short lookahead. Relaxed when the pool is small. */
export function appearanceCap(roomsSoFar = 0) {
  return Math.max(2, Math.ceil(APPEAR_CAP * ((+roomsSoFar || 0) + 3)));
}

/** Fill n ranking places with Method B: unsettled ideas (fewer than NEW_IDEA_MIN_ROOMS ranking
 *  passes) are seated first, then Thompson sampling, with a soft appearance cap.
 *  `already` are places already reserved (e.g. the Human-Voice slots).
 *  Returns only the newly chosen cards, never a rankCards() copy as the object to mutate later. */
export function selectCarried(cards, n = 5, rand = Math.random, opts = {}) {
  const pool = cards.filter(eligible);
  const already = opts.already || [];
  const used = new Set(already.map(c => c.id));
  const rest = pool.filter(c => !used.has(c.id));
  const need = Math.max(0, n - already.length);
  const rng = (typeof rand === 'function' && rand !== Math.random)
    ? rand
    : mulberry32((((opts.roomsSoFar || 0) * 9176) + 1809) >>> 0);
  return thompsonSelect(rest, need, rng, opts.appearCounts || {}, opts.roomsSoFar || 0);
}

/** Weekly plan for one group of bubbles (people's or AI). Signature unchanged: (cards, circleIds, opts) → { plan, leaders, queue }.
 *  Each bubble's five places use selectCarried. Never an idea its own people have met (avoid: Map bubbleId → Set of card ids).
 *  `leaders` is still the lookScore shortlist (for older callers and reports), not the slot mix. */
export function planWeek(cards, circleIds, { leaders = cfg().leaders, least = cfg().least, random = cfg().random, perLeader = cfg().perLeader, avoid = new Map(), rand = Math.random, prevIds = [], appearCounts = {}, roomsSoFar = 0 } = {}) {
  const pool = cards.filter(eligible);
  const size = Math.max(5, Math.round(circleIds.length * leaders / perLeader));
  const lead = pool.slice().sort((a, b) => (lookScore(b) - lookScore(a)) || (a.id - b.id)).slice(0, size).map(c => c.id);
  const queue = leastSeen(pool).map(c => c.id);
  const plan = new Map();
  const counts = { ...appearCounts };
  let prev = [...prevIds];
  let rooms = roomsSoFar;
  for (const cid of circleIds) {
    const skip = avoid.get(cid) || new Set();
    const available = pool.filter(c => !skip.has(c.id));
    const picked = selectCarried(available, 5, rand, { prevIds: prev, appearCounts: counts, roomsSoFar: rooms });
    const ids = picked.map(c => c.id);
    plan.set(cid, ids);
    for (const id of ids) counts[id] = (counts[id] || 0) + 1;
    prev = ids;
    rooms++;
  }
  return { plan, leaders: lead, queue };
}

/** Apply one bubble's Yes / No hearing to a card (pure). yesSeats = seats of members who said yes. */
export function applyHearing(card, { yesSeats = [], alreadyCarried = false, need = FORWARD } = {}) {
  const yes = yesSeats.length; // every yes counts; seat breadth only counts known seats
  const outcome = outcomeOf(yes, { alreadyCarried, need });
  const seat_back = { ...(card.seat_back || {}) };
  for (const s of yesSeats) if (s) seat_back[s] = (seat_back[s] || 0) + 1;
  return { card: { ...card, examined: card.examined + 1, backed: card.backed + (outcome === 'forward' ? 1 : 0), seat_back }, outcome, yes };
}

/** One bubble's ranking of the ideas handed in to it (pure).
 *  picks: { member_id, post_id, rank, at? } where `at` is when that member last saved their picks.
 *  arrived: Map postId -> when the idea reached the bubble (an open idea can arrive on Thursday).
 *  A member counts for an idea only if their picks were saved after it arrived: then the points they gave are
 *  spread evenly over the ideas they could see, and that is their part of each idea's even share. Someone who
 *  ranked before an idea arrived gives it neither points nor an even share, so no idea is marked down for
 *  arriving late. With no late ideas this is exactly points given / ideas ranked.
 *  Returns points, evenOf and rankersOf (Maps by post id). Nobody ranked: no points, no even share. */
export function rankingOf(postIds, picks, arrived = new Map()) {
  const ms = x => (x == null ? null : +new Date(x));
  const pts = new Map(postIds.map(id => [id, 0])), evenOf = new Map(postIds.map(id => [id, 0])), rankersOf = new Map(postIds.map(id => [id, 0]));
  const people = new Map(); // member -> { given, last, known, picked }
  for (const { member_id, post_id, rank, at } of picks) {
    if (!pts.has(post_id)) continue;
    const p = pointsFor(rank); pts.set(post_id, pts.get(post_id) + p);
    const m = people.get(member_id) || { given: 0, last: -Infinity, known: true, picked: new Set() };
    m.given += p; m.picked.add(post_id);
    const t = ms(at); if (t == null) m.known = false; else m.last = Math.max(m.last, t);
    people.set(member_id, m);
  }
  for (const m of people.values()) {
    const seen = postIds.filter(id => m.picked.has(id) || !m.known || ms(arrived.get(id)) == null || m.last >= ms(arrived.get(id)));
    for (const id of seen) { evenOf.set(id, evenOf.get(id) + m.given / seen.length); rankersOf.set(id, rankersOf.get(id) + 1); }
  }
  return { points: pts, evenOf, rankersOf, people: people.size };
}
/** One idea's part of a bubble's ranking, ready for applyRanking. */
export const rankShare = (R, id) => ({ points: R.points.get(id) || 0, even: R.evenOf.get(id) || 0, rankers: R.rankersOf.get(id) || 0 });
export function applyRanking(card, { points = 0, even = 0, rankers = 0, mu, sigma, firsts = 0, seconds = 0, thirds = 0, countPass = true } = {}) {
  const next = {
    ...card,
    examined: card.examined + 1,
    points: (+card.points || 0) + points,
    even: (+card.even || 0) + even,
    rankings: (card.rankings || 0) + rankers,
    ranking_passes: (card.ranking_passes || 0) + (countPass ? 1 : 0),
    rank_1: (card.rank_1 || 0) + firsts,
    rank_2: (card.rank_2 || 0) + seconds,
    rank_3: (card.rank_3 || 0) + thirds
  };
  if (mu != null) next.ts_mu = mu;
  if (sigma != null) next.ts_sigma = sigma;
  return next;
}
/** Apply a ranking to the original card in an array or Map, never to a shallow copy from rankCards(). */
export function applyRankingIn(cards, id, share) {
  const card = Array.isArray(cards) ? cards.find(c => c.id === id) : (cards && cards.get && cards.get(id));
  if (!card) return null;
  const next = applyRanking(card, share);
  Object.assign(card, next);
  if (cards && cards.set) cards.set(id, card);
  return card;
}

/** Results may be shared only after week 33 has faded. */
export function resultsOpen(now = new Date()) { return +now > +weekFades(TOTAL_WEEKS); }

// ---------- database ----------
export const RISE_SCHEMA = [
`CREATE TABLE IF NOT EXISTS cx_cards(
  id SERIAL PRIMARY KEY,
  parent_id INT REFERENCES cx_cards(id) ON DELETE SET NULL,
  origin_post_id INT REFERENCES cx_posts(id) ON DELETE SET NULL,
  first_week INT NOT NULL,
  first_circle_id INT REFERENCES cx_circles(id) ON DELETE SET NULL,
  body TEXT NOT NULL,
  examined INT NOT NULL DEFAULT 0,
  backed INT NOT NULL DEFAULT 0,
  seat_back JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now())`,
`CREATE TABLE IF NOT EXISTS cx_hearings(
  card_id INT NOT NULL REFERENCES cx_cards(id) ON DELETE CASCADE,
  circle_id INT NOT NULL REFERENCES cx_circles(id) ON DELETE CASCADE,
  week_no INT NOT NULL,
  yes INT NOT NULL,
  yes_seats TEXT[] NOT NULL DEFAULT '{}',
  outcome TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY(card_id, circle_id))`,
`CREATE TABLE IF NOT EXISTS cx_objections(
  id SERIAL PRIMARY KEY,
  card_id INT REFERENCES cx_cards(id) ON DELETE CASCADE,
  post_id INT REFERENCES cx_posts(id) ON DELETE SET NULL,
  circle_id INT NOT NULL REFERENCES cx_circles(id) ON DELETE CASCADE,
  member_id INT NOT NULL REFERENCES cx_members(id) ON DELETE CASCADE,
  week_no INT,
  reason TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(post_id, member_id))`,
`ALTER TABLE cx_posts ADD COLUMN IF NOT EXISTS card_id INT`,
`ALTER TABLE cx_posts ADD COLUMN IF NOT EXISTS improves_post_id INT`,
`ALTER TABLE cx_posts ADD COLUMN IF NOT EXISTS placed TEXT`,
`ALTER TABLE cx_ideas ADD COLUMN IF NOT EXISTS card_id INT`,
`CREATE INDEX IF NOT EXISTS cx_cards_rank ON cx_cards(status, examined)`,
// Ranking for oxygen (23 Nov 2026). Additive only. A row in cx_ranks is one person's 1st, 2nd or 3rd pick.
`CREATE TABLE IF NOT EXISTS cx_ranks(
  circle_id INT NOT NULL REFERENCES cx_circles(id) ON DELETE CASCADE,
  member_id INT NOT NULL REFERENCES cx_members(id) ON DELETE CASCADE,
  post_id INT NOT NULL REFERENCES cx_posts(id) ON DELETE CASCADE,
  rank SMALLINT NOT NULL CHECK (rank BETWEEN 1 AND 3),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY(circle_id, member_id, post_id),
  UNIQUE(circle_id, member_id, rank))`,
`ALTER TABLE cx_cards ADD COLUMN IF NOT EXISTS points REAL NOT NULL DEFAULT 0`,
`ALTER TABLE cx_cards ADD COLUMN IF NOT EXISTS even REAL NOT NULL DEFAULT 0`,
`ALTER TABLE cx_cards ADD COLUMN IF NOT EXISTS rankings INT NOT NULL DEFAULT 0`,
`ALTER TABLE cx_hearings ADD COLUMN IF NOT EXISTS points REAL NOT NULL DEFAULT 0`,
`ALTER TABLE cx_hearings ADD COLUMN IF NOT EXISTS even REAL NOT NULL DEFAULT 0`,
`ALTER TABLE cx_hearings ADD COLUMN IF NOT EXISTS rankers INT NOT NULL DEFAULT 0`,
`ALTER TABLE cx_cards ADD COLUMN IF NOT EXISTS ranking_passes INT NOT NULL DEFAULT 0`,
// Method B (Dec 2026). Additive only: never DROP or DELETE. Existing body, points and hearings stay as they were.
`ALTER TABLE cx_cards ADD COLUMN IF NOT EXISTS ts_mu DOUBLE PRECISION NOT NULL DEFAULT 25`,
`ALTER TABLE cx_cards ADD COLUMN IF NOT EXISTS ts_sigma DOUBLE PRECISION NOT NULL DEFAULT 8.333333333333334`,
`ALTER TABLE cx_cards ADD COLUMN IF NOT EXISTS rank_1 INT NOT NULL DEFAULT 0`,
`ALTER TABLE cx_cards ADD COLUMN IF NOT EXISTS rank_2 INT NOT NULL DEFAULT 0`,
`ALTER TABLE cx_cards ADD COLUMN IF NOT EXISTS rank_3 INT NOT NULL DEFAULT 0`,
`ALTER TABLE cx_cards ADD COLUMN IF NOT EXISTS merged_into INT`,
`ALTER TABLE cx_cards ADD COLUMN IF NOT EXISTS regions TEXT[] NOT NULL DEFAULT '{}'`,
`ALTER TABLE cx_cards ADD COLUMN IF NOT EXISTS sectors TEXT[] NOT NULL DEFAULT '{}'`,
`ALTER TABLE cx_cards ADD COLUMN IF NOT EXISTS objection TEXT`,
`ALTER TABLE cx_people ADD COLUMN IF NOT EXISTS email_canon TEXT`,
`CREATE INDEX IF NOT EXISTS cx_people_email_canon ON cx_people(email_canon)`,
`CREATE TABLE IF NOT EXISTS cx_merge_log(
  id SERIAL PRIMARY KEY,
  from_id INT,
  into_id INT,
  from_body TEXT NOT NULL,
  into_body TEXT NOT NULL,
  reason TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now())`
];

const asArr = v => Array.isArray(v) ? v : (typeof v === 'string' && v.startsWith('{') ? v.slice(1, -1).split(',').filter(Boolean) : []);
const asCard = r => ({
  ...r,
  points: +r.points || 0,
  even: +r.even || 0,
  rankings: r.rankings || 0,
  ranking_passes: r.ranking_passes || 0,
  ts_mu: r.ts_mu != null ? +r.ts_mu : MU,
  ts_sigma: r.ts_sigma != null ? +r.ts_sigma : SIGMA,
  rank_1: r.rank_1 || 0,
  rank_2: r.rank_2 || 0,
  rank_3: r.rank_3 || 0,
  regions: asArr(r.regions),
  sectors: asArr(r.sectors),
  seat_back: typeof r.seat_back === 'string' ? JSON.parse(r.seat_back) : (r.seat_back || {})
});

function rankCounts(picks, postId) {
  const out = { firsts: 0, seconds: 0, thirds: 0 };
  for (const x of picks) {
    if (x.post_id !== postId) continue;
    if (x.rank === 1) out.firsts++;
    else if (x.rank === 2) out.seconds++;
    else if (x.rank === 3) out.thirds++;
  }
  return out;
}

/** Merge a new cx_card into a near-duplicate, with credit kept together. Additive only. */
export async function maybeMergeCxCard(q, card) {
  if (!card || !card.id || card.status === 'withdrawn' || card.status === 'merged' || card.merged_into || card.parent_id) return null;
  const others = await q(`SELECT * FROM cx_cards WHERE status='active' AND merged_into IS NULL AND id<>$1 ORDER BY id`, [card.id]);
  const hit = others.find(o => isNearDuplicate(card.body, o.body));
  if (!hit) return null;
  return mergeCxPair(q, card, hit);
}
/** Merge two near-duplicate cards (credit kept together). The one with more ranking passes is kept; when equal, the
 *  older card (lower number) is kept, so an idea keeps its number (4 Dec 2026). */
export async function mergeCxPair(q, card, hit) {
  if (typeof card === 'number') card = (await q(`SELECT * FROM cx_cards WHERE id=$1`, [card]))[0];
  if (typeof hit === 'number') hit = (await q(`SELECT * FROM cx_cards WHERE id=$1`, [hit]))[0];
  if (!card || !hit || card.id === hit.id) return null;
  for (const c of [card, hit]) if (c.status !== 'active' || c.merged_into || c.parent_id) return null;
  const pc = card.ranking_passes || 0, ph = hit.ranking_passes || 0;
  const keeper = ph > pc ? hit : pc > ph ? card : (hit.id < card.id ? hit : card);
  const other = keeper.id === hit.id ? card : hit;
  const reason = (normalizeIdeaText(card.body) === normalizeIdeaText(hit.body))
    ? 'The same words, or the same words in another form.'
    : 'Very similar wording, treated as the same idea, with credit kept together.';
  await q(`UPDATE cx_cards SET
      points = points + $2, even = even + $3, rankings = rankings + $4,
      ranking_passes = ranking_passes + $5, examined = examined + $6, backed = backed + $7,
      rank_1 = rank_1 + $8, rank_2 = rank_2 + $9, rank_3 = rank_3 + $10,
      regions = (SELECT ARRAY(SELECT DISTINCT unnest(COALESCE(regions, '{}') || $11::text[]))),
      sectors = (SELECT ARRAY(SELECT DISTINCT unnest(COALESCE(sectors, '{}') || $12::text[])))
    WHERE id=$1`, [
    keeper.id, other.points || 0, other.even || 0, other.rankings || 0,
    other.ranking_passes || 0, other.examined || 0, other.backed || 0,
    other.rank_1 || 0, other.rank_2 || 0, other.rank_3 || 0,
    other.regions || [], other.sectors || []
  ]);
  if ((other.ranking_passes || 0) > (keeper.ranking_passes || 0)) {
    await q(`UPDATE cx_cards SET ts_mu=$2, ts_sigma=$3 WHERE id=$1`, [keeper.id, other.ts_mu != null ? other.ts_mu : MU, other.ts_sigma != null ? other.ts_sigma : SIGMA]);
  }
  await q(`UPDATE cx_cards SET status='merged', merged_into=$2 WHERE id=$1`, [other.id, keeper.id]);
  await q(`UPDATE cx_posts SET card_id=$2 WHERE card_id=$1`, [other.id, keeper.id]);
  await q(`INSERT INTO cx_merge_log(from_id, into_id, from_body, into_body, reason) VALUES($1,$2,$3,$4,$5)`,
    [other.id, keeper.id, other.body, keeper.body, reason]);
  return { keeperId: keeper.id, mergedId: other.id, reason };
}

/** Merge near-duplicates (safe merge, 4 Dec 2026): only ideas not yet checked, against a prefiltered list, within a
 *  time budget, with progress saved, so it can never hold up the weekly fade. Returns how many were merged.
 *  Pass { report: true } for { checked, merged, remaining }. */
export async function mergePendingCxCards(q, { budgetMs = 15000, report = false } = {}) {
  const r = await mergeStep(q, { budgetMs, merge: (q2, a, b) => mergeCxPair(q2, a, b) });
  return report ? r : r.merged;
}

function applyRatedShare(card, h, ratedById, counts = {}) {
  const rated = ratedById[card.id];
  const countPass = (h.rankers || 0) > 0;
  return applyRanking(card, {
    ...h,
    countPass,
    mu: rated ? rated.mu : undefined,
    sigma: rated ? rated.sigma : undefined,
    ...counts
  });
}

function rateRankedGroup(cardRows, shares) {
  const rateable = [];
  const pts = {};
  for (const c of cardRows) {
    const h = shares.get(c.id);
    if (h && h.rankers > 0) { rateable.push(c); pts[c.id] = h.points; }
  }
  if (rateable.length < 2) return {};
  return Object.fromEntries(rateByPoints(rateable, pts).map(r => [r.id, r]));
}
export async function allCards(q) { return (await q(`SELECT * FROM cx_cards ORDER BY id`)).map(asCard); }

/** At fade: every visible idea in the circle gets a hearing on its card (created if new).
 *  Quiet circles (fewer than two active members) do not count as an examination. */
export async function recordHearings(q, circle, { quiet = false } = {}) {
  // Since the no-self-vote gate (4 Dec 2026) the one-bubble path is the batched path with one bubble, so the two
  // can never disagree.
  const r = await recordHearingsMany(q, [circle], { quiet: quiet ? new Set([circle.id]) : new Set() });
  return { cards: r.cards, hearings: r.hearings, byPost: r.byPost, merges: 0, posts: r.posts, gate: r.gate };
}

/** What the decision gate needs for each idea post (4 Dec 2026): the members who said Yes and No, the member who
 *  wrote it (only for a bubble's own ideas; carried and handed-in ideas have no author in the room), whether the idea
 *  was carried before, and how many times it has been heard again after no decision. */
export async function gateInputs(q, posts) {
  const out = new Map();
  if (!posts.length) return out;
  const ids = posts.map(p => p.id);
  const yes = new Map(), no = new Map();
  for (let i = 0; i < ids.length; i += 1000) {
    const part = ids.slice(i, i + 1000);
    for (const r of await q(`SELECT v.post_id, v.member_id FROM cx_votes v JOIN cx_members m ON m.id=v.member_id WHERE v.post_id = ANY($1::int[]) AND m.status='member'`, [part])) (yes.get(r.post_id) || yes.set(r.post_id, []).get(r.post_id)).push(r.member_id);
    for (const r of await q(`SELECT o.post_id, o.member_id FROM cx_objections o JOIN cx_members m ON m.id=o.member_id WHERE o.post_id = ANY($1::int[]) AND m.status='member'`, [part])) (no.get(r.post_id) || no.set(r.post_id, []).get(r.post_id)).push(r.member_id);
  }
  const srcIds = [...new Set(posts.map(p => p.carry_of).filter(Boolean))];
  const src = new Map();
  for (let i = 0; i < srcIds.length; i += 1000) for (const r of await q(`SELECT id, status, was_carried, nd_count FROM cx_ideas WHERE id = ANY($1::int[])`, [srcIds.slice(i, i + 1000)])) src.set(r.id, r);
  for (const p of posts) {
    const s = p.carry_of ? src.get(p.carry_of) : null;
    const own = !p.placed && !p.carry_of;
    out.set(p.id, {
      yesIds: yes.get(p.id) || [], noIds: no.get(p.id) || [], authorId: own ? p.member_id : null,
      // Carried before: its earlier hearing carried it, or an earlier line did. Ideas handed in with a card are not carried again.
      alreadyCarried: s ? (s.status === 'carried' || !!s.was_carried) : (!!p.carry_of || !!p.card_id),
      ndBefore: s && s.status === 'nodecision' ? (s.nd_count || 0) : 0,
      wasCarried: s ? (s.status === 'carried' || !!s.was_carried) : false
    });
  }
  return out;
}

/** Batched recordHearings for many bubbles at once (22 Nov 2026). Same rules as recordHearings: every
 *  visible idea gets a card (created if new, with its parent when it improves another idea), and, unless the
 *  bubble was quiet, one hearing per card per bubble (never counted twice). Returns the posts it read. */
export async function recordHearingsMany(q, circles, { quiet = new Set(), seatsOf = new Map() } = {}) {
  const out = { cards: 0, hearings: 0, byPost: {}, posts: [], merges: 0 };
  if (!circles.length) return out;
  const ids = circles.map(c => c.id), weekOf = new Map(circles.map(c => [c.id, c.week_no]));
  const posts = [], votes = [], picks = [];
  for (let i = 0; i < ids.length; i += 500) {
    const part = ids.slice(i, i + 500);
    posts.push(...await q(`SELECT id, circle_id, member_id, body, card_id, carry_of, improves_post_id, placed, created_at FROM cx_posts WHERE circle_id = ANY($1::int[]) AND is_idea AND status='visible' ORDER BY id`, [part]));
    votes.push(...await q(`SELECT v.circle_id, v.post_id, v.member_id, m.seat FROM cx_votes v JOIN cx_members m ON m.id=v.member_id WHERE v.circle_id = ANY($1::int[]) AND m.status='member'`, [part]));
    picks.push(...await q(`SELECT r.circle_id, r.member_id, r.post_id, r.rank, max(r.created_at) OVER (PARTITION BY r.circle_id, r.member_id) at FROM cx_ranks r JOIN cx_members m ON m.id=r.member_id WHERE r.circle_id = ANY($1::int[]) AND m.status='member'`, [part]));
  }
  out.posts = posts.map(p => ({ ...p }));
  if (!posts.length) return out;
  // The decision gate for every Yes / No idea (no self-vote): worked out once, used here and by settleMany.
  out.gate = await gateInputs(q, posts.filter(p => !isRanked(p)));
  const cardOfPost = new Map(posts.filter(p => p.card_id).map(p => [p.id, p.card_id]));
  const need = posts.filter(p => !p.card_id);
  const outside = [...new Set(need.map(p => p.improves_post_id).filter(id => id && !cardOfPost.has(id)))];
  if (outside.length) {
    for (const r of await q(`SELECT id, card_id FROM cx_posts WHERE id = ANY($1::int[]) AND card_id IS NOT NULL`, [outside])) cardOfPost.set(r.id, r.card_id);
    for (const r of await q(`SELECT id, origin_post_id FROM cx_cards WHERE origin_post_id = ANY($1::int[]) ORDER BY id`, [outside])) if (!cardOfPost.has(r.origin_post_id)) cardOfPost.set(r.origin_post_id, r.id);
  }
  let pending = need.slice();
  while (pending.length) {
    const inPending = new Set(pending.map(p => p.id));
    let wave = pending.filter(p => !p.improves_post_id || !inPending.has(p.improves_post_id));
    if (!wave.length) wave = pending;
    for (let i = 0; i < wave.length; i += 1000) {
      const w = wave.slice(i, i + 1000);
      const rows = await q(`INSERT INTO cx_cards(parent_id,origin_post_id,first_week,first_circle_id,body)
        SELECT v.par, v.pid, v.wk, v.cid, v.body FROM unnest($1::int[], $2::int[], $3::int[], $4::int[], $5::text[]) AS v(par,pid,wk,cid,body) RETURNING id, origin_post_id`,
        [w.map(p => (p.improves_post_id ? cardOfPost.get(p.improves_post_id) ?? null : null)), w.map(p => p.id), w.map(p => weekOf.get(p.circle_id)), w.map(p => p.circle_id), w.map(p => p.body)]);
      for (const r of rows) cardOfPost.set(r.origin_post_id, r.id);
      out.cards += rows.length;
    }
    const done = new Set(wave.map(p => p.id));
    pending = pending.filter(p => !done.has(p.id));
  }
  for (let i = 0; i < need.length; i += 1000) {
    const w = need.slice(i, i + 1000);
    await q(`UPDATE cx_posts p SET card_id=v.card FROM unnest($1::int[], $2::int[]) AS v(id,card) WHERE p.id=v.id`, [w.map(p => p.id), w.map(p => cardOfPost.get(p.id))]);
  }
  for (const p of posts) { p.card_id = cardOfPost.get(p.id); out.byPost[p.id] = p.card_id; }
  for (let i = 0; i < posts.length; i += 1000) {
    const w = posts.slice(i, i + 1000);
    await q(`UPDATE cx_objections o SET card_id=v.card FROM unnest($1::int[], $2::int[]) AS v(pid,card) WHERE o.post_id=v.pid AND o.card_id IS NULL`, [w.map(p => p.id), w.map(p => p.card_id)]);
  }
  const heard = posts.filter(p => !quiet.has(p.circle_id));
  if (!heard.length) return out;
  const exists = new Set();
  for (let i = 0; i < ids.length; i += 500) for (const r of await q(`SELECT card_id, circle_id FROM cx_hearings WHERE circle_id = ANY($1::int[])`, [ids.slice(i, i + 500)])) exists.add(r.card_id + ':' + r.circle_id);
  const cardIds = [...new Set(heard.map(p => p.card_id))];
  const cards = new Map();
  for (let i = 0; i < cardIds.length; i += 1000) for (const r of await q(`SELECT * FROM cx_cards WHERE id = ANY($1::int[])`, [cardIds.slice(i, i + 1000)])) cards.set(r.id, asCard(r));
  const yesBy = new Map();
  for (const v of votes) { const k = v.circle_id + ':' + v.post_id; if (!yesBy.has(k)) yesBy.set(k, []); yesBy.get(k).push({ seat: v.seat || null, member: v.member_id }); }
  // Each bubble's ranking of the ideas handed in to it: points per idea and an even share of the points given.
  const rankOf = new Map(), rIdsBy = new Map(), picksBy = new Map();
  for (const p of heard) if (isRanked(p)) (rIdsBy.get(p.circle_id) || rIdsBy.set(p.circle_id, []).get(p.circle_id)).push(p.id);
  for (const x of picks) (picksBy.get(x.circle_id) || picksBy.set(x.circle_id, []).get(x.circle_id)).push(x);
  const arrivedAt = new Map(posts.map(p => [p.id, p.created_at]));
  for (const [cid, rIds] of rIdsBy) rankOf.set(cid, rankingOf(rIds, picksBy.get(cid) || [], arrivedAt));
  const H = { card: [], circle: [], week: [], yes: [], seats: [], outcome: [], points: [], even: [], rankers: [] };
  const pendingByCircle = new Map();
  for (const p of heard) {
    const key = p.card_id + ':' + p.circle_id;
    if (exists.has(key)) continue; // already heard here; never count twice
    exists.add(key);
    if (!pendingByCircle.has(p.circle_id)) pendingByCircle.set(p.circle_id, []);
    pendingByCircle.get(p.circle_id).push(p);
  }
  for (const cid of [...pendingByCircle.keys()].sort((a, b) => a - b)) {
    const plist = pendingByCircle.get(cid);
    const shares = new Map();
    const rankedCards = [];
    for (const p of plist.filter(isRanked)) {
      const card = cards.get(p.card_id);
      shares.set(card.id, rankShare(rankOf.get(cid), p.id));
      rankedCards.push(card);
    }
    const ratedById = rateRankedGroup(rankedCards, shares);
    for (const p of plist) {
      if (isRanked(p)) {
        const h = rankShare(rankOf.get(cid), p.id);
        cards.set(p.card_id, applyRatedShare(cards.get(p.card_id), h, ratedById, rankCounts(picksBy.get(cid) || [], p.id)));
        H.card.push(p.card_id); H.circle.push(p.circle_id); H.week.push(weekOf.get(cid)); H.yes.push(0); H.seats.push('[]'); H.outcome.push('ranked');
        H.points.push(h.points); H.even.push(h.even); H.rankers.push(h.rankers);
        continue;
      }
      // No self-vote (4 Dec 2026): the author's own Yes never counts. With fewer than three votes cast by the others
      // there is no decision and no hearing: the idea is heard again in a fresh bubble instead.
      const g = out.gate.get(p.id);
      const gate = gateOutcome(g);
      if (gate.outcome === 'nodecision') { out.nodecision = (out.nodecision || 0) + 1; continue; }
      const yesSeats = (yesBy.get(p.circle_id + ':' + p.id) || []).filter(v => v.member !== g.authorId).map(v => v.seat);
      const { card: next, outcome, yes } = applyHearing(cards.get(p.card_id), { yesSeats, alreadyCarried: g.alreadyCarried, need: gate.need });
      cards.set(p.card_id, next);
      H.card.push(p.card_id); H.circle.push(p.circle_id); H.week.push(weekOf.get(cid)); H.yes.push(yes); H.seats.push(JSON.stringify(yesSeats)); H.outcome.push(outcome);
      H.points.push(0); H.even.push(0); H.rankers.push(0);
    }
  }
  for (let i = 0; i < H.card.length; i += 1000) {
    const sl = a => a.slice(i, i + 1000);
    await q(`INSERT INTO cx_hearings(card_id,circle_id,week_no,yes,yes_seats,outcome,points,even,rankers)
      SELECT v.card, v.cid, v.wk, v.yes, ARRAY(SELECT jsonb_array_elements_text(v.seats::jsonb)), v.outcome, v.pts, v.ev, v.rk
      FROM unnest($1::int[], $2::int[], $3::int[], $4::int[], $5::text[], $6::text[], $7::real[], $8::real[], $9::int[]) AS v(card,cid,wk,yes,seats,outcome,pts,ev,rk)
      ON CONFLICT (card_id,circle_id) DO NOTHING`, [sl(H.card), sl(H.circle), sl(H.week), sl(H.yes), sl(H.seats), sl(H.outcome), sl(H.points), sl(H.even), sl(H.rankers)]);
  }
  out.hearings = H.card.length;
  const touched = [...new Set(H.card)];
  for (let i = 0; i < touched.length; i += 1000) {
    const w = touched.slice(i, i + 1000).map(id => cards.get(id));
    await q(`UPDATE cx_cards c SET examined=v.ex, backed=v.bk, seat_back=v.sb::jsonb, points=v.pts, even=v.ev, rankings=v.rk, ranking_passes=v.rp, ts_mu=v.mu, ts_sigma=v.sg, rank_1=v.r1, rank_2=v.r2, rank_3=v.r3
      FROM unnest($1::int[], $2::int[], $3::int[], $4::text[], $5::real[], $6::real[], $7::int[], $8::int[], $9::double precision[], $10::double precision[], $11::int[], $12::int[], $13::int[]) AS v(id,ex,bk,sb,pts,ev,rk,rp,mu,sg,r1,r2,r3) WHERE c.id=v.id`,
      [w.map(c => c.id), w.map(c => c.examined), w.map(c => c.backed), w.map(c => JSON.stringify(c.seat_back)), w.map(c => c.points), w.map(c => c.even), w.map(c => c.rankings), w.map(c => c.ranking_passes || 0), w.map(c => c.ts_mu != null ? c.ts_mu : MU), w.map(c => c.ts_sigma != null ? c.ts_sigma : SIGMA), w.map(c => c.rank_1 || 0), w.map(c => c.rank_2 || 0), w.map(c => c.rank_3 || 0)]);
  }
  return out;
}

/** At draw: hand each new bubble five ideas via planWeek / selectCarried, per group. */
export async function placeRising(q, week, circles, opts = {}) {
  if (!circles.length) return { placed: 0 };
  const cards = await allCards(q);
  if (!cards.length) return { placed: 0 };
  // Batched (22 Nov 2026): three reads for the whole week instead of three per bubble.
  const ids = circles.map(c => c.id);
  // Cards any member of a new bubble has already heard elsewhere, per bubble, in chunks of 200 bubbles.
  const avoid = new Map(ids.map(id => [id, new Set()]));
  for (let i = 0; i < ids.length; i += 200) {
    const part = ids.slice(i, i + 200);
    const heard = await q(`SELECT DISTINCT n.circle_id, h.card_id FROM cx_members n JOIN cx_members o ON o.person_id=n.person_id
      JOIN cx_hearings h ON h.circle_id=o.circle_id WHERE n.circle_id = ANY($1::int[])`, [part]);
    for (const r of heard) avoid.get(r.circle_id).add(r.card_id);
  }
  const here = await q(`SELECT circle_id, card_id FROM cx_posts WHERE circle_id = ANY($1::int[]) AND card_id IS NOT NULL`, [ids]);
  for (const r of here) avoid.get(r.circle_id)?.add(r.card_id);
  // People's bubbles and AI bubbles each get only their own group's ideas (23 Nov 2026): a card belongs to the
  // group of the bubble it first appeared in, and the two groups are planned separately.
  const grp = s => (s === 'ai' ? 'ai' : 'people');
  const cardStream = new Map((await q(`SELECT k.id, c.stream FROM cx_cards k LEFT JOIN cx_circles c ON c.id=k.first_circle_id`)).map(r => [r.id, grp(r.stream)]));
  const streamOf = new Map(circles.map(c => [c.id, c.stream]));
  const missing = ids.filter(id => !streamOf.get(id));
  if (missing.length) for (const r of await q(`SELECT id, stream FROM cx_circles WHERE id = ANY($1::int[])`, [missing])) streamOf.set(r.id, r.stream);
  const plan = new Map();
  for (const g of ['people', 'ai']) {
    const gIds = ids.filter(id => grp(streamOf.get(id)) === g);
    if (!gIds.length) continue;
    const gCards = cards.filter(c => (cardStream.get(c.id) || 'people') === g);
    for (const [k, v] of planWeek(gCards, gIds, { ...opts, avoid }).plan) plan.set(k, v);
  }
  const byId = Object.fromEntries(cards.map(c => [c.id, c]));
  const hosts = await q(`SELECT DISTINCT ON (circle_id) circle_id, id FROM cx_members WHERE circle_id = ANY($1::int[]) ORDER BY circle_id, id`, [ids]);
  const hostOf = Object.fromEntries(hosts.map(h => [h.circle_id, h.id]));
  const rows = [];
  for (const c of circles) {
    if (!hostOf[c.id]) continue;
    for (const cardId of plan.get(c.id) || []) rows.push([c.id, hostOf[c.id], byId[cardId].body, cardId]);
  }
  for (let i = 0; i < rows.length; i += 1000) {
    const part = rows.slice(i, i + 1000);
    await q(`INSERT INTO cx_posts(circle_id,member_id,body,is_idea,status,card_id,placed)
      SELECT v.cid, v.mid, v.body, TRUE, 'visible', v.card, 'rising' FROM unnest($1::int[], $2::int[], $3::text[], $4::int[]) AS v(cid,mid,body,card)`,
      [part.map(r => r[0]), part.map(r => r[1]), part.map(r => r[2]), part.map(r => r[3])]);
  }
  return { placed: rows.length };
}

/** A leading group of about ten (4 Dec 2026), not an exact 1st, 2nd, 3rd. Takes the top `size` ranked ideas, plus any
 *  idea whose score ties the last one in (up to five more), and lists them in no particular order (by number). */
export const LEADING_GROUP = 10;
export function leadingGroup(ranked, size = LEADING_GROUP) {
  if (!ranked.length) return [];
  const r3 = c => Math.round(scoreOf(c) * 1000);
  const group = ranked.slice(0, size);
  const edge = group.length ? r3(group[group.length - 1]) : null;
  for (const c of ranked.slice(size, size + 5)) { if (r3(c) === edge) group.push(c); else break; }
  return group.slice().sort((a, b) => a.id - b.id);
}

/** Private, admin-only view. Full history; never served publicly before week 33 ends. */
export async function riseReport(q) {
  const cards = await allCards(q);
  const ranked = rankCards(cards);
  const objections = await q(`SELECT card_id, week_no, reason FROM cx_objections WHERE card_id IS NOT NULL AND reason <> '' ORDER BY id`);
  const hearings = await q(`SELECT card_id, week_no, yes, outcome FROM cx_hearings ORDER BY week_no, card_id`);
  // Per idea only: totals across all bubbles that saw it. Never one bubble's points (history shows week and outcome only).
  const withHist = c => ({ id: c.id, parent_id: c.parent_id, first_week: c.first_week, body: c.body, examined: c.examined, backed: c.backed,
    points: Math.round(c.points * 10) / 10, even: Math.round(c.even * 10) / 10, rankings: c.rankings, ranking_passes: c.ranking_passes || 0,
    ts_mu: c.ts_mu, ts_sigma: c.ts_sigma, rank_1: c.rank_1 || 0, rank_2: c.rank_2 || 0, rank_3: c.rank_3 || 0,
    score: Math.round(scoreOf(c) * 1000) / 1000, score_points: Math.round(scoreOfPoints(c) * 1000) / 1000,
    seat_back: c.seat_back, breadth: hasBreadth(c), rank: c.rank || null,
    history: hearings.filter(h => h.card_id === c.id).map(h => ({ week: h.week_no, outcome: h.outcome })), objections: objections.filter(o => o.card_id === c.id).map(o => ({ week: o.week_no, reason: o.reason })) });
  const lead = leadingGroup(ranked);
  return { score: 'Method B: cautious TrueSkill score (mu minus three standard deviations) plus a modest aggregate breadth bonus. Lenses never enter the rank.',
    leading_group: { note: 'A leading group of about ten, in no particular order. Shown this way, not as an exact 1st, 2nd and 3rd.', size: lead.length, ids: lead.map(c => c.id) },
    ranked: ranked.map(withHist), waiting: cards.filter(c => !eligible(c)).length, total: cards.length };
}
