// 33-week simulation of the idea-development relay (pure; no database, no email; engine stays off).
// Open circles: 5,000 honest people in 120 countries + an 800-account bot brigade pushing one weak idea.
// Invited circles: 1,500 institutions (mixed kinds), ~60% available each week, 15% empty seats.
// Checks: (1) a strong idea first offered in an OPEN circle in week 22 reaches the final pathways;
// (2) early favourites do not lock in (an early leader that loses support falls; later ideas share the top);
// (3) the brigade fails (its idea is never promoted and never ranks); (4) one lucky circle never promotes.
// Run: node scripts/sim_relay_33.mjs [--json]
import assert from 'node:assert/strict';
import * as RL from '../lib/circles/relay.js';
const rand = RL.seeded(20261120);
const cfg = RL.relayCfg({ CIRCLES_ENGINE: 'off' });
const WEEKS = 33;
// ---- people ----
const countries = Array.from({ length: 120 }, (_, i) => `C${i}`);
const honest = Array.from({ length: 5000 }, (_, i) => ({ id: `p${i}`, kind: 'individual', country: countries[Math.floor(rand() * 120)], bot: false }));
const bots = Array.from({ length: 800 }, (_, i) => ({ id: `b${i}`, kind: 'individual', country: countries[Math.floor(rand() * 120)], bot: true }));
const KINDS = [['nation', 190], ['student', 400], ['university', 300], ['faith', 60], ['company', 450], ['other', 100]];
const insts = KINDS.flatMap(([k, n]) => Array.from({ length: n }, (_, i) => ({ id: `${k}${i}`, kind: k, country: countries[Math.floor(rand() * 120)] })));
// ---- ideas ----
let nid = 1; const cards = new Map(); const Q = new Map();
const add = (week, q, label, extra = {}) => { const c = { id: nid++, first_week: week, examined: 0, backed: 0, seat_back: {}, status: 'active', label, theme: extra.theme || `t${Math.floor(rand() * 12)}`, ...extra }; cards.set(c.id, c); Q.set(c.id, q); return c; };
const EARLY_FALL = add(1, w => (w <= 8 ? 0.9 : 0.2), 'early leader that loses support after week 8', { theme: 'early-fall' });
const EARLY_GOOD = add(1, () => 0.6, 'early favourite (good, not best)', { theme: 'early-good' });
const BRIGADE = add(1, () => 0.05, 'weak idea pushed by an 800-account brigade', { theme: 'brigade' });
const LUCKY = add(2, () => 0.15, 'weak idea that gets one lucky 5-of-5 circle', { theme: 'lucky' });
let LATE = null;
const yesOf = (seats, card, week) => {
  const q = Q.get(card.id)(week); const ys = [], cs = [];
  for (const p of seats) {
    if (!p) continue; // empty seat: "not yet"
    const y = p.bot ? card.id === BRIGADE.id : rand() < q;
    if (y) { ys.push(RL.kindToSeat(p.seat === 'you' ? 'you' : p.kind)); cs.push(p.country); }
  }
  return { ys, cs };
};
const apply = (card, circle, week) => {
  const { ys, cs } = yesOf(circle.seats, card, week);
  const { card: next } = RL.hear(card, { circleId: circle.id, stream: circle.stream, seatsYes: ys, countriesYes: cs, week });
  cards.set(card.id, next);
};
const log = []; const lastSeated = new Map(); let promotedTotal = [];
for (let week = 1; week <= WEEKS; week++) {
  if (week === 22) LATE = add(22, () => 0.9, 'strong idea first offered in an OPEN circle in week 22', { theme: 'late-strong', origin: 'open' });
  // ---- OPEN circles (finish Wednesday) ----
  const avail = [...honest.filter(() => rand() < 0.6), ...bots];
  const open = RL.formOpenCircles(avail, { rand, prefix: `w${week}` });
  const all = [...cards.values()];
  const openPool = all.filter(c => !c.promoted);
  const openRanked = RL.rank(openPool, { stream: RL.STREAM.OPEN, needBreadth: false, minCircles: cfg.minCircles });
  const oLists = RL.weekLists(openPool, openRanked, { stream: RL.STREAM.OPEN, cfg });
  open.forEach((circle, i) => {
    const shown = RL.fiveCards(oLists, { week, rand, cfg, slot: i }).map(x => cards.get(x.id));
    for (const c of shown) apply(c, circle, week);
    if (circle.seats.some(p => p && p.bot)) apply(cards.get(BRIGADE.id), circle, week); // bots table their idea everywhere they sit
    if (rand() < 0.3) apply(add(week, (q => () => q)(0.1 + rand() * 0.5), null, { origin: 'open' }), circle, week);
  });
  if (week === 2) { const c = cards.get(LUCKY.id); const { card } = RL.hear(c, { circleId: 'lucky', stream: RL.STREAM.OPEN, seatsYes: ['you', 'you', 'you', 'you', 'you'], countriesYes: ['C1', 'C2', 'C3', 'C4', 'C5'], week }); cards.set(c.id, card); }
  if (week === 22) { const c = cards.get(LATE.id); apply(c, open[0], week); }
  // promotion (Thursday): open -> invited, only after several independent open circles
  const promotedNew = RL.promote([...cards.values()].filter(c => !c.promoted), week, cfg);
  promotedTotal = promotedTotal.concat(promotedNew.map(c => c.id));
  // ---- INVITED circles (next Friday-Thursday; cards include the strongest open ideas) ----
  const instAvail = insts.filter(() => rand() < 0.6).filter(() => rand() > 0.15); // 15% no-shows become empty seats
  const everyday = honest.concat(bots).filter(() => rand() < 0.5);
  const inv = RL.formInvitedCircles(instAvail, everyday, { rand, lastSeated, prefix: `w${week}` });
  inv.forEach(c => { if (c.seats[0]) lastSeated.set(c.seats[0].id, week); });
  const invPool = [...cards.values()].filter(c => c.origin !== 'open' || c.promoted);
  const window = RL.leaderWindow(week, cfg);
  const invRanked = RL.rank(invPool, { minCircles: cfg.minCircles, week, window });
  const iLists = RL.weekLists(invPool, invRanked, { promotedNew, stream: RL.STREAM.INVITED, cfg });
  inv.forEach((circle, i) => {
    const shown = RL.fiveCards(iLists, { week, rand, cfg, slot: i }).map(x => cards.get(x.id));
    for (const c of shown) apply(c, circle, week);
    if (rand() < 0.3) apply(add(week, (q => () => q)(0.1 + rand() * 0.5), null, { origin: 'invited' }), circle, week);
  });
  for (const c of [EARLY_FALL, EARLY_GOOD]) if (c.first_week === week) apply(cards.get(c.id), inv[0], week);
  const ranked = RL.rank([...cards.values()].filter(c => c.origin !== 'open' || c.promoted), { minCircles: cfg.minCircles, week, window: 2 * cfg.renewalEvery });
  const pos = c => { const r = ranked.findIndex(x => x.id === c.id); return r < 0 ? null : r + 1; };
  log.push({ week, open_circles: open.length, invited_circles: inv.length, empty_invited_seats: inv.reduce((n, c) => n + c.seats.filter(s => !s).length, 0), promoted: promotedNew.length,
    early_fall: pos(EARLY_FALL), early_good: pos(EARLY_GOOD), late: LATE ? pos(LATE) : null, brigade_promoted: !!cards.get(BRIGADE.id).promoted, ideas: cards.size });
}
const final = RL.rank([...cards.values()].filter(c => c.origin !== 'open' || c.promoted), { minCircles: cfg.minCircles, week: WEEKS, window: 2 * cfg.renewalEvery });
const paths = RL.pathways(final, { min: 5, max: 7 });
const json = process.argv.includes('--json');
if (json) console.log(JSON.stringify(log, null, 1));
else for (const l of log) console.log(`wk ${String(l.week).padStart(2)} open ${l.open_circles} invited ${l.invited_circles} (empty seats ${l.empty_invited_seats}) promoted ${String(l.promoted).padStart(2)} | early-fall #${l.early_fall ?? '-'} early-good #${l.early_good ?? '-'} late #${l.late ?? '-'} | brigade promoted: ${l.brigade_promoted}`);
const B = cards.get(BRIGADE.id), L = cards.get(LUCKY.id), LT = cards.get(LATE.id);
const leadIds = paths.map(p => p.lead.id);
console.log('\nPathways at week 33:'); for (const p of paths) console.log(` - ${p.theme}: lead idea ${p.lead.id}${p.lead.label ? ' (' + p.lead.label + ')' : ''}, first offered week ${p.lead.first_week}, backed by ${p.lead.backed} of ${p.lead.examined} invited circles, breadth ${p.lead.breadth}/5`);
console.log(`\nBrigade idea: open hearings ${B.open.examined}, open circles advancing it ${B.open.circles.size}, cautious share ${(Math.round(RL.statsOf(B, 'open').backed / B.open.examined * 1000) / 10)}% raw; promoted: ${!!B.promoted}`);
console.log(`Lucky idea: one 5-of-5 circle in week 2; promoted: ${!!L.promoted}; open circles advancing it ${L.open?.circles.size || 0}`);
if (process.env.DBG) console.log("LATE dbg", JSON.stringify({open: {e: LT.open?.examined, b: LT.open?.backed, c: LT.open?.circles?.size, k: LT.open?.countries?.size}, promoted: LT.promoted, hist: (LT.hist||[]).length}));
assert.ok(LT.promoted && LT.promoted <= 26, 'the week-22 open idea is promoted to the invited circles within a few weeks');
assert.ok(leadIds.includes(LT.id) && final.findIndex(x => x.id === LT.id) < 3, 'the week-22 open idea reaches the top three and leads a pathway at week 33');
assert.ok(log[7].early_fall !== null && log[7].early_fall <= 3, 'early leader is near the top at week 8');
assert.ok(final.findIndex(x => x.id === EARLY_FALL.id) > 10 || final.findIndex(x => x.id === EARLY_FALL.id) < 0, 'early leader that lost support has fallen well out of the top by week 33');
assert.ok(paths.some(p => p.lead.first_week > 10), 'early favourites do not lock in: later ideas lead pathways');
assert.ok(!B.promoted && !final.some(x => x.id === B.id && final.indexOf(x) < 50), 'the brigade fails: its idea is never promoted');
assert.ok(!L.promoted, 'one lucky circle never promotes an idea');
assert.ok(paths.length >= 5 && paths.length <= 7, '5 to 7 pathways, not one winner');
assert.ok(log.every(l => l.invited_circles > 0 && l.open_circles > 0), 'both streams ran every week, with empty seats allowed');
console.log(`\nSIM PASS: week-22 open idea promoted in week ${LT.promoted}, finishes #${final.findIndex(x => x.id === LT.id) + 1} (backed by ${LT.backed} of ${LT.examined} invited circles). Early leader finishes #${final.findIndex(x => x.id === EARLY_FALL.id) + 1 || 'unranked'}; early favourite #${final.findIndex(x => x.id === EARLY_GOOD.id) + 1 || 'unranked'}. Brigade idea never promoted. ${cards.size} ideas, ${log[0].open_circles}-${Math.max(...log.map(l => l.open_circles))} open and ~${log[0].invited_circles} invited circles a week.`);
