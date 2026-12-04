import fs from 'node:fs';
const load = (scn, dir = 'results') => fs.existsSync(dir) ? fs.readdirSync(dir).filter(f => f.startsWith(scn + '-')).map(f => JSON.parse(fs.readFileSync(dir + '/' + f))).sort((a, b) => a.seed - b.seed) : [];
const mean = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN;
const sd = a => { const m = mean(a); return Math.sqrt(mean(a.map(x => (x - m) ** 2)) * a.length / Math.max(1, a.length - 1)); };
const TT = { 1: 12.7, 2: 4.30, 3: 3.18, 4: 2.78, 5: 2.57, 6: 2.45, 7: 2.36, 8: 2.31, 9: 2.26, 10: 2.23 };
const ci = a => { const n = a.length; return n > 1 ? (TT[n - 1] || 2.0) * sd(a) / Math.sqrt(n) : NaN; };
const f = (x, d = 2) => (x === null || x === undefined || Number.isNaN(x)) ? 'n/a' : x.toFixed(d);
const pct = x => (x === null || Number.isNaN(x)) ? 'n/a' : Math.round(100 * x) + '%';
const ms = a => `${f(mean(a))} ±${f(ci(a))}`;
function bootDiff(d, B = 4000) { const r = (() => { let s = 12345; return () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296; })(); const m = []; for (let b = 0; b < B; b++) { let t = 0; for (let i = 0; i < d.length; i++) t += d[Math.floor(r() * d.length)]; m.push(t / d.length); } m.sort((a, b) => a - b); return [m[Math.floor(0.025 * B)], m[Math.floor(0.975 * B)]]; }
const S = {};
for (const scn of ['main', 'fat', 'small', 'big']) S[scn] = load(scn);
S.mainAll = [...S.main, ...load('main', 'results_lite')]; S.fatAll = [...S.fat, ...load('fat', 'results_lite')];
const out = { seeds: Object.fromEntries(Object.entries(S).map(([k, v]) => [k, v.map(x => x.seed)])), tables: {} };
const lines = []; const P = s => { lines.push(s); };
const late = (m, k) => m.late[k];
const lateRates = (runs, v) => { const r = {}; for (const k of ['late8', 'late20', 'late30']) { const L = runs.map(x => x.variants[v].m.late[k]); r[k] = { top6: mean(L.map(l => +l.top6)), condTop6: mean(L.filter(l => l.gate).map(l => +l.top6)), posted: mean(L.map(l => +l.posted)), gate: mean(L.map(l => +l.gate)), est: mean(L.map(l => +l.established)), top3: mean(L.map(l => +l.top3)), top10: mean(L.map(l => +l.top10)), condTop10: mean(L.filter(l => l.gate).map(l => +l.top10)), condTop3: mean(L.filter(l => l.gate).map(l => +l.top3)) }; } return r; };
const lateTop10All = (runs, v, agg) => { const arr = []; for (const x of runs) { const m = agg ? x.extras[v + '|agg'][agg] : x.variants[v].m; for (const k of ['late8', 'late20', 'late30']) arr.push(+m.late[k].top10); } return mean(arr); };
const lateTop10Seed = (x, v, agg) => { const m = agg ? x.extras[v + '|agg'][agg] : x.variants[v].m; return mean(['late8', 'late20', 'late30'].map(k => +m.late[k].top10)); };
const lateTop3Seed = (x, v, agg) => { const m = agg ? x.extras[v + '|agg'][agg] : x.variants[v].m; return mean(['late8', 'late20', 'late30'].map(k => +m.late[k].top3)); };

