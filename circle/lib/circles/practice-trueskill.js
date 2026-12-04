/** Practice-only TrueSkill (one-player teams).
 *  Port of the factor-graph in the Python `trueskill` 0.4.5 package
 *  (Heungsub Lee, BSD licence) so practice ratings match the 4 Dec 2026 sandbox.
 *  Used by practice and by the live 33-week path in rise.js.
 */
const MU = 25;
const SIGMA = 25 / 3;
const BETA = SIGMA / 2;
const TAU = 25 / 40; // slightly more movement than the textbook 25/300, so a late idea can still rise
const DRAW_PROBABILITY = 0;
const DELTA = 0.0001;
const INF = Infinity;

export const ENV = { mu: MU, sigma: SIGMA, beta: BETA, tau: TAU, drawProbability: DRAW_PROBABILITY };

function erfc(x) {
  const z = Math.abs(x);
  const t = 1 / (1 + z / 2);
  const r = t * Math.exp(-z * z - 1.26551223 + t * (1.00002368 + t * (
    0.37409196 + t * (0.09678418 + t * (-0.18628806 + t * (
      0.27886807 + t * (-1.13520398 + t * (1.48851587 + t * (
        -0.82215223 + t * 0.17087277
      )))
    )))
  )));
  return x < 0 ? 2 - r : r;
}
function erfcinv(y) {
  if (y >= 2) return -100;
  if (y <= 0) return 100;
  const zero = y < 1;
  if (!zero) y = 2 - y;
  const t = Math.sqrt(-2 * Math.log(y / 2));
  let x = -0.70711 * ((2.30753 + t * 0.27061) / (1 + t * (0.99229 + t * 0.04481)) - t);
  for (let i = 0; i < 2; i++) {
    const err = erfc(x) - y;
    x += err / (1.12837916709551257 * Math.exp(-(x ** 2)) - x * err);
  }
  return zero ? x : -x;
}
const cdf = (x, mu = 0, sigma = 1) => 0.5 * erfc(-(x - mu) / (sigma * Math.SQRT2));
const pdf = (x, mu = 0, sigma = 1) => (1 / (Math.sqrt(2 * Math.PI) * Math.abs(sigma))) * Math.exp(-(((x - mu) / Math.abs(sigma)) ** 2 / 2));
const ppf = (x, mu = 0, sigma = 1) => mu - sigma * Math.SQRT2 * erfcinv(2 * x);

class Gaussian {
  constructor({ mu, sigma, pi = 0, tau = 0 } = {}) {
    if (mu != null) {
      if (sigma == null) throw new Error('sigma needed');
      if (sigma === 0) throw new Error('sigma**2 should be greater than 0');
      pi = sigma ** -2;
      tau = pi * mu;
    }
    this.pi = pi;
    this.tau = tau;
  }
  get mu() { return this.pi ? this.tau / this.pi : 0; }
  get sigma() { return this.pi ? Math.sqrt(1 / this.pi) : INF; }
  mul(o) { return new Gaussian({ pi: this.pi + o.pi, tau: this.tau + o.tau }); }
  div(o) { return new Gaussian({ pi: this.pi - o.pi, tau: this.tau - o.tau }); }
}

class Variable extends Gaussian {
  constructor() {
    super();
    this.messages = new Map();
  }
  set(val) {
    const delta = this.delta(val);
    this.pi = val.pi;
    this.tau = val.tau;
    return delta;
  }
  delta(other) {
    const piDelta = Math.abs(this.pi - other.pi);
    if (piDelta === INF) return 0;
    return Math.max(Math.abs(this.tau - other.tau), Math.sqrt(piDelta));
  }
  msg(factor) { return this.messages.get(factor) || new Gaussian(); }
  setMsg(factor, message) { this.messages.set(factor, message); }
  updateMessage(factor, pi = 0, tau = 0, message = null) {
    message = message || new Gaussian({ pi, tau });
    const old = this.msg(factor);
    this.setMsg(factor, message);
    return this.set(this.div(old).mul(message));
  }
  updateValue(factor, pi = 0, tau = 0, value = null) {
    value = value || new Gaussian({ pi, tau });
    const old = this.msg(factor);
    this.setMsg(factor, value.mul(old).div(this));
    return this.set(value);
  }
}

