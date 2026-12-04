// The idea-development relay (approved by the Custodian, 20 Nov 2026). PURE functions, no database,
// no email. Nothing here runs in production unless CIRCLES_ENGINE=on AND CIRCLES_RELAY=on.
//
// Two streams that feed each other:
//  - OPEN circles: anyone, any number. Fives drawn from everyone available that week. They finish a day
//    early (Wednesday). An open idea moves up only after backing from several INDEPENDENT open circles.
//  - INVITED circles: invited institutions in MIXED seats (four different kinds wherever possible; a
//    potential distribution, never a fixed one-of-each rule) plus always one everyday person ("You").
//    As many circles as the week allows. An empty seat never stops a circle: it simply counts as "not yet".
//    Each week their cards include the strongest open-circle ideas.
// Both: blind cards (no author, organisation or country while judging; credit afterwards), popularity
// hidden while judging, at least 5 circles before an idea can rise or fade, 5 cards a week
// (3 leaders + 1 new challenger + 1 overlooked/minority), outcomes Advance / Improve / Not yet (+reason),
// 3 of 5 moves forward, 2 of 5 keeps an idea alive once, a renewal round every 6 weeks, stress tests in
// the final weeks, and 5 to 7 pathways at the end (never one winner).
// PRIVACY: how any one circle votes, and what it discusses, is never published. At week 33 only idea
// histories, per-idea totals and this code are published.
import { fairShare, shareOf, FORWARD, CARRY } from './rise.js';

export const STREAM = { OPEN: 'open', INVITED: 'invited' };
export const SEAT_KINDS = ['you', 'nation', 'student', 'faith', 'company']; // university counts as 'student'
export const OUTCOME = { ADVANCE: 'advance', IMPROVE: 'improve', NOT_YET: 'not_yet' };
const num = (v, d) => { const n = parseFloat(v); return Number.isFinite(n) ? n : d; };
export const relayCfg = (env = process.env) => ({
  on: env.CIRCLES_ENGINE === 'on' && env.CIRCLES_RELAY === 'on',
  minCircles: Math.max(1, num(env.CIRCLES_RANK_MIN, 5)),     // circles before an idea can rise or fade
  promoteMin: Math.max(1, num(env.CIRCLES_PROMOTE_MIN, 5)),  // independent open circles that must back it
  promoteFair: num(env.CIRCLES_PROMOTE_FAIR, 0.4),           // cautious (Wilson) share of open circles backing
  promoteCountries: Math.max(1, num(env.CIRCLES_PROMOTE_COUNTRIES, 3)), // backers from at least N countries
  promoteMax: Math.max(1, num(env.CIRCLES_PROMOTE_MAX, 10)), // at most N promotions a week
  renewalEvery: Math.max(2, num(env.CIRCLES_RENEWAL_EVERY, 6)),
  stressFrom: num(env.CIRCLES_STRESS_FROM, 31),              // weeks 31-33: stress tests
  pathways: [5, 7]
});
export const kindToSeat = k => (k === 'individual' || k === 'you' ? 'you' : k === 'university' ? 'student' : SEAT_KINDS.includes(k) ? k : 'other');

// ---------- schedule ----------
/** Open circles fade one day before invited circles (end of Wednesday, AWST). */
export function openFades(weekFadesDate) { return new Date(+weekFadesDate - 864e5); }
export const isRenewalWeek = (w, c = relayCfg()) => w > 1 && w % c.renewalEvery === 0;
export const isStressWeek = (w, c = relayCfg()) => w >= c.stressFrom;
/** Leaders must keep earning their place: ranking counts the last 12 weeks of hearings (2 renewal
 *  cycles), and only the last 6 in a renewal week. Week 33's pathways use the same 12-week window. */
export const leaderWindow = (w, c = relayCfg()) => (isRenewalWeek(w, c) ? c.renewalEvery : 2 * c.renewalEvery);