// ============ 1. base health, this-morning comparison (main)
for (const scn of ['main', 'fat', 'small', 'big']) {
  const runs = S[scn]; if (!runs.length) continue;
  const g = (v, fn) => runs.map(x => fn(x.variants[v].m, x));
  const base = 'base';
  const row = {
    n: runs.length, people: mean(runs.map(x => x.people)),
    cards: mean(g(base, (m, x) => x.variants.base.nCards)), est: mean(g(base, m => m.n_est)),
    strongHit3: g(base, m => m.strongHit3), q3: g(base, m => m.q3), q10: g(base, m => m.q10), p10: g(base, m => m.p10), regret3: g(base, m => m.regret3),
    flawed3: g(base, m => m.top3_flawed), flawed10: g(base, m => m.top10_flawed),
    nonEng3: g(base, m => m.top3_nonEngFamily), nonEng10: g(base, m => m.top10_nonEngFamily),
    bloc3: g(base, m => m.top3_bloc), bloc10: g(base, m => m.top10_bloc), bad3: g(base, m => m.top3_bad),
    blocBest: g(base, m => m.blocBest), dup10: g(base, m => m.dupTop10), spearman: g(base, m => m.spearman), strongRecall: g(base, m => m.strongRecall),
    twinMerged: g(base, m => m.twinMerged), twinPairs: g(base, m => m.twinPairs),
    s6InTop6: g(base, m => m.s6InTop6), s6Est: g(base, m => m.s6Est), popWrong3: g(base, m => m.top3_popWrong), popWrong6: g(base, m => m.top6_popWrong), popWrong10: g(base, m => m.top10_popWrong)
  };
  const pr = {}; for (const x of runs) for (const [k, v] of Object.entries(x.variants.base.m.plantRank)) (pr[k] ||= []).push(v); out.tables[scn + '_plantRank'] = Object.fromEntries(Object.entries(pr).map(([k, v]) => [k, { est: mean(v.map(z => +(z !== null))), medianRank: (() => { const w = v.filter(z => z !== null).sort((a, b) => a - b); return w.length ? w[Math.floor(w.length / 2)] : null; })() }]));
  // rerun overlap
  const ov = runs.map(x => { const a = new Set(x.variants.base.m.top3_concepts), b = x.variants.baseB.m.top3_concepts; return b.filter(c => a.has(c)).length / 3; });
  const ovN = runs.map(x => { const a = new Set(x.variants.noisy?.m.top3_concepts || []), b = x.variants.noisyB?.m.top3_concepts || []; return b.length ? b.filter(c => a.has(c)).length / 3 : NaN; }).filter(x => !Number.isNaN(x));
  out.tables[scn + '_health'] = { ...Object.fromEntries(Object.entries(row).map(([k, v]) => [k, Array.isArray(v) ? { mean: mean(v.filter(x => x !== null)), ci: ci(v.filter(x => x !== null)) } : v])), rerunOverlap: { mean: mean(ov), ci: ci(ov) }, rerunOverlapNoisy: ovN.length ? { mean: mean(ovN), ci: ci(ovN) } : null, late: lateRates(runs, 'base') };
  // forward probability by room type for strong ideas
  const agg = {}; for (const x of runs) for (const [k, v] of Object.entries(x.extras.base.sizeStats)) { const a = agg[k] ||= { n: 0, strongN: 0, strongFwd: 0, fwd: 0 }; a.n += v.n; a.strongN += v.strongN; a.strongFwd += v.strongFwd; a.fwd += v.fwd; }
  out.tables[scn + '_roomtype'] = agg;
  const tot = Object.values(agg).reduce((a, v) => ({ sN: a.sN + v.strongN, sF: a.sF + v.strongFwd, n: a.n + v.n, f: a.f + v.fwd }), { sN: 0, sF: 0, n: 0, f: 0 }); out.tables[scn + '_gate'] = { strongPass: tot.sF / tot.sN, strongN: tot.sN, allPass: tot.f / tot.n };
}
// ============ 2. aggregators
const AGG = ['M0_live', 'M1_ts_mu', 'M2_ts_nobonus', 'M3_avg_prior', 'M4_bt', 'M5_pl', 'M6_pl_conservative'];
for (const [scn, v] of [['main', 'base'], ['main', 'noisy'], ['mainAll', 'base'], ['fat', 'base'], ['fat', 'noisy'], ['fatAll', 'base'], ['small', 'base'], ['small', 'noisy']]) {
  const runs = S[scn]; if (!runs.length) continue; const T = {};
  for (const a of AGG) {
    const m = runs.map(x => x.extras[v + '|agg'][a]);
    const row = { q3: m.map(z => z.q3), q10: m.map(z => z.q10), regret3: m.map(z => z.regret3), strongHit3: m.map(z => z.strongHit3), flawed3: m.map(z => z.top3_flawed), flawed10: m.map(z => z.top10_flawed), spearman: m.map(z => z.spearman), lateTop10: runs.map(x => lateTop10Seed(x, v, a)), lateTop3: runs.map(x => lateTop3Seed(x, v, a)), lateTop6: runs.map(x => mean(['late8','late20','late30'].map(k => +x.extras[v + '|agg'][a].late[k].top6))), s6InTop6: m.map(z => z.s6InTop6), popWrong6: m.map(z => z.top6_popWrong), nonEng10: m.map(z => z.top10_nonEngFamily) };
    T[a] = Object.fromEntries(Object.entries(row).map(([k, arr]) => [k, { mean: mean(arr), ci: ci(arr), vals: arr }]));
  }
  // paired diffs vs M0
  for (const a of AGG.slice(1)) { const d = T[a].q3.vals.map((x, i) => x - T.M0_live.q3.vals[i]); T[a].diffQ3 = { mean: mean(d), lo: bootDiff(d)[0], hi: bootDiff(d)[1] }; const d2 = T[a].lateTop10.vals.map((x, i) => x - T.M0_live.lateTop10.vals[i]); T[a].diffLate = mean(d2); const d6 = T[a].s6InTop6.vals.map((x, i) => x - T.M0_live.s6InTop6.vals[i]); T[a].diffS6 = { mean: mean(d6), lo: bootDiff(d6)[0], hi: bootDiff(d6)[1] }; const d3 = T[a].flawed3.vals.map((x, i) => x - T.M0_live.flawed3.vals[i]); T[a].diffFlawed = mean(d3); }
  T.connect = runs.map(x => x.extras[v + '|agg'].connect);
  out.tables[`agg_${scn}_${v}`] = T;
}
// ============ 3. variants vs base (paired)
const VAR = ['noisy', 'tieRandom', 'trueRandomSeating', 'gate2', 'gate2_noisy', 'seatingAvgPrior', 'translation', 'secNone', 'secHard', 'blocBig', 'blocHuge', 'noBloc', 'noBad', 'combK3_neg', 'combK3_zero', 'combK3_pos', 'combK10_zero', 'combKprop_zero'];
for (const scn of ['main', 'small', 'mainAll']) {
  const runs = S[scn]; const T = {};
  for (const v of VAR) {
    if (!runs.every(x => x.variants[v])) continue;
    const pair = (fn, ref = 'base') => runs.map(x => fn(x.variants[v].m, x) - fn(x.variants[ref].m, x));
    const val = fn => runs.map(x => fn(x.variants[v].m, x));
    const mk = (fn, ref) => { const d = pair(fn, ref); const [lo, hi] = bootDiff(d); return { val: mean(val(fn)), diff: mean(d), lo, hi }; };
    const refv = v === 'gate2_noisy' ? 'noisy' : 'base';
    const lt10 = x => mean(['late8', 'late20', 'late30'].map(k => +x.late[k].top10)); const lt6 = x => mean(['late8', 'late20', 'late30'].map(k => +x.late[k].top6));
    const lgate = x => mean(['late8', 'late20', 'late30'].map(k => +x.late[k].gate));
    const moFn = fn => runs.map(x => x.variants[v].mo ? fn(x.variants[v].mo) : NaN); const moOk = runs.every(x => x.variants[v].mo);
    const moMk = fn => { if (!moOk) return null; const d = runs.map(x => fn(x.variants[v].mo) - fn(x.variants.base.m)); const [lo, hi] = bootDiff(d); return { val: mean(moFn(fn)), diff: mean(d), lo, hi }; };
    T[v] = { mo_q3: moMk(m => m.q3), mo_s6InTop6: moMk(m => m.s6InTop6), mo_lateTop10: moMk(m => mean(['late8', 'late20', 'late30'].map(k => +m.late[k].top10))), mo_lateTop6: moMk(m => mean(['late8', 'late20', 'late30'].map(k => +m.late[k].top6))), ref: refv, q3: mk(m => m.q3, refv), q10: mk(m => m.q10, refv), strongHit3: mk(m => m.strongHit3, refv), flawed3: mk(m => m.top3_flawed, refv), flawed10: mk(m => m.top10_flawed, refv), lateTop10: mk(lt10, refv), lateTop6: mk(lt6, refv), s6InTop6: mk(m => m.s6InTop6, refv), popWrong6: mk(m => m.top6_popWrong, refv), lateGate: mk(lgate, refv), nEst: mk(m => m.n_est, refv), nonEng10: mk(m => m.top10_nonEngFamily, refv), blocBest: mk(m => m.blocBest ?? 999, refv), bloc10: mk(m => m.top10_bloc, refv), spearman: mk(m => m.spearman, refv), strongRecall: mk(m => m.strongRecall, refv), regret3: mk(m => m.regret3, refv) };
  }
  out.tables['var_' + scn] = T;
}
// extras across seeds
for (const scn of ['main', 'fat', 'small', 'big']) {
  const runs = S[scn]; if (!runs.length) continue; const E = runs.map(x => x.extras.base);
  const dr = {}; for (const e of E) for (const [k, v] of Object.entries(e.dupRecall)) { dr[k] ||= { pairs: 0, merged: 0 }; dr[k].pairs += v.pairs; dr[k].merged += v.merged; }
  const att = { total: 0, refused: 0, byStyle: {} }; for (const e of E) { att.total += e.attempts.total; att.refused += e.attempts.refused; for (const [k, v] of Object.entries(e.attempts.byStyle)) { att.byStyle[k] ||= { tried: 0, refused: 0 }; att.byStyle[k].tried += v.tried; att.byStyle[k].refused += v.refused; } }
  const age = {}; for (const e of E) for (const [k, v] of Object.entries(e.strongPctByAge)) if (v.n) (age[k] ||= []).push(v.meanPct);
  out.tables[scn + '_extras'] = {
    tieShare: { mean: mean(E.map(e => e.tieShare)), ci: ci(E.map(e => e.tieShare)) }, zeroTieShare: mean(E.map(e => e.zeroTieShare)),
    bonusMax: Math.max(...E.map(e => e.bonus.max)), bonusMean: mean(E.map(e => e.bonus.mean)),
    settledHighSigma: mean(E.map(e => e.settledHighSigma)), nEst: mean(E.map(e => e.nEst)), lostIdeas: mean(E.map(e => e.lost.n)), lostStrong: mean(E.map(e => e.lost.strong)),
    wrongMerges: { wrong: E.reduce((a, e) => a + e.wrongMerges.wrong, 0), total: E.reduce((a, e) => a + e.wrongMerges.total, 0) }, dupRecall: dr, attempts: att, mergeReasons: E[0].mergeReasons,
    strongPctByAge: Object.fromEntries(Object.entries(age).map(([k, v]) => [k, mean(v)])), top3SettledWeek: { mean: mean(E.map(e => e.top3SettledWeek)), vals: E.map(e => e.top3SettledWeek) },
    connect: E.map(e => e.connect), roomsEligibleOrganic: mean(E.map(e => e.roomsEligibleOrganic)), roomsEstOrganic: mean(E.map(e => e.roomsEstOrganic))
  };
  // honest uncertainty
  const U = { checkpoints: {} };
  for (const wk of [10, 20, 33]) { const s = E.map(e => e.sep[wk]).filter(Boolean); if (!s.length) continue; const b = E.map(e => e.band[wk]).filter(x => x !== undefined); U.checkpoints[wk] = { n: s.length, p12ge90: mean(s.map(x => +(x.p12 >= 0.9))), p23ge90: mean(s.map(x => +(x.p23 >= 0.9))), p34ge90: mean(s.map(x => +(x.p34 >= 0.9))), p14ge90: mean(s.map(x => +(x.p14 >= 0.9))), p12mean: mean(s.map(x => x.p12)), p23mean: mean(s.map(x => x.p23)), p34mean: mean(s.map(x => x.p34)), band: mean(b) }; }
  const pairs = E.flatMap(e => e.pairs); const bins = [[0.5, 0.6], [0.6, 0.7], [0.7, 0.8], [0.8, 0.9], [0.9, 0.95], [0.95, 1.01]];
  U.calibration = bins.map(([lo, hi]) => { const q = pairs.filter(p => p.p >= lo && p.p < hi); return { bin: `${lo}-${Math.min(hi, 1)}`, n: q.length, claimed: mean(q.map(p => p.p)), actual: mean(q.map(p => p.correct)) }; });
  out.tables[scn + '_uncertainty'] = U;
}
// combining
for (const scn of ['main', 'small', 'mainAll']) {
  const runs = S[scn]; const T = {};
  for (const v of ['combK3_neg', 'combK3_zero', 'combK3_pos', 'combK10_zero', 'combKprop_zero']) {
    if (!runs.every(x => x.extras[v])) continue;
    const rows = runs.flatMap(x => x.extras[v].children.rows), ch = runs.map(x => x.extras[v].children);
    const ab = rows.filter(r => r.aboveBoth), tu = rows.filter(r => r.trulyAbove);
    const pT = rows.filter(r => r.trulyAbove), pF = rows.filter(r => !r.trulyAbove);
    const sp = (() => { const x = rows.map(r => r.dq), y = rows.map(r => r.boardDiff); const rk = a => { const o = a.map((v, i) => [v, i]).sort((p, q) => p[0] - q[0]); const r = []; o.forEach(([v, i], j) => r[i] = j); return r; }; const a = rk(x), b = rk(y), ma = mean(a), mb = mean(b); let n = 0, da = 0, db = 0; for (let i = 0; i < a.length; i++) { n += (a[i] - ma) * (b[i] - mb); da += (a[i] - ma) ** 2; db += (b[i] - mb) ** 2; } return n / Math.sqrt(da * db); })();
    const topK = runs.map(x => x.extras[v]);
    const b0 = runs.map(x => x.extras.base);
    T[v] = {
      children: mean(ch.map(c => c.n)), passedGate: mean(ch.map(c => c.passedGate)), established: mean(ch.map(c => c.established)), rowsN: rows.length,
      pAboveGivenTruly: mean(pT.map(r => r.aboveBoth)), pAboveGivenNot: mean(pF.map(r => r.aboveBoth)), trulyShare: mean(rows.map(r => r.trulyAbove)), spearmanDqBoard: sp,
      falsePromotedTop10: runs.reduce((a, x) => a + x.extras[v].children.rows.filter(r => r.rank <= 10 && !r.trulyAbove).length, 0) / runs.length, childTop10: runs.reduce((a, x) => a + x.extras[v].children.rows.filter(r => r.rank <= 10).length, 0) / runs.length,
      childTop3: runs.reduce((a, x) => a + x.extras[v].children.rows.filter(r => r.rank <= 3).length, 0) / runs.length,
      roomsEstOrganic: mean(topK.map(e => e.roomsEstOrganic)), roomsEstOrganicBase: mean(b0.map(e => e.roomsEstOrganic)), roomsEligibleOrganic: mean(topK.map(e => e.roomsEligibleOrganic)), roomsEligibleOrganicBase: mean(b0.map(e => e.roomsEligibleOrganic)),
      childRooms2: mean(topK.map(e => e.childRooms2))
    };
  }
  out.tables['combine_' + scn] = T;
}
fs.writeFileSync('summary.json', JSON.stringify(out, null, 1));
console.log(JSON.stringify(out.tables.main_health, null, 1).slice(0, 3000));
