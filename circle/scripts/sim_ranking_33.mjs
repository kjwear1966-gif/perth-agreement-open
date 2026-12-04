// 33-week simulation: ranking for oxygen vs the current Yes/No ranking (pure, no database, no email).
// Latent true quality per idea, noisy voters, hard cases. Run: node scripts/sim_ranking_33.mjs [--quick] [--json out.json]
const argv = process.argv.slice(2);
const QUICK = argv.includes('--quick');
const WEEKS = 33;

function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const gauss = r => { let u = 0; while (!u) u = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * r()); };
function invNorm(p) { const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239], b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572], c = [-7.784894002430293e-3, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783], d = [7.784695709041462e-3, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
  const q = Math.sqrt(-2 * Math.log(1 - p)); return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
const majorityOf = n => Math.floor(n / 2) + 1;
const PTS = [3, 2, 1];
const fairPer = n => (n >= 3 ? 6 / n : n === 2 ? 2.5 : 3); // expected points per ranker for one card in a set of n

// Wilson lower bound, as in rise.js fairShare
function wilson(b, n, z = 1.96) { if (!n) return 0; const p = b / n, z2 = z * z; return (p + z2 / (2 * n) - z * Math.sqrt((p * (1 - p) + z2 / (4 * n)) / n)) / (1 + z2 / n); }

/** One 33-week run. cfg: { bubbles, design: 'yesno'|'share'|'ratio', mix: 'A'|'B'|'B20', K, sizes, manip, seed, fixForward } */
export function run(cfg) {
  const r = rng(cfg.seed);
  const cards = []; const special = {};
  let tot = { P: 0, R: 0, F: 0 };
  const sizes = cfg.sizes || [[5, 0.6], [4, 0.25], [3, 0.15]];
  const pickSize = () => { let x = r(), a = 0; for (const [s, p] of sizes) { a += p; if (x < a) return s; } return sizes[0][0]; };
  const NOISE = 1.0, YES = 0.3;
  const add = (week, q, extra = {}) => { const c = { id: cards.length, week, q, pol: 0, dup: null, P: 0, R: 0, F: 0, shown: 0, examined: 0, backed: 0, ...extra }; cards.push(c); return c; };
  const util = (c, v) => c.q + c.pol * v.camp + (c.dup !== null ? v.dupNoise[c.dup] : gauss(r) * NOISE);
  const score = c => {
    const K = cfg.K;
    if (cfg.design === 'yesno') return c.examined >= 5 ? wilson(c.backed, c.examined) : -1;
    if (cfg.design === 'share') { const m = tot.R ? tot.P / (3 * tot.R) : 0.4; const d = 3 * c.R + 3 * K; return d ? (c.P + m * 3 * K) / d : -1; }
    const fb = tot.R ? tot.F / tot.R : 1.2; const d = c.F + K * fb; return d ? (c.P + K * fb) / d : -1; // ratio: 1 = fair share
  };
  const qTop = invNorm(1 - 3 / (1.3 * 33 * cfg.bubbles)) + 0.4; // about the true top 3 at this scale
  const member = () => ({ camp: r() < 0.5 ? -1 : 1, manip: r() < (cfg.manip || 0), dupNoise: [gauss(r) * NOISE] });
  for (let week = 1; week <= WEEKS; week++) {
    // ---- the draw: handed-in sets for this week's bubbles ----
    const B = cfg.bubbles;
    const live = cards; // nothing is deleted
    let sets = Array.from({ length: B }, () => []);
    if (live.length) {
      const opt = c => score(c) + (cfg.mix === 'U' ? 0.35 / Math.sqrt(c.R + 1) : 0);
      const sc = live.map(c => [c, opt(c)]).filter(x => x[1] >= 0).sort((a, b) => b[1] - a[1] || a[0].id - b[0].id);
      const L = cfg.mix === 'A' ? 3 : 2, pool = (cfg.mix === 'W' || cfg.mix === 'U') ? Math.max(5, Math.round(B * L / (cfg.perLeader || 10))) : L;
      const leaders = sc.slice(0, pool).map(x => x[0]);
      const leastQ = (cfg.design === 'yesno' || cfg.mix === 'A')
        ? live.filter(c => c.backed > 0 && (cfg.design === 'yesno' ? c.examined < 5 : c.shown < 5)).sort((a, b) => (cfg.design === 'yesno' ? a.examined - b.examined : a.shown - b.shown) || b.week - a.week || b.id - a.id)
        : live.slice().sort((a, b) => a.shown - b.shown || b.week - a.week || b.id - a.id);
      let k = 0;
      for (let i = 0; i < B; i++) {
        const s = [];
        for (let j = 0; j < L && j < leaders.length; j++) s.push(leaders[(i * L + j) % leaders.length]);
        const fair = 2; let added = 0, tries = 0;
        while (leastQ.length && added < fair && tries < leastQ.length) { const c = leastQ[k % leastQ.length]; k++; tries++; if (!s.includes(c)) { s.push(c); added++; } }
        if (cfg.mix !== 'A') for (let t = 0; t < 10 && s.length < L + 3 && live.length > s.length; t++) { const c = live[Math.floor(r() * live.length)]; if (!s.includes(c)) s.push(c); }
        sets[i] = s;
      }
    }
    // ---- injected hard cases enter as their bubble's own ideas ----
    const inject = [];
    if (week === 3) { special.boost = add(3, 0.0, { backed: 1 }); special.rival = add(3, qTop, { backed: 1 }); }
    if (week === 4) { special.polar = []; special.ctrl = []; for (let i = 0; i < 8; i++) { special.polar.push(add(4, qTop - 0.6, { pol: 2.5, backed: 1 })); special.ctrl.push(add(4, qTop - 0.6, { backed: 1 })); } }
    if (week === 8) { special.dups = []; for (let i = 0; i < 4; i++) special.dups.push(add(8, qTop, { dup: 0, backed: 1 })); }
    if (week === 25) special.late25 = add(25, qTop + 0.2, { backed: 1 });
    if (week === 30) special.late30 = add(30, qTop + 0.2, { backed: 1 });
    // ---- each bubble: rank (or vote on) handed-in cards; own ideas by majority ----
    for (let i = 0; i < B; i++) {
      const n = pickSize(); const ms = Array.from({ length: n }, member);
      const quiet = r() < 0.1; const set = sets[i];
      if (!quiet && set.length) {
        const fp = fairPer(set.length);
        for (const c of set) c.shown++;
        if (cfg.design === 'yesno') {
          for (const c of set) { let yes = 0; for (const v of ms) { if (r() > 0.85) continue; let y = util(c, v) > YES; if (v.manip) y = c === special.boost ? true : c === special.rival ? false : y; if (y) yes++; } c.examined++; if (yes >= (cfg.fixForward === false ? 3 : majorityOf(n))) c.backed++; }
        } else {
          for (const v of ms) {
            if (r() > 0.85) continue; // not everyone ranks
            let order = set.map(c => [c, util(c, v)]);
            if (v.manip) order = order.map(([c, u]) => [c, c === special.boost ? 99 : c === special.rival ? -99 : u]);
            order.sort((a, b) => b[1] - a[1]);
            order.forEach(([c], j) => { const p = PTS[j] || 0; c.P += p; tot.P += p; });
            for (const c of set) { c.R++; c.F += fp; tot.F += fp; tot.R++; }
          }
        }
      }
      // own ideas: each member offers one with prob 0.7; majority entry (author says yes)
      for (let a = 0; a < n; a++) {
        if (r() > 0.7) continue;
        const q = gauss(r); let yes = 1; const tmp = { q, pol: 0, dup: null };
        for (let b = 0; b < n; b++) if (b !== a && r() < 0.85 && util(tmp, ms[b]) > YES) yes++;
        if (yes >= majorityOf(n)) add(week, q, { backed: 1 });
      }
    }
  }
  // ---- measures ----
  const sc = cards.map(c => [c, score(c)]).sort((a, b) => b[1] - a[1] || a[0].id - b[0].id);
  const rankOf = new Map(sc.map(([c], i) => [c, i + 1]));
  const truth = cards.slice().sort((a, b) => b.q - a.q || a.id - b.id);
  const overlap = N => { const t = new Set(truth.slice(0, N)); return sc.slice(0, N).filter(([c]) => t.has(c)).length / N; };
  const tau = (() => { const T = truth.slice(0, 50); let con = 0, dis = 0; for (let i = 0; i < T.length; i++) for (let j = i + 1; j < T.length; j++) { const a = Math.sign(T[i].q - T[j].q), b = Math.sign(rankOf.get(T[j]) - rankOf.get(T[i])); if (a * b > 0) con++; else if (a * b < 0) dis++; } return (con - dis) / (con + dis || 1); })();
  const old = cards.filter(c => c.week <= 28);
  const sorted = old.map(c => c.shown).sort((a, b) => a - b);
  const gini = (() => { const n = sorted.length, s = sorted.reduce((a, b) => a + b, 0); if (!s) return 0; let g = 0; sorted.forEach((x, i) => { g += (2 * (i + 1) - n - 1) * x; }); return g / (n * s); })();
  const meanRank = arr => arr.reduce((a, c) => a + rankOf.get(c), 0) / arr.length;
  const top20 = new Set(sc.slice(0, 20).map(x => x[0]));
  if (cfg.debug) console.log(sc.slice(0, 12).map(([c, v]) => `${c.id} w${c.week} q${c.q.toFixed(2)} s${v.toFixed(3)} shown${c.shown} R${c.R} P${c.P}`).join('\n'));
  return {
    cards: cards.length, top10: overlap(10), top20: overlap(20), tau,
    late25: rankOf.get(special.late25), late30: rankOf.get(special.late30),
    boost: rankOf.get(special.boost), rival: rankOf.get(special.rival),
    dupsTop20: special.dups.filter(c => top20.has(c)).length, dupBest: Math.min(...special.dups.map(c => rankOf.get(c))),
    polar: meanRank(special.polar), ctrl: meanRank(special.ctrl),
    late25true: truth.indexOf(special.late25) + 1, late25in20: +(rankOf.get(special.late25) <= 20), late30in20: +(rankOf.get(special.late30) <= 20), rivalIn20: +(rankOf.get(special.rival) <= 20), boostIn20: +(rankOf.get(special.boost) <= 20),
    seen3: old.filter(c => c.shown >= 3).length / old.length, gini,
    minShownTrueTop20: Math.min(...truth.slice(0, 20).map(c => c.shown))
  };
}

const avg = rs => { const o = {}; for (const k of Object.keys(rs[0])) o[k] = rs.reduce((a, x) => a + x[k], 0) / rs.length; return o; };
const med = (rs, k) => { const v = rs.map(x => x[k]).sort((a, b) => a - b); return v[Math.floor(v.length / 2)]; };
if (import.meta.url === `file://${process.argv[1]}`) {
  const scales = QUICK ? [20, 200] : [20, 200, 2000];
  const seedsFor = b => (QUICK ? [1, 2] : b >= 2000 ? [1, 2, 3] : [1, 2, 3, 4, 5, 6]);
  const designs = [
    { name: 'Today: Yes/No, Wilson, 3 leaders + 2 fair', design: 'yesno', mix: 'A', K: 0 },
    { name: 'Rank 3-2-1, K=5, A: 3 leaders + 2 least-seen', design: 'share', mix: 'A', K: 5 },
    { name: 'Rank 3-2-1, K=5, B: 2 leaders + 2 least + 1 random', design: 'share', mix: 'B', K: 5 },
    ...[0, 5, 10].map(K => ({ name: `Rank 3-2-1, K=${K}, W: wide leader pool`, design: 'share', mix: 'W', K })),
    ...[0, 3, 5, 10, 25].map(K => ({ name: `Rank 3-2-1, K=${K}, U: wide pool, unsure ideas looked at more`, design: 'share', mix: 'U', K })),
    { name: 'Rank ratio-to-chance, K=5, U', design: 'ratio', mix: 'U', K: 5 }
  ];
  const cases = [['honest', 0, null], ['manip10', 0.1, null], ['manip20', 0.2, null], ['tiny3', 0, [[3, 1]]]];
  const out = [];
  for (const bubbles of scales) for (const d of designs) for (const [cname, manip, sizes] of cases) {
    const runs = seedsFor(bubbles).map(seed => run({ ...d, bubbles, manip, sizes, seed: seed * 7919 + bubbles }));
    const a = avg(runs); a.late25med = med(runs, 'late25'); a.late30med = med(runs, 'late30'); a.rivalMed = med(runs, 'rival'); a.boostMed = med(runs, 'boost');
    out.push({ bubbles, name: d.name, design: d.design, mix: d.mix, K: d.K, case: cname, seeds: runs.length, ...a });
    console.log([String(bubbles).padStart(4), d.name.padEnd(44), cname.padEnd(8), 'top10', a.top10.toFixed(2), 'top20', a.top20.toFixed(2), 'tau', a.tau.toFixed(2), 'late25 in20', a.late25in20.toFixed(2), 'med', a.late25med, '(true', a.late25true.toFixed(1) + ')', 'late30 in20', a.late30in20.toFixed(2), 'med', a.late30med, 'rival', a.rivalMed, 'boost', a.boostMed, 'dupsT20', a.dupsTop20.toFixed(1), 'polar', a.polar.toFixed(0), 'ctrl', a.ctrl.toFixed(0), 'seen3', a.seen3.toFixed(2), 'gini', a.gini.toFixed(2), 'cards', a.cards.toFixed(0)].join(' '));
  }
  const j = argv.indexOf('--json'); if (j >= 0) (await import('node:fs')).writeFileSync(argv[j + 1], JSON.stringify(out, null, 1));
}