// ---------- seeded helpers ----------
export function seeded(seed = 1) { let s = seed >>> 0 || 1; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; }; }
function shuffle(a, rand) { const b = a.slice(); for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; } return b; }

// ---------- forming circles ----------
/** Open circles: fives from everyone available, shuffled. A short last circle still runs; its empty
 *  seats count as "not yet". Mixing countries: people are interleaved by country before chunking. */
export function formOpenCircles(people, { rand = Math.random, size = 5, prefix = '' } = {}) {
  const byC = new Map();
  for (const p of shuffle(people, rand)) { const k = p.country || '?'; if (!byC.has(k)) byC.set(k, []); byC.get(k).push(p); }
  const lanes = shuffle([...byC.values()], rand), mixed = [];
  while (lanes.some(l => l.length)) for (const l of lanes) if (l.length) mixed.push(l.shift());
  const n = Math.ceil(mixed.length / size), circles = Array.from({ length: n }, (_, i) => ({ id: `${prefix}o${i + 1}`, stream: STREAM.OPEN, seats: [] }));
  mixed.forEach((p, i) => circles[i % n].seats.push(p)); // round-robin spreads each country across circles
  for (const c of circles) while (c.seats.length < size) c.seats.push(null);
  return circles;
}

/** Invited circles: as many as possible. Four institution seats each, mixed so each circle has as many
 *  different kinds as the week allows (never a fixed one-of-each rule), plus one everyday person drawn
 *  fairly (least recently seated first, then random). Empty seats are allowed and count as "not yet". */
export function formInvitedCircles(institutions, everyday, { rand = Math.random, lastSeated = new Map(), prefix = '' } = {}) {
  const n = Math.ceil(institutions.length / 4);
  if (!n) return [];
  const byKind = new Map();
  for (const p of shuffle(institutions, rand)) { const k = kindToSeat(p.kind); if (!byKind.has(k)) byKind.set(k, []); byKind.get(k).push(p); }
  const circles = Array.from({ length: n }, (_, i) => ({ id: `${prefix}i${i + 1}`, stream: STREAM.INVITED, seats: [], kinds: new Set() }));
  // Deal kinds largest-first; each person goes to the open circle that lacks their kind and has fewest seats.
  const order = [...byKind.entries()].sort((a, b) => b[1].length - a[1].length);
  let cursor = 0;
  for (const [kind, list] of order) for (const p of list) {
    let best = -1;
    for (let t = 0; t < n; t++) {
      const c = circles[(cursor + t) % n];
      if (c.seats.length >= 4) continue;
      if (best < 0) best = (cursor + t) % n;
      if (!c.kinds.has(kind)) { best = (cursor + t) % n; break; }
    }
    if (best < 0) break;
    circles[best].seats.push(p); circles[best].kinds.add(kind); cursor = (best + 1) % n;
  }
  const pool = shuffle(everyday, rand).sort((a, b) => (lastSeated.get(a.id) ?? -1) - (lastSeated.get(b.id) ?? -1));
  circles.forEach((c, i) => { const you = pool[i] || null; c.seats.unshift(you ? { ...you, seat: 'you' } : null); while (c.seats.length < 5) c.seats.push(null); delete c.kinds; });
  return circles;
}

// ---------- outcomes ----------
/** One circle's outcome for one idea. Empty or silent seats are simply "not yet". */
export function outcome(yes, { alreadyCarried = false } = {}) {
  if (yes >= FORWARD) return OUTCOME.ADVANCE;
  if (yes === CARRY && !alreadyCarried) return OUTCOME.IMPROVE; // kept alive once
  return OUTCOME.NOT_YET;
}
/** Every circle hands back three things. A "not yet" needs a reason. */
export function circleReturn({ backedId = null, improvement = '', concern = '', notYetReasons = {} } = {}) {
  return { backed: backedId, improvement: String(improvement).slice(0, 2000), concern: String(concern).slice(0, 2000), reasons: notYetReasons };
}