class Factor {
  constructor(vars) {
    this.vars = vars;
    for (const v of vars) v.setMsg(this, new Gaussian());
  }
  down() { return 0; }
  up() { return 0; }
  get var() { return this.vars[0]; }
}

class PriorFactor extends Factor {
  constructor(variable, val, dynamic = 0) {
    super([variable]);
    this.val = val;
    this.dynamic = dynamic;
  }
  down() {
    const sigma = Math.sqrt(this.val.sigma ** 2 + this.dynamic ** 2);
    return this.var.updateValue(this, 0, 0, new Gaussian({ mu: this.val.mu, sigma }));
  }
}

class LikelihoodFactor extends Factor {
  constructor(meanVar, valueVar, variance) {
    super([meanVar, valueVar]);
    this.mean = meanVar;
    this.value = valueVar;
    this.variance = variance;
  }
  calcA(v) { return 1 / (1 + this.variance * v.pi); }
  down() {
    const msg = this.mean.div(this.mean.msg(this));
    const a = this.calcA(msg);
    return this.value.updateMessage(this, a * msg.pi, a * msg.tau);
  }
  up() {
    const msg = this.value.div(this.value.msg(this));
    const a = this.calcA(msg);
    return this.mean.updateMessage(this, a * msg.pi, a * msg.tau);
  }
}

class SumFactor extends Factor {
  constructor(sumVar, termVars, coeffs) {
    super([sumVar, ...termVars]);
    this.sum = sumVar;
    this.terms = termVars;
    this.coeffs = coeffs;
  }
  down() { return this.update(this.sum, this.terms, this.terms.map(v => v.msg(this)), this.coeffs); }
  up(index = 0) {
    const coeff = this.coeffs[index];
    const coeffs = this.coeffs.map((c, x) => {
      if (!coeff) return 0;
      return x === index ? 1 / coeff : -c / coeff;
    });
    const vals = this.terms.slice();
    vals[index] = this.sum;
    return this.update(this.terms[index], vals, vals.map(v => v.msg(this)), coeffs);
  }
  update(variable, vals, msgs, coeffs) {
    let piInv = 0, mu = 0;
    for (let i = 0; i < vals.length; i++) {
      const div = vals[i].div(msgs[i]);
      const coeff = coeffs[i];
      mu += coeff * div.mu;
      if (piInv === INF) continue;
      if (!div.pi) piInv = INF;
      else piInv += (coeff ** 2) / div.pi;
    }
    const pi = 1 / piInv;
    return variable.updateMessage(this, pi, pi * mu);
  }
}

class TruncateFactor extends Factor {
  constructor(variable, vFunc, wFunc, drawMargin) {
    super([variable]);
    this.vFunc = vFunc;
    this.wFunc = wFunc;
    this.drawMargin = drawMargin;
  }
  up() {
    const val = this.var;
    const msg = this.var.msg(this);
    const div = val.div(msg);
    const sqrtPi = Math.sqrt(div.pi);
    const args = [div.tau / sqrtPi, this.drawMargin * sqrtPi];
    const v = this.vFunc(...args);
    const w = this.wFunc(...args);
    const denom = 1 - w;
    return val.updateValue(this, div.pi / denom, (div.tau + sqrtPi * v) / denom);
  }
}

function vWin(diff, drawMargin) {
  const x = diff - drawMargin;
  const denom = cdf(x);
  return denom ? pdf(x) / denom : -x;
}
function wWin(diff, drawMargin) {
  const x = diff - drawMargin;
  const v = vWin(diff, drawMargin);
  const w = v * (v + x);
  if (w > 0 && w < 1) return w;
  throw new Error('TrueSkill floating-point error');
}
function calcDrawMargin(drawProbability, size) {
  if (!drawProbability) return 0;
  return ppf((drawProbability + 1) / 2) * Math.sqrt(size) * BETA;
}

function teamSizes(groups) {
  const sizes = [0];
  for (const g of groups) sizes.push(g.length + sizes[sizes.length - 1]);
  sizes.shift();
  return sizes;
}

