import fs from 'node:fs';
import { runSim, buildWorld, SCENARIOS, R, B, nrm } from './core.mjs';
import { metrics, scorers, fitBTPL, bootstrapPLLower, connectivity, separation, Phi, mean, spearman, establishedOf, plantedCard } from './analysis.mjs';
const seed = +process.argv[2], scnName = process.argv[3] || 'main', LITE = process.argv[4] === 'lite';
const scn = SCENARIOS[scnName]; const t0 = Date.now();
const out = { seed, scenario: scnName, variants: {}, extras: {} };
const worlds = {};
const worldFor = (key, o) => worlds[key] ||= buildWorld(seed, scn, o);

function summarise(run, label) {
  const m = metrics(run, R.scoreOf);
  const mo = run.opt.combineK ? metrics(run, R.scoreOf, { excludeAI: true }) : null;
  return { m, mo, stats: run.stats, nCards: run.cards.length, merges: run.mergeLog.length };
}
async function go(label, worldKey, worldOpt, runOpt, runSeed = 1, fullExtras = false) {
  const world = worldFor(worldKey, worldOpt);
  const run = await runSim(world, runSeed, runOpt);
  out.variants[label] = summarise(run, label);
  out.variants[label].cfg = { worldOpt, runOpt, runSeed };
  if (fullExtras) extras(label, run, world);
  return run;
}
function extras(label, run, world) {
  const E = {};
  E.sizeStats = run.sizeStats; E.weekly = run.weekly.map(w => ({ w: w.w, bubbles: w.bubbles, pool: w.pool, quiet: w.quiet, fwd: w.fwd, merges: w.merges, sizes: w.sizes }));
  E.attempts = world.attempts; E.lost = { n: run.lostIdeas.length, strong: run.lostIdeas.filter(x => x.q >= 2.2).length };
  // duplicate merge recall by kind (both posted)
  const byKey = new Map(run.cards.map(c => [c.idea.key, c])); const rec = {};
  for (const c of run.cards) { const k = c.idea.dupKind; if (!k) continue; const o = byKey.get(c.idea.orig); if (!o) continue; (rec[k] ||= { pairs: 0, merged: 0 }).pairs++; if (run.resolve(c).id === run.resolve(o).id) rec[k].merged++; }
  E.dupRecall = rec;
  const mergeReasons = {}; for (const m of run.mergeLog) mergeReasons[m.reason] = (mergeReasons[m.reason] || 0) + 1; E.mergeReasons = mergeReasons;
  // wrongly merged: merged pair where concepts differ
  let wrong = 0, total = 0; for (const c of run.cards) if (c.merged_into) { total++; if (run.byId.get(c.merged_into).idea.concept !== c.idea.concept && !(c.idea.bloc && run.byId.get(c.merged_into).idea.bloc)) wrong++; } E.wrongMerges = { wrong, total };
  // bonus size and settled-but-uncertain
  const est = establishedOf(run); const bon = est.map(c => B.bridgingBonus({ regions: c.regions, sectors: c.sectors, clusters: Object.keys(c.seat_back).filter(s => c.seat_back[s] > 0), cross_pairs: 0 }).bonus);
  E.bonus = { max: Math.max(0, ...bon), mean: mean(bon) };
  E.settledHighSigma = est.filter(c => c.ts_sigma > 5).length; E.nEst = est.length;
  // tie rooms
  E.tieShare = run.stats.tieSameRooms / Math.max(1, run.stats.ranksRooms); E.zeroTieShare = run.stats.tieZeroRooms / Math.max(1, run.stats.ranksRooms);
  // strong idea board position by age bucket
  const bd = R.boardsOf(run.cards).established; const buckets = { '1-8': [], '9-20': [], '21-30': [], '31-33': [] };
  const nb = bd.length;
  bd.forEach((c, i) => { if (c.idea.q >= 2.0 && !c.idea.ai) { const w = c.first_week; const b = w <= 8 ? '1-8' : w <= 20 ? '9-20' : w <= 30 ? '21-30' : '31-33'; buckets[b].push((i + 1) / nb); } });
  E.strongPctByAge = Object.fromEntries(Object.entries(buckets).map(([k, v]) => [k, { n: v.length, meanPct: mean(v) }]));
  // honest uncertainty: separation + calibration at checkpoints
  const sep = {}, pairs = [];
  for (const wk of [10, 20, 33]) {
    const snap = run.snaps[wk]; if (!snap || snap.length < 4) continue;
    sep[wk] = separation(snap);
    const top = snap.slice(0, 10);
    for (let i = 0; i < top.length; i++) for (let j = i + 1; j < top.length; j++) {
      const a = top[i], b = top[j]; if (a.concept === b.concept) continue;
      const p = Phi(Math.abs(a.mu - b.mu) / Math.sqrt(a.sigma ** 2 + b.sigma ** 2)); const hi = a.mu >= b.mu ? a : b, lo = a.mu >= b.mu ? b : a;
      pairs.push({ wk, p, correct: hi.q > lo.q ? 1 : (hi.q === lo.q ? 0.5 : 0), dq: Math.abs(a.q - b.q) });
    }
  }
  E.sep = sep; E.pairs = pairs;
  // band: size of the set not confidently below the 3rd place (95%)
  const bands = {}; for (const wk of [10, 20, 33]) { const s = run.snaps[wk]; if (!s || s.length < 4) continue; const t3 = s[2]; bands[wk] = s.filter((x, i) => i < 3 || Phi((t3.mu - x.mu) / Math.sqrt(t3.sigma ** 2 + x.sigma ** 2)) < 0.95).length; } E.band = bands;
  // connectivity
  E.connect = connectivity(run, est.map(c => c.id));
  // weeks until the top-3 settles
  let last = 0; const fin = JSON.stringify(run.boardLog[run.boardLog.length - 1].top.slice(0, 3)); run.boardLog.forEach(b => { if (JSON.stringify(b.top.slice(0, 3)) !== fin) last = b.w; }); E.top3SettledWeek = last + 1;
  // rooms per organic idea
  const eligible = run.cards.filter(c => c.backed > 0 && !c.merged_into && !c.idea.ai); E.roomsEligibleOrganic = mean(eligible.map(c => c.rooms));
  const estOrg = est.filter(c => !c.idea.ai); E.roomsEstOrganic = mean(estOrg.map(c => c.rooms));
  // child analysis
  const kids = run.cards.filter(c => c.idea.ai); E.children = { n: kids.length, passedGate: kids.filter(c => c.backed > 0).length, established: kids.filter(c => R.passesOf(c) >= 5 && !c.merged_into).length, rows: [] };
  const sc = new Map(); const all = R.boardsOf(run.cards).established; all.forEach((c, i) => sc.set(c.id, { s: R.scoreOf(c), rank: i + 1 }));
  for (const k of kids) { if (k.merged_into || R.passesOf(k) < 5) continue; const ps = k.parentIds.map(id => run.resolve(run.byId.get(id))).filter(Boolean); const best = Math.max(...ps.map(p => (sc.get(p.id) || { s: -99 }).s)); const ps_q = Math.max(...ps.map(p => p.idea.q)); E.children.rows.push({ syn: k.idea.syn, dq: k.idea.q - ps_q, boardDiff: sc.get(k.id).s - best, rank: sc.get(k.id).rank, aboveBoth: sc.get(k.id).s > best ? 1 : 0, trulyAbove: k.idea.q > ps_q ? 1 : 0, q: k.idea.q }); }
  E.childRooms2 = run.stats.childRooms2;
  out.extras[label] = E;
}
// aggregator comparison on a run
function aggregators(label, run) {
  const A = {}; const est = establishedOf(run);
  const bt = fitBTPL(run, 'BT'), pl = fitBTPL(run, 'PL');
  const boot = bootstrapPLLower(run, pl, 20, 0.2, seed);
  const S = scorers(run, {
    M4_bt: c => bt.theta[bt.idx.get(c.id)] ?? -99,
    M5_pl: c => pl.theta[pl.idx.get(c.id)] ?? -99,
    M6_pl_conservative: c => boot.lower[pl.idx.get(c.id)] ?? -99
  });
  for (const [k, f] of Object.entries(S)) A[k] = metrics(run, f);
  // connectivity-aware: PL restricted to largest connected component
  const conn = connectivity(run, est.map(c => c.id)); A.connect = conn;
  // posterior sd for top 10 of PL
  const top = est.map(c => ({ c, th: pl.theta[pl.idx.get(c.id)] })).sort((a, b) => b.th - a.th).slice(0, 10);
  A.pl_top_sd = mean(top.map(x => boot.sd[pl.idx.get(x.c.id)]));
  out.extras[label + '|agg'] = A;
}
const T = (k, v = true) => ({ [k]: v });
(async () => {
  if (LITE) {
    const base = await go('base', 'std', {}, {}, 1, true); aggregators('base', base);
    await go('baseB', 'std', {}, {}, 2);
    if (scnName === 'main') { await go('tieRandom', 'std', {}, T('tieRandom')); await go('trueRandomSeating', 'std', {}, T('trueRandomSeating')); await go('gate2', 'std', {}, T('gate2')); await go('combK3_zero', 'std', {}, { combineK: 3, combineMu: 0 }, 1, true); await go('combKprop_zero', 'std', {}, { combineK: 1, combineKprop: 0.12, combineMu: 0 }, 1, true); }
  } else if (scnName === 'main') {
    const base = await go('base', 'std', {}, {}, 1, true);
    aggregators('base', base);
    await go('baseB', 'std', {}, {}, 2, false);
    const noisy = await go('noisy', 'std', {}, { noiseSd: 2.0 }, 1, true); aggregators('noisy', noisy);
    await go('noisyB', 'std', {}, { noiseSd: 2.0 }, 2);
    await go('tieRandom', 'std', {}, T('tieRandom'));
    await go('trueRandomSeating', 'std', {}, T('trueRandomSeating'));
    await go('gate2', 'std', {}, T('gate2'), 1, true);
    await go('gate2_noisy', 'std', {}, { gate2: true, noiseSd: 2.0 });
    await go('seatingAvgPrior', 'std', {}, T('seatingAvgPrior'));
    await go('translation', 'std', {}, T('translation'));
    await go('secNone', 'secNone', { secondAcct: 'none' }, {});
    await go('secHard', 'secHard', { secondAcct: 'hard' }, {});
    await go('blocBig', 'blocBig', { blocN: 60 }, {});
    await go('blocHuge', 'blocHuge', { blocN: 200 }, {});
    await go('noBloc', 'noBloc', { noBloc: true }, {});
    await go('noBad', 'noBad', { noBad: true }, {});
    await go('combK3_neg', 'std', {}, { combineK: 3, combineMu: -0.5 }, 1, true);
    await go('combK3_zero', 'std', {}, { combineK: 3, combineMu: 0 }, 1, true);
    await go('combK3_pos', 'std', {}, { combineK: 3, combineMu: 0.5 }, 1, true);
    await go('combK10_zero', 'std', {}, { combineK: 10, combineMu: 0 }, 1, true);
    await go('combKprop_zero', 'std', {}, { combineK: 1, combineKprop: 0.12, combineMu: 0 }, 1, true);
  } else if (scnName === 'fat') {
    const base = await go('base', 'std', {}, {}, 1, true); aggregators('base', base);
    await go('baseB', 'std', {}, {}, 2);
    const noisy = await go('noisy', 'std', {}, { noiseSd: 2.0 }, 1, true); aggregators('noisy', noisy);
    await go('noisyB', 'std', {}, { noiseSd: 2.0 }, 2);
  } else if (scnName === 'small') {
    const base = await go('base', 'std', {}, {}, 1, true); aggregators('base', base);
    await go('baseB', 'std', {}, {}, 2);
    const noisy = await go('noisy', 'std', {}, { noiseSd: 2.0 }, 1, true); aggregators('noisy', noisy);
    await go('tieRandom', 'std', {}, T('tieRandom'));
    await go('trueRandomSeating', 'std', {}, T('trueRandomSeating'));
    await go('gate2', 'std', {}, T('gate2'), 1, true);
    await go('translation', 'std', {}, T('translation'));
    await go('combK3_zero', 'std', {}, { combineK: 3, combineMu: 0 }, 1, true);
    await go('combK3_neg', 'std', {}, { combineK: 3, combineMu: -0.5 }, 1, true);
    await go('combKprop_zero', 'std', {}, { combineK: 1, combineKprop: 0.12, combineMu: 0 }, 1, true);
  } else {
    const base = await go('base', 'std', {}, {}, 1, true); aggregators('base', base);
    await go('baseB', 'std', {}, {}, 2);
    await go('combKprop_zero', 'std', {}, { combineK: 1, combineKprop: 0.12, combineMu: 0 }, 1, true);
  }
  out.ms = Date.now() - t0; out.people = worlds.std.people.length;
  fs.writeFileSync(LITE ? `results_lite/${scnName}-${seed}.json` : `results/${scnName}-${seed}.json`, JSON.stringify(out));
  console.log('done', scnName, seed, out.ms, 'ms');
})().catch(e => { console.error(e); process.exit(1); });