// ---------- cards: blind, popularity hidden ----------
/** What a circle sees: the text in the reader's language, a version number and nothing else. No author,
 *  organisation, country, stream, share, rank or count while judging. Credit is restored after week 33. */
export function blindCard(card, readerLang = 'en', translate = translateStub) {
  const t = translate(card.body, card.lang || 'en', readerLang);
  return { ref: card.id, version: card.version || 1, text: t.text, translated: t.translated, original_lang: card.lang || 'en' };
}
/** Translation hook. Real provider: set CIRCLES_TRANSLATE_PROVIDER and wire it here. Until then this stub
 *  returns the original text marked untranslated (the room page already offers on-device translation). */
export function translateStub(text, from, to) {
  if (!process.env.CIRCLES_TRANSLATE_PROVIDER || from === to) return { text, translated: false, provider: null };
  return { text, translated: false, provider: 'stub' };
}

// ---------- ranking ----------
export const breadthOf = c => SEAT_KINDS.filter(s => ((c.seat_back || {})[s] || 0) > 0).length;
/** Cautious ranking: ideas need at least minCircles hearings; breadth (all five kinds backing) first,
 *  then Wilson lower bound of the share of circles backing, then more circles examined, then older id.
 *  In a renewal week only the last `window` weeks of hearings count, so leaders must earn it again. */
export function rank(cards, { minCircles = relayCfg().minCircles, week = 0, window = 0, needBreadth = true, stream = STREAM.INVITED } = {}) {
  return cards.filter(c => c.status !== 'withdrawn').map(c => {
    let t = statsOf(c, stream);
    if (window && c.hist) { const r = c.hist.filter(h => h.s === stream && h.week > week - window); t = { examined: r.length, backed: r.filter(h => h.o === OUTCOME.ADVANCE).length }; }
    return { ...c, _t: t, fair: fairShare(t), share: shareOf(t), breadth: breadthOf(c) };
  }).filter(c => c._t.examined >= minCircles)
    .sort((a, b) => (needBreadth ? (Number(b.breadth >= 5) - Number(a.breadth >= 5)) : 0) || (b.fair - a.fair) || (b._t.examined - a._t.examined) || (String(a.id) < String(b.id) ? -1 : 1));
}

// ---------- promotion: open -> invited ----------
/** An open idea moves up only when, across OPEN hearings: at least promoteMin different open circles
 *  advanced it; the cautious share is at least promoteFair; and its backers came from at least
 *  promoteCountries countries. One circle can count once per idea. That stops one fortunate circle, and
 *  stops a crowd of accounts (bots or a brigade) pushing an idea up by sheer numbers. */
export function promotable(card, c = relayCfg()) {
  const o = card.open || { examined: 0, backed: 0, circles: new Set(), countries: new Set() };
  const circles = o.circles instanceof Set ? o.circles.size : (o.circles || []).length;
  const countries = o.countries instanceof Set ? o.countries.size : (o.countries || []).length;
  return !card.promoted && o.examined >= c.minCircles && circles >= c.promoteMin && countries >= c.promoteCountries && fairShare(o) >= c.promoteFair;
}
export function promote(openCards, week, c = relayCfg()) {
  const ready = openCards.filter(x => promotable(x, c)).sort((a, b) => fairShare(b.open) - fairShare(a.open)).slice(0, c.promoteMax);
  for (const x of ready) { x.promoted = week; }
  return ready;
}

// ---------- the weekly five cards ----------
/** 3 leaders + 1 new challenger + 1 overlooked/minority idea, never an idea the circle's own people wrote.
 *  Invited circles: the challenger slot goes first to the strongest newly promoted open idea.
 *  Renewal week: 2 leaders + 1 stalled ("improve") idea brought back + challenger + overlooked.
 *  Order is shuffled per circle so a leader cannot be spotted by position. */
