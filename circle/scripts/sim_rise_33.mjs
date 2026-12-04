// 33-week simulation of how the best ideas rise, using the shipped rules in lib/circles/rise.js
// (ranking for oxygen, 23 Nov 2026). Pure, no database, no email.
// Shows: (1) an early leader that loses support falls; (2) a strong idea first offered in week 25 still reaches
// the top 3 by week 33; (3) many ideas rise, not one; (4) an idea no majority backed is never handed on.
// Run: node scripts/sim_rise_33.mjs [--json]
import assert from 'node:assert/strict';
import { planWeek, applyHearing, applyRanking, rankingOf, rankShare, rankCards } from '../lib/circles/rise.js';

let seed = 20261123;
const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
const gauss = () => { let u = 0; while (!u) u = rand(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rand()); };
const BUBBLES = 120, WEEKS = 33, SIZE = 5;
let nextId = 1; const cards = new Map(); const quality = new Map();
const add = (week, qfn, label) => { const c = { id: nextId++, first_week: week, examined: 0, backed: 0, seat_back: {}, status: 'active', points: 0, even: 0, rankings: 0, label }; cards.set(c.id, c); quality.set(c.id, qfn); return c; };
const entry = (c, week, force) => { // the bubble's own Yes / No: a majority backs it
  let yes = 0; for (let m = 0; m < SIZE; m++) if (quality.get(c.id)(week) + gauss() > 0.3) yes++;
  const r = applyHearing(c, { yesSeats: Array(force ? SIZE : yes).fill('you'), need: Math.floor(SIZE / 2) + 1 }); cards.set(c.id, r.card);
};
const EARLY = add(1, w => (w <= 8 ? 2.2 : -0.5), 'early leader (loses support after week 8)');
const STEADY = [add(1, () => 1.6, 'steady A'), add(2, () => 1.5, 'steady B'), add(3, () => 1.4, 'steady C')];
let LATE = null;
const log = [];
for (let week = 1; week <= WEEKS; week++) {
  if (week === 25) LATE = add(25, () => 2.6, 'strong idea first offered in week 25');
  const ids = Array.from({ length: BUBBLES }, (_, i) => week * 1000 + i);
  const { plan } = planWeek([...cards.values()], ids, { rand });
  for (const cid of ids) {
    const set = plan.get(cid);
    const picks = [];
    for (let m = 0; m < SIZE; m++) {
      if (rand() > 0.85) continue;
      set.map(id => [id, quality.get(id)(week) + gauss()]).sort((a, b) => b[1] - a[1]).slice(0, 3).forEach(([id], j) => picks.push({ member_id: m, post_id: id, rank: j + 1 }));
    }
    const R = rankingOf(set, picks);
    for (const id of set) cards.set(id, applyRanking(cards.get(id), rankShare(R, id)));
    const own = add(week, (qq => () => qq)(gauss() * 0.8)); entry(own, week);
  }
  for (const c of [EARLY, ...STEADY, LATE]) if (c && c.first_week === week) entry(cards.get(c.id), week, true);
  const ranked = rankCards([...cards.values()]);
  const pos = c => ranked.find(x => x.id === c.id)?.rank ?? null;
  log.push({ week, top3: ranked.slice(0, 3).map(c => c.label || `idea ${c.id}`), early: pos(EARLY), late: LATE ? pos(LATE) : null, ideas: cards.size });
}
const at = w => log[w - 1];
if (process.argv.includes('--json')) console.log(JSON.stringify(log, null, 1));
else for (const l of log) console.log(`week ${String(l.week).padStart(2)}  early leader rank ${String(l.early ?? '-').padStart(4)}  week-25 idea rank ${String(l.late ?? '-').padStart(4)}  top: ${l.top3.join(' | ')}`);
const final = rankCards([...cards.values()]);
const lateFinal = final.find(c => c.id === LATE.id), earlyFinal = final.find(c => c.id === EARLY.id);
const peak = Math.min(...log.slice(0, 8).map(l => l.early));
assert.ok(peak <= 3, 'early leader is in the top three by week 8');
assert.ok(earlyFinal.rank > 20, 'early leader that lost support has fallen out of the top 20 by week 33');
assert.ok(lateFinal.rank <= 3, 'the week-25 idea reaches the top three');
assert.ok(final.slice(0, 20).every(c => c.rankings >= 10), 'every top-20 idea was ranked by at least 10 people');
assert.ok(final.slice(0, 20).map(c => c.first_week).some(w => w > 10), 'later ideas are in the top 20 too: many ideas rise');
assert.ok(![...cards.values()].some(c => c.backed === 0 && c.rankings > 0), 'an idea no majority backed is never handed on');
console.log(`\nSIM PASS: week-25 idea finishes #${lateFinal.rank} (score ${lateFinal.score.toFixed(2)}, ranked by ${lateFinal.rankings} people); early leader peaked at #${peak} and finishes #${earlyFinal.rank}. ${cards.size} ideas over ${WEEKS} weeks, ${BUBBLES} bubbles a week.`);