/** Rate one-player teams. `ratings` is [{mu,sigma}, ...]; `ranks` lower is better, unique. */
export function rate(ratings, ranks) {
  if (!ratings || ratings.length < 2) return ratings ? ratings.map(r => ({ mu: r.mu, sigma: r.sigma })) : [];
  const groups = ratings.map(r => [new Gaussian({ mu: r.mu, sigma: r.sigma })]);
  const weights = ratings.map(() => [1]);
  if (!ranks) ranks = ratings.map((_, i) => i);
  if (ranks.length !== ratings.length) throw new Error('Wrong ranks');
  const sorting = ratings.map((_, i) => i).sort((a, b) => ranks[a] - ranks[b]);
  const sortedGroups = sorting.map(i => groups[i]);
  const sortedRanks = sorting.map(i => ranks[i]);
  const sortedWeights = sorting.map(i => weights[i]);

  const flattenRatings = sortedGroups.flat();
  const flattenWeights = sortedWeights.flat().map(w => Math.max(DELTA, w));
  const size = flattenRatings.length;
  const groupSize = sortedGroups.length;
  const ratingVars = Array.from({ length: size }, () => new Variable());
  const perfVars = Array.from({ length: size }, () => new Variable());
  const teamPerfVars = Array.from({ length: groupSize }, () => new Variable());
  const teamDiffVars = Array.from({ length: groupSize - 1 }, () => new Variable());
  const sizes = teamSizes(sortedGroups);

  const ratingLayer = ratingVars.map((v, i) => new PriorFactor(v, flattenRatings[i], TAU));
  const perfLayer = ratingVars.map((rv, i) => new LikelihoodFactor(rv, perfVars[i], BETA ** 2));
  const teamPerfLayer = teamPerfVars.map((tp, team) => {
    const start = team > 0 ? sizes[team - 1] : 0;
    const end = sizes[team];
    return new SumFactor(tp, perfVars.slice(start, end), flattenWeights.slice(start, end));
  });
  const teamDiffLayer = teamDiffVars.map((td, team) => new SumFactor(td, teamPerfVars.slice(team, team + 2), [+1, -1]));
  const truncLayer = teamDiffVars.map((td, x) => {
    const sz = sortedGroups[x].length + sortedGroups[x + 1].length;
    const margin = calcDrawMargin(DRAW_PROBABILITY, sz);
    return new TruncateFactor(td, vWin, wWin, margin);
  });

  for (const f of [...ratingLayer, ...perfLayer, ...teamPerfLayer]) f.down();
  const nDiff = teamDiffLayer.length;
  for (let loop = 0; loop < 10; loop++) {
    let delta = 0;
    if (nDiff === 1) {
      teamDiffLayer[0].down();
      delta = truncLayer[0].up();
    } else {
      for (let x = 0; x < nDiff - 1; x++) {
        teamDiffLayer[x].down();
        delta = Math.max(delta, truncLayer[x].up());
        teamDiffLayer[x].up(1);
      }
      for (let x = nDiff - 1; x > 0; x--) {
        teamDiffLayer[x].down();
        delta = Math.max(delta, truncLayer[x].up());
        teamDiffLayer[x].up(0);
      }
    }
    if (delta <= DELTA) break;
  }
  teamDiffLayer[0].up(0);
  teamDiffLayer[nDiff - 1].up(1);
  for (const f of teamPerfLayer) {
    for (let x = 0; x < f.vars.length - 1; x++) f.up(x);
  }
  for (const f of perfLayer) f.up();

  const transformed = [];
  const sz = [0, ...sizes];
  for (let t = 0; t < groupSize; t++) {
    const start = sz[t], end = sizes[t];
    const group = [];
    for (let i = start; i < end; i++) group.push({ mu: ratingLayer[i].var.mu, sigma: ratingLayer[i].var.sigma });
    transformed.push(group);
  }
  const out = new Array(ratings.length);
  sorting.forEach((orig, i) => { out[orig] = transformed[i][0]; });
  return out;
}

export function createRating(mu = MU, sigma = SIGMA) { return { mu, sigma }; }
export { MU, SIGMA, BETA, TAU, DRAW_PROBABILITY };