/** Lists shared by every circle in one week (computed once): leaders, challengers, overlooked, stalled.
 *  Challengers: every new idea gets a first hearing; an idea that keeps winning support keeps getting
 *  fresh circles until it has 2 x minCircles hearings (so a late idea can prove itself quickly). */
export const statsOf = (x, stream) => stream === STREAM.OPEN ? { examined: x.open?.examined || 0, backed: x.open?.backed || 0 } : { examined: x.examined || 0, backed: x.backed || 0 };
export function weekLists(pool, ranked, { promotedNew = [], stream = STREAM.INVITED, cfg = relayCfg() } = {}) {
  const seen = x => statsOf(x, stream).examined, adv = x => statsOf(x, stream).backed;
  const top = new Set(ranked.slice(0, 20).map(x => x.id));
  const fresh = [...promotedNew, ...pool.filter(x => seen(x) < 2 * cfg.minCircles && (seen(x) === 0 || adv(x) / seen(x) >= 0.5))
    .sort((a, b) => (seen(a) === 0 ? 0 : 1) - (seen(b) === 0 ? 0 : 1) || seen(a) - seen(b) || b.first_week - a.first_week)];
  const over = pool.filter(x => !top.has(x.id) && seen(x) >= 1 && (x.minority || x.lastOutcome === OUTCOME.IMPROVE || adv(x) > 0));
  const stalled = pool.filter(x => x.lastOutcome === OUTCOME.IMPROVE && !top.has(x.id));
  return { ranked, fresh, over, stalled };
}
/** 3 leaders + 1 new challenger + 1 overlooked/minority idea, never an idea the circle's own people wrote.
 *  Invited circles: the challenger slot goes first to the strongest newly promoted open ideas.
 *  Renewal week: 2 leaders + 1 stalled ("improve") idea brought back + challenger + overlooked.
 *  Order is shuffled per circle so a leader cannot be spotted by position. */
export function fiveCards(lists, { avoid = new Set(), week = 1, rand = Math.random, cfg = relayCfg(), slot = 0 } = {}) {
  const { ranked, fresh, over, stalled } = lists;
  const pick = [], has = new Set();
  const take = x => { if (x && !avoid.has(x.id) && !has.has(x.id)) { pick.push(x); has.add(x.id); return true; } return false; };
  const renewal = isRenewalWeek(week, cfg);
  const nLead = renewal ? 2 : 3;
  for (const x of ranked) { if (pick.length >= nLead) break; take(x); }
  if (renewal && stalled.length) for (let i = 0; i < Math.min(5, stalled.length); i++) if (take(stalled[(slot + i) % stalled.length])) break;
  for (let i = 0; i < Math.min(50, fresh.length); i++) if (take(fresh[(slot + i) % fresh.length])) break;
  for (let i = 0; i < Math.min(5, over.length); i++) if (take(over[Math.floor(rand() * over.length)])) break;
  for (const x of fresh) { if (pick.length >= 5) break; take(x); }
  for (const x of ranked) { if (pick.length >= 5) break; take(x); }
  return shuffle(pick, rand).slice(0, 5);
}

// ---------- hearings ----------
/** Apply one circle's hearing of one idea (pure, returns a new card). seatsYes = seat kinds of yes voters. */
export function hear(card, { circleId, stream, seatsYes = [], countriesYes = [], week, alreadyCarried = false }) {
  const yes = seatsYes.length, o = outcome(yes, { alreadyCarried });
  const next = { ...card, examined: (card.examined || 0) + (stream === STREAM.INVITED ? 1 : 0), backed: (card.backed || 0) + (stream === STREAM.INVITED && o === OUTCOME.ADVANCE ? 1 : 0),
    seat_back: { ...(card.seat_back || {}) }, lastOutcome: o, hist: [...(card.hist || []), { week, o, s: stream }] };
  if (stream === STREAM.INVITED) for (const s of seatsYes) if (s) next.seat_back[s] = (next.seat_back[s] || 0) + 1;
  if (stream === STREAM.OPEN) {
    const prev = card.open || { examined: 0, backed: 0, circles: new Set(), countries: new Set() };
    const op = { examined: prev.examined + 1, backed: prev.backed + (o === OUTCOME.ADVANCE ? 1 : 0), circles: new Set(prev.circles), countries: new Set(prev.countries) };
    if (o === OUTCOME.ADVANCE) { op.circles.add(circleId); for (const c of countriesYes) if (c) op.countries.add(c); }
    next.open = op;
  }
  return { card: next, outcome: o, yes };
}

