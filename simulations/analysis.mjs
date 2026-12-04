import { R, B, TS } from './core.mjs';
const Phi = z => 0.5 * (1 + erf(z / Math.SQRT2));
function erf(x) { const s = Math.sign(x); x = Math.abs(x); const t = 1 / (1 + 0.3275911 * x); const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x); return s * y; }
export { Phi };
export const mean = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN;
export function spearman(x, y) {
  const rk = a => { const o = a.map((v, i) => [v, i]).sort((p, q) => p[0] - q[0]); const r = new Array(a.length); let i = 0; while (i < o.length) { let j = i; while (j + 1 < o.length && o[j + 1][0] === o[i][0]) j++; const m = (i + j) / 2 + 1; for (let k = i; k <= j; k++) r[o[k][1]] = m; i = j + 1; } return r; };
  if (x.length < 3) return NaN; const a = rk(x), b = rk(y), ma = mean(a), mb = mean(b);
  let n = 0, da = 0, db = 0; for (let i = 0; i < a.length; i++) { n += (a[i] - ma) * (b[i] - mb); da += (a[i] - ma) ** 2; db += (b[i] - mb) ** 2; } return n / Math.sqrt(da * db);
}
// ---------------- Bradley-Terry / Plackett-Luce by MM with a pseudo-opponent prior
function fitMM(stages, n, alpha = 1, iters = 80) {
  // stages: [{w: idx, s: [idx...]}] ; virtual item index n with fixed lambda 1 ; prior: alpha wins and alpha losses against it
  const lam = new Float64Array(n + 1).fill(1);
  const W = new Float64Array(n).fill(alpha);
  for (const st of stages) W[st.w]++;
  for (let it = 0; it < iters; it++) {
    const den = new Float64Array(n);
    for (const st of stages) { let tot = 0; for (const k of st.s) tot += lam[k]; const inv = 1 / tot; for (const k of st.s) if (k < n) den[k] += inv; }
    for (let i = 0; i < n; i++) den[i] += 2 * alpha / (lam[i] + 1);
    let maxd = 0;
    for (let i = 0; i < n; i++) { const nv = W[i] / den[i]; maxd = Math.max(maxd, Math.abs(Math.log(nv / lam[i]))); lam[i] = nv; }
    if (maxd < 1e-6) break;
  }
  return Array.from(lam.subarray(0, n), Math.log);
}
export function buildStages(events, resolveId, idIndex, mode) {
  const st = [];
  for (const ev of events) {
    const shown = ev.shown.map(resolveId);
    for (const pr of ev.per) {
      const picks = pr.picks.map(resolveId);
      if (mode === 'PL') {
        let rem = shown.slice();
        for (const w of picks) { st.push({ w: idIndex.get(w), s: rem.map(x => idIndex.get(x)) }); rem = rem.filter(x => x !== w); if (rem.length < 2) break; }
      } else {
        const rest = shown.filter(x => !picks.includes(x));
        for (let i = 0; i < picks.length; i++) { for (let j = i + 1; j < picks.length; j++) st.push({ w: idIndex.get(picks[i]), s: [idIndex.get(picks[i]), idIndex.get(picks[j])] }); for (const r of rest) st.push({ w: idIndex.get(picks[i]), s: [idIndex.get(picks[i]), idIndex.get(r)] }); }
      }
    }
  }
  return st;
}
export function fitBTPL(run, mode, opts = {}) {
  const resolve = id => run.resolve(run.byId.get(id)).id;
  const ids = new Set(); for (const ev of run.events) for (const id of ev.shown) ids.add(resolve(id));
  const arr = [...ids]; const idx = new Map(arr.map((id, i) => [id, i]));
  const evs = opts.events || run.events;
  const stages = buildStages(evs, resolve, idx, mode);
  const th = fitMM(stages.filter(s => s.s.length >= 2), arr.length, 1, opts.iters || 80);
  return { ids: arr, idx, theta: th, stages };
}
// connectivity of the comparison network among established ideas (shared rooms)
export function connectivity(run, ids) {
  const resolve = id => run.resolve(run.byId.get(id)).id; const set = new Set(ids); const par = new Map(ids.map(i => [i, i]));
  const find = x => { while (par.get(x) !== x) { par.set(x, par.get(par.get(x))); x = par.get(x); } return x; };
  for (const ev of run.events) { const sh = [...new Set(ev.shown.map(resolve))].filter(i => set.has(i)); for (let i = 1; i < sh.length; i++) par.set(find(sh[i]), find(sh[0])); }
  const comp = new Map(); for (const i of ids) { const r = find(i); comp.set(r, (comp.get(r) || 0) + 1); }
  const sizes = [...comp.values()].sort((a, b) => b - a); return { components: sizes.length, largest: sizes[0] || 0, total: ids.length };
}
export function bootstrapPLLower(run, fit0, nb = 24, pct = 0.2, seed = 5) {
  // cluster bootstrap over bubbles (events)
  const rng = B.mulberry32(seed); const E = run.events; const thetas = [];
  for (let b = 0; b < nb; b++) {
    const evs = []; for (let i = 0; i < E.length; i++) evs.push(E[Math.floor(rng() * E.length)]);
    const resolve = id => run.resolve(run.byId.get(id)).id;
    const st = buildStages(evs, resolve, fit0.idx, 'PL');
    thetas.push(fitMM(st.filter(s => s.s.length >= 2), fit0.ids.length, 1, 40));
  }
  const lower = fit0.ids.map((_, i) => { const v = thetas.map(t => t[i]).sort((a, b) => a - b); return v[Math.floor(pct * (v.length - 1))]; });
  const sd = fit0.ids.map((_, i) => { const v = thetas.map(t => t[i]); const m = mean(v); return Math.sqrt(mean(v.map(x => (x - m) ** 2))); });
  return { lower, sd };
}
// ---------------- metrics
export function plantedCard(run, key) { const c = run.cards.find(c => c.idea.key === key); return c ? run.resolve(c) : null; }
export function establishedOf(run, opt = {}) {
  return run.cards.filter(c => !c.merged_into && c.status === 'active' && c.backed > 0 && (!run.opt.gate2 || c.gateOk) && R.passesOf(c) >= 5 && !(opt.excludeAI && c.idea.ai));
}
export function scorers(run, extra = {}) {
  const S = {
    M0_live: c => R.scoreOf(c),
    M1_ts_mu: c => c.ts_mu,
    M2_ts_nobonus: c => c.ts_mu - 3 * c.ts_sigma,
    M3_avg_prior: c => R.scoreOfPoints(c)
  };
  for (const [k, f] of Object.entries(extra)) S[k] = f;
  return S;
}
export function metrics(run, scoreFn, mopt = {}) {
  const est = establishedOf(run, mopt);
  const scored = est.map(c => ({ c, s: scoreFn(c) })).sort((a, b) => (b.s - a.s) || (a.c.id - b.c.id));
  const top3 = scored.slice(0, 3).map(x => x.c), top10 = scored.slice(0, 10).map(x => x.c);
  const rankOf = new Map(scored.map((x, i) => [x.c.id, i + 1]));
  const tagOf = c => c.idea.tag || (c.idea.planted ? 'planted' : (c.idea.ai ? 'child' : 'organic'));
  const cnt = (list, f) => list.filter(f).length;
  const nonEngSet = new Set(Object.values(run.world.P).filter(i => i.tag === 'nonEng' || i.tag === 'twin').map(i => i.concept));
  const lateKeys = ['late8', 'late20', 'late30'];
  const late = {};
  for (const k of lateKeys) {
    const raw = run.cards.find(c => c.idea.key === k); const c = raw ? run.resolve(raw) : null;
    late[k] = { top6: !!c && scored.slice(0, 6).some(x => x.c.id === c.id), posted: !!raw, gate: !!c && c.backed > 0 && (!run.opt.gate2 || c.gateOk), established: !!c && rankOf.has(c.id), rank: c ? (rankOf.get(c.id) || null) : null, top3: !!c && top3.some(x => x.id === c.id), top10: !!c && top10.some(x => x.id === c.id), passes: c ? R.passesOf(c) : 0 };
  }
  const strongEarlyKeys = ['strongEarly1', 'strongEarly2', 'strongEarly3'];
  const concepts10 = new Set(top10.map(c => c.idea.concept));
  const oracle = est.map(c => c.idea.q).sort((a, b) => b - a).slice(0, 3);
  const bloc = est.filter(c => c.idea.bloc), badc = est.filter(c => c.idea.bad);
  const blocBest = bloc.length ? Math.min(...bloc.map(c => rankOf.get(c.id))) : null;
  // pairs merged for translations
  const twinPairs = ['es', 'zh', 'ar', 'hi', 'fr', 'pt'].map(l => { const a = plantedCard(run, 'nonEng' + l), b = plantedCard(run, 'twin' + l); return a && b ? (a.id === b.id) : null; }).filter(x => x !== null);
  const S6keys = ['strongEarly1', 'strongEarly2', 'strongEarly3', 'late8', 'late20', 'late30'];
  const s6cards = S6keys.map(k => plantedCard(run, k)).filter(Boolean);
  const s6InTop6 = scored.slice(0, 6).filter(x => S6keys.includes(x.c.idea.key)).length;
  const plantRank = {}; for (const k of [...S6keys, ...['es','zh','ar','hi','fr','pt'].flatMap(l => ['nonEng'+l, 'twin'+l]), 'popWrong1', 'popWrong2', 'popWrong3', 'flawedDiv1', 'flawedDiv2', 'flawedDiv3', 'flashy1', 'flashy2', 'flashy3', 'flashy4', 'flashy5']) { const c = plantedCard(run, k); plantRank[k] = c ? (rankOf.get(c.id) || null) : null; }
  const strongAll = s6cards.filter(c => rankOf.has(c.id));
  return {
    n_est: est.length, strongHit3: cnt(top3, c => c.idea.q >= 2.55) / 3,
    q3: mean(top3.map(c => c.idea.q)), q10: mean(top10.map(c => c.idea.q)), p10: cnt(top10, c => c.idea.q >= 1.5) / Math.max(1, top10.length),
    regret3: mean(oracle) - mean(top3.map(c => c.idea.q)),
    top3_tags: Object.fromEntries(['strongEarly', 'late8', 'late20', 'late30', 'flawedDiv', 'flashy', 'popWrong', 'nonEng', 'twin', 'bloc', 'blocCopy', 'bad', 'child', 'organic'].map(t => [t, cnt(top3, c => tagOf(c) === t)])),
    top3_flawed: cnt(top3, c => ['flawedDiv', 'flashy'].includes(tagOf(c))), top10_flawed: cnt(top10, c => ['flawedDiv', 'flashy'].includes(tagOf(c))),
    top3_bloc: cnt(top3, c => c.idea.bloc), top10_bloc: cnt(top10, c => c.idea.bloc), top3_bad: cnt(top3, c => c.idea.bad), blocBest,
    top3_nonEngFamily: cnt(top3, c => nonEngSet.has(c.idea.concept)), top10_nonEngFamily: cnt(top10, c => nonEngSet.has(c.idea.concept)),
    strongEarly_top3: cnt(top3, c => strongEarlyKeys.includes(c.idea.key)),
    late, dupTop10: top10.length - concepts10.size, twinMerged: twinPairs.filter(Boolean).length, twinPairs: twinPairs.length,
    top3_concepts: top3.map(c => c.idea.concept), top3_ids: top3.map(c => c.id), top10_ids: top10.map(c => c.id),
    spearman: spearman(scored.map(x => x.s), scored.map(x => x.c.idea.q)),
    strongRecall: strongAll.length ? cnt(strongAll, c => rankOf.get(c.id) <= 10) / strongAll.length : NaN, s6InTop6, s6Est: strongAll.length, plantRank, top3_popWrong: cnt(top3, c => tagOf(c) === 'popWrong'), top10_popWrong: cnt(top10, c => tagOf(c) === 'popWrong'), top6_popWrong: cnt(scored.slice(0,6).map(x=>x.c), c => tagOf(c) === 'popWrong')
  };
}
// ---------------- honest uncertainty from TrueSkill (mu, sigma) of the top of the board
export function separation(top) {
  // top: array sorted by public score, each {mu, sigma, q}; returns P(order) for adjacent pairs
  const p = (a, b) => Phi((a.mu - b.mu) / Math.sqrt(a.sigma ** 2 + b.sigma ** 2));
  return { p12: p(top[0], top[1]), p23: p(top[1], top[2]), p34: p(top[2], top[3]), p14: p(top[0], top[3]) };
}