// ---------- the end: 5 to 7 pathways ----------
/** Group the ranked ideas into 5-7 pathways by theme (each theme's strongest idea leads, others attach).
 *  If fewer than 5 themes exist, the next strongest ideas lead their own pathway. Never one winner. */
export function pathways(ranked, { min = 5, max = 7 } = {}) {
  const out = [], seen = new Set();
  for (const x of ranked) { const th = x.theme || `idea-${x.id}`; if (seen.has(th)) continue; seen.add(th); out.push({ theme: th, lead: x, related: ranked.filter(y => y !== x && (y.theme || `idea-${y.id}`) === th).slice(0, 5) }); if (out.length >= max) break; }
  return out.length >= min ? out : out.concat(ranked.filter(x => !out.some(p => p.lead === x)).slice(0, min - out.length).map(x => ({ theme: `idea-${x.id}`, lead: x, related: [] })));
}

/** Published at week 33 only: per-idea history and totals. Never any one circle's votes or words. */
export function publicHistory(card) {
  return { id: card.id, version: card.version || 1, parent: card.parent_id || null, text: card.body, examined: card.examined || 0, backed: card.backed || 0,
    open_examined: card.open?.examined || 0, open_backed: card.open?.backed || 0, promoted_week: card.promoted || null, breadth: breadthOf(card), concerns: card.concerns || [] };
}

/** Schema additions, applied only when the relay is switched on (never in this preview). */
export const RELAY_SCHEMA = [
  `ALTER TABLE cx_circles ADD COLUMN IF NOT EXISTS stream TEXT NOT NULL DEFAULT 'invited'`,
  `ALTER TABLE cx_cards ADD COLUMN IF NOT EXISTS stream TEXT NOT NULL DEFAULT 'invited'`,
  `ALTER TABLE cx_cards ADD COLUMN IF NOT EXISTS lang TEXT NOT NULL DEFAULT 'en'`,
  `ALTER TABLE cx_cards ADD COLUMN IF NOT EXISTS version INT NOT NULL DEFAULT 1`,
  `ALTER TABLE cx_cards ADD COLUMN IF NOT EXISTS theme TEXT`,
  `ALTER TABLE cx_cards ADD COLUMN IF NOT EXISTS promoted_week INT`,
  `ALTER TABLE cx_cards ADD COLUMN IF NOT EXISTS open_examined INT NOT NULL DEFAULT 0`,
  `ALTER TABLE cx_cards ADD COLUMN IF NOT EXISTS open_backed INT NOT NULL DEFAULT 0`,
  `ALTER TABLE cx_cards ADD COLUMN IF NOT EXISTS open_circles INT NOT NULL DEFAULT 0`,
  `ALTER TABLE cx_cards ADD COLUMN IF NOT EXISTS open_countries TEXT[] NOT NULL DEFAULT '{}'`,
  `CREATE TABLE IF NOT EXISTS cx_returns(circle_id INT PRIMARY KEY REFERENCES cx_circles(id) ON DELETE CASCADE, backed_card INT, improvement TEXT, concern TEXT, reasons JSONB NOT NULL DEFAULT '{}'::jsonb, created_at TIMESTAMPTZ NOT NULL DEFAULT now())`
];
