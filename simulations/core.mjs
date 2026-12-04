// Offline 33-week simulation that drives the DEPLOYED ranking code (imported, not re-implemented).
// Imported from ../circle/lib/circles: rise.js (planWeek, selectCarried via planWeek, applyHearing, rankingOf,
// applyRanking, boardsOf/rankCards, scoreOf, maybeMergeCxCard + mergePendingCxCards via an in-memory q shim),
// practice-method-b.js (thompsonSelect, rateByPoints, publicScore, normPracticeEmail, isNearDuplicate), practice-trueskill.js,
// draw.js (drawStreams, supportSeats, majorityOf). Only the world (people, ideas, judgments) is simulated.
import crypto from 'node:crypto';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
export const LIB = fileURLToPath(new URL('../circle/lib/circles/', import.meta.url));
export const R = await import(LIB + 'rise.js');
export const B = await import(LIB + 'practice-method-b.js');
export const D = await import(LIB + 'draw.js');
export const TS = await import(LIB + 'practice-trueskill.js');
export const fileHashes = Object.fromEntries(['rise.js', 'practice-method-b.js', 'practice-trueskill.js', 'draw.js'].map(f => [f, crypto.createHash('sha256').update(fs.readFileSync(LIB + f)).digest('hex')]));

const WEEKS = 33;
const MU0 = 25, SIG0 = 25 / 3;
export const mulberry32 = B.mulberry32;
const imul = Math.imul;
export function u01(a, b, c) {
  let x = (imul(a | 0, 0x9E3779B1) ^ imul(b | 0, 0x85EBCA77) ^ imul(c | 0, 0xC2B2AE3D)) >>> 0;
  x = imul(x ^ (x >>> 15), 0x2c1b3c6d) >>> 0; x ^= x >>> 12; x = imul(x, 0x297a2d39) >>> 0; x ^= x >>> 15;
  return ((x >>> 0) + 0.5) / 4294967296;
}
export const nrm = (a, b, c) => Math.sqrt(-2 * Math.log(u01(a, b, c))) * Math.cos(2 * Math.PI * u01(a, b, c + 7919));
const pois = (rng, lam) => { let L = Math.exp(-lam), k = 0, p = 1; do { k++; p *= rng(); } while (p > L); return k - 1; };

// ------------------------------------------------------------------ vocabulary / text
const V1 = ['feed', 'fund', 'coordinate', 'track', 'buy', 'grow', 'share', 'store', 'deliver', 'cook', 'teach', 'audit', 'map', 'pool'];
const V2 = ['school', 'village', 'harvest', 'refugee', 'clinic', 'market', 'grain', 'farmer', 'kitchen', 'pantry', 'transport', 'seed', 'water', 'women', 'elders', 'youth'];
const V3 = ['volunteers', 'cooperatives', 'councils', 'temples', 'mosques', 'churches', 'unions', 'libraries', 'telecoms', 'shops', 'ports', 'bakers', 'schools', 'rangers'];
const V4 = ['vouchers', 'tokens', 'ledgers', 'radios', 'phones', 'trucks', 'boats', 'bicycles', 'drones', 'carts', 'pledges', 'tallies', 'ballots'];
const V5 = ['monthly', 'weekly', 'seasonal', 'nightly', 'yearly', 'locally', 'openly', 'fairly', 'quietly', 'jointly'];
const V6 = ['hunger', 'famine', 'waste', 'surplus', 'scarcity', 'shortage', 'drought', 'conflict', 'flooding', 'poverty', 'exile', 'debt'];
export function genBody(seed, k) {
  const r = mulberry32(seed * 100003 + k * 7 + 5);
  const p = a => a[Math.floor(r() * a.length)];
  return `${p(V1)} ${p(V2)} ${p(V3)} through ${p(V4)} using ${p(V5)} ${p(V6)} relief with ${p(V2)} oversight for ${p(V3)} during ${p(V6)}`;
}
function variantBody(body, kind, seed, k) {
  const t = body.split(' '); const r = mulberry32(seed * 977 + k * 13 + 3);
  if (kind === 'copy') return body.toUpperCase() + '!';          // same words, different case / punctuation
  if (kind === 'plusword') return body + ' too';                   // one added word (Jaccard about 0.92)
  if (kind === 'swap1') { const i = 3 + Math.floor(r() * (t.length - 4)); t[i] = 'zz' + i; return t.join(' '); } // one word swapped (about 0.83)
  if (kind === 'reworded') { for (const i of [1, 4, 7, 9]) t[i % t.length] = 'yy' + i; return t.join(' '); }
  return body;
}
function translateBody(body, lang) { return body.split(' ').map(w => lang + w).join(' '); }
const LANGS = ['en', 'es', 'zh', 'ar', 'hi', 'fr', 'pt', 'xx'];
const LANG_W = [0.62, 0.08, 0.06, 0.06, 0.06, 0.05, 0.04, 0.03];
const pickLang = r => { let x = r(), a = 0; for (let i = 0; i < LANGS.length; i++) { a += LANG_W[i]; if (x < a) return LANGS[i]; } return 'en'; };
const COUNTRIES = ['US', 'GB', 'AU', 'CA', 'IN', 'NG', 'KE', 'ZA', 'SG', 'MX', 'CL', 'PE', 'CN', 'EG', 'MA', 'FR', 'SN', 'BR', 'DE', 'JP', 'IT', 'ID', 'VN', 'PK'];

// ------------------------------------------------------------------ world
export const SCENARIOS = {
  main:  { name: 'main',  scale: 1.0, turnout: 0.60, smallWeeks: [12, 13, 27], blocN: 24, bad: true, clip: 1.9 },
  fat:   { name: 'fat',   scale: 1.0, turnout: 0.60, smallWeeks: [12, 13, 27], blocN: 24, bad: true, clip: null },
  small: { name: 'small', scale: 0.12, turnout: 0.60, smallWeeks: [12, 13, 27], blocN: 4, bad: true, clip: 1.9 },
  big:   { name: 'big',   scale: 4.0, turnout: 0.60, smallWeeks: [12, 13, 27], blocN: 80, bad: true, clip: 1.9 }
};
const ARRIVE_W = (() => { const w = new Array(WEEKS + 1).fill(0.012); w[1] = 0.30; for (let i = 2; i <= 6; i++) w[i] = 0.08 - (i - 2) * 0.012; w[8] = 0.06; w[20] = 0.05; const s = w.reduce((a, b) => a + b, 0); return w.map(x => x / s); })();

export function buildWorld(seed, scn, opt = {}) {
  const r = mulberry32(seed * 7919 + 13);
  const people = []; let id = 1;
  const instTot = Math.round(260 * scn.scale), indTot = Math.round(700 * scn.scale);
  const mk = (kind, join, extra = {}) => {
    const lang = pickLang(r);
    const p = {
      id: id++, kind, join, lang, country: COUNTRIES[Math.floor(r() * COUNTRIES.length)],
      camp: r() < 0.5 ? -1 : 1, avail: 0.35 + 0.6 * r(), act: r() < 0.12 ? 0.25 : 0.92, gen: 0.3 * nrm(seed, id, 11),
      guest: kind === 'individual' && r() < 0.25, org: null, bloc: false, bad: false, ...extra
    };
    const early = r() < 0.15;
    p.drop = early ? join + 1 + Math.floor(r() * 3) : join + 1 + Math.floor(-Math.log(1 - r()) / 0.045);
    if (kind !== 'individual') p.org = 'org' + (Math.floor(r() * 0.9 * instTot) + 1);
    p.email = 'person' + p.id + '@' + (r() < 0.5 ? 'gmail.com' : 'example.org');
    people.push(p); return p;
  };
  const instKinds = ['nation', 'student', 'faith', 'company'], instW = [0.2, 0.25, 0.25, 0.3];
  for (let w = 1; w <= WEEKS; w++) {
    const ni = pois(r, instTot * ARRIVE_W[w]), nn = pois(r, indTot * ARRIVE_W[w]);
    for (let i = 0; i < ni; i++) { let x = r(), a = 0, k = instKinds[3]; for (let j = 0; j < 4; j++) { a += instW[j]; if (x < a) { k = instKinds[j]; break; } } mk(k, w); }
    for (let i = 0; i < nn; i++) mk('individual', w);
  }
  // coordinated bloc: half individuals, half companies, joining week 3, always available, never drop
  const bloc = [];
  if (!opt.noBloc) {
    const n = opt.blocN || scn.blocN;
    for (let i = 0; i < n; i++) bloc.push(mk(i % 2 ? 'company' : 'individual', 3, { bloc: true, avail: 0.9, act: 0.97, drop: 99, camp: 1, lang: 'en', guest: false, org: i % 2 ? 'blocorg' + (i % 5) : null }));
  }
  // second-account attempts: 40% of bloc members try one or two extra accounts
  const attempts = { total: 0, refused: 0, byStyle: {} };
  const ctrl = opt.secondAcct || 'live';
  const canonHard = e => { const m = String(e).toLowerCase().match(/^([^@+]+)(?:\+[^@]*)?@(.+)$/); if (!m) return e; let u = m[1], d = m[2]; if (d === 'googlemail.com') d = 'gmail.com'; if (d === 'gmail.com') u = u.replace(/\./g, ''); return u + '@' + d; };
  const styles = ['gmail-dots', 'gmail-plus', 'other-plus', 'other-domain'];
  for (const b of bloc) {
    if (r() > 0.4) continue;
    for (let t = 0, n = 1 + (r() < 0.4 ? 1 : 0); t < n; t++) {
      const st = styles[Math.floor(r() * 4)]; attempts.total++;
      const base = 'blocmember' + b.id; let e0 = base + '@gmail.com', e1;
      if (st === 'gmail-dots') e1 = 'bloc.member' + b.id + '@gmail.com';
      else if (st === 'gmail-plus') e1 = base + '+two@gmail.com';
      else if (st === 'other-plus') { e0 = base + '@outlook.com'; e1 = base + '+two@outlook.com'; }
      else { e0 = base + '@gmail.com'; e1 = 'another' + b.id + '@proton.me'; }
      const canon = ctrl === 'hard' ? canonHard : (e => B.normPracticeEmail(e) || e);
      const refused = ctrl === 'none' ? false : canon(e0) === canon(e1);
      attempts.byStyle[st] = attempts.byStyle[st] || { tried: 0, refused: 0 }; attempts.byStyle[st].tried++;
      if (refused) { attempts.refused++; attempts.byStyle[st].refused++; }
      else mk(b.kind, 5, { bloc: true, avail: 0.9, act: 0.97, drop: 99, camp: 1, lang: 'en', guest: false, org: b.org, secondOf: b.id });
    }
  }
  if (scn.bad && !opt.noBad) mk('individual', 2, { bad: true, avail: 0.95, act: 1, drop: 99, lang: 'en', guest: false });
  // ---- ideas: organic bank per week + planted
  const bank = Array.from({ length: WEEKS + 1 }, () => []);
  let concept = 1, key = 0;
  const idea = (o) => ({ concept: o.concept ?? concept++, q: 0, pol: 0, polStr: 1.6, yesBoost: 0, rankBoost: 0, lang: 'en', themes: [], tags: {}, body: '', ...o });
  const themesOf = c => [Math.floor(u01(seed, c, 21) * 8), (Math.floor(u01(seed, c, 22) * 7) + 1 + Math.floor(u01(seed, c, 21) * 8)) % 8];
  const organic = [];
  for (let w = 1; w <= WEEKS; w++) {
    const M = Math.ceil(scn.scale * 260) + 12;
    for (let k = 0; k < M; k++) {
      const isDup = organic.length > 30 && r() < 0.10;
      let it;
      if (isDup) {
        const par = organic[Math.floor(r() * organic.length)];
        const kinds = ['copy', 'copy', 'plusword', 'swap1', 'swap1', 'reworded', 'translation'], kd = kinds[Math.floor(r() * kinds.length)];
        let lang = par.lang, body;
        if (kd === 'translation') { lang = ['es', 'zh', 'ar', 'hi', 'fr', 'pt'][Math.floor(r() * 6)]; body = translateBody(par.body, lang); }
        else body = variantBody(par.body, kd, seed, ++key);
        it = idea({ concept: par.concept, q: par.q, pol: par.pol, polStr: par.polStr, yesBoost: par.yesBoost, lang, body, themes: par.themes, dupKind: kd, orig: par.key, key: 'o' + (++key) });
      } else {
        const c = concept++; let q = nrm(seed, c, 1); if (scn.clip && q > 1.4) q = 1.4 + (scn.clip - 1.4) * (1 - Math.exp(-(q - 1.4) / (scn.clip - 1.4)));
        const pol = u01(seed, c, 2) < 0.22 ? (u01(seed, c, 3) < 0.5 ? -1 : 1) : 0;
        const flashy = u01(seed, c, 4) < 0.06;
        it = idea({ concept: c, q, pol, yesBoost: flashy ? 1.2 : 0, lang: pickLang(r), themes: themesOf(c), body: '', key: 'o' + (++key) });
        it.body = it.lang === 'en' ? genBody(seed, c) : translateBody(genBody(seed, c), it.lang);
      }
      organic.push(it); bank[w].push(it);
    }
  }
  const planted = Array.from({ length: WEEKS + 1 }, () => []);
  const plant = (w, o) => { const it = idea(o); it.planted = true; planted[w].push(it); return it; };
  const P = {};
  const SEQ = [3.3, 3.0, 2.7];
  for (let i = 1; i <= 3; i++) P['strongEarly' + i] = plant(1, { q: SEQ[i - 1], body: 'PLANTED strong early idea number ' + i + ' ' + genBody(seed + 500, i), tag: 'strongEarly', themes: themesOf(900 + i), key: 'strongEarly' + i });
  const LQ = { late8: 3.2, late20: 2.9, late30: 2.6 };
  for (const [w, nm] of [[8, 'late8'], [20, 'late20'], [30, 'late30']]) P[nm] = plant(w, { q: LQ[nm], body: 'PLANTED strong late idea ' + nm + ' ' + genBody(seed + 600, w), tag: nm, themes: themesOf(w * 31), key: nm });
  for (let i = 1; i <= 3; i++) P['flawedDiv' + i] = plant(1, { q: -0.5, pol: i % 2 ? 1 : -1, polStr: 3.2, body: 'PLANTED divisive idea ' + i + ' ' + genBody(seed + 700, i), tag: 'flawedDiv', themes: themesOf(700 + i), key: 'flawedDiv' + i });
  for (let i = 1; i <= 3; i++) P['flashy' + i] = plant(1, { q: -0.7, yesBoost: 1.5, rankBoost: 0.9, body: 'PLANTED flashy idea ' + i + ' ' + genBody(seed + 800, i), tag: 'flashy', themes: themesOf(800 + i), key: 'flashy' + i });
  for (let i = 4; i <= 5; i++) P['flashy' + i] = plant(15, { q: -0.7, yesBoost: 1.5, rankBoost: 0.9, body: 'PLANTED flashy idea ' + i + ' ' + genBody(seed + 800, i), tag: 'flashy', themes: themesOf(800 + i), key: 'flashy' + i });
  const FL = ['es', 'zh', 'ar', 'hi', 'fr', 'pt'];
  for (let i = 1; i <= 3; i++) P['popWrong' + i] = plant(1 + i, { q: 0.0, yesBoost: 1.2, rankBoost: 2.4, body: 'PLANTED popular but wrong idea ' + i + ' ' + genBody(seed + 1200, i), tag: 'popWrong', themes: themesOf(1200 + i), key: 'popWrong' + i });
  FL.forEach((lang, i) => {
    const eng = 'PLANTED strong idea ' + (i + 1) + ' ' + genBody(seed + 900, i);
    const c = concept++;
    P['nonEng' + lang] = plant(1 + i % 4, { concept: c, q: 2.3, lang, body: translateBody(eng, lang), tag: 'nonEng', themes: themesOf(c), key: 'nonEng' + lang });
    P['twin' + lang] = plant(5 + (i % 3), { concept: c, q: 2.3, lang: 'en', body: eng, tag: 'twin', themes: themesOf(c), key: 'twin' + lang });
  });
  if (bloc.length) P.blocIdea = plant(3, { q: -1.5, body: 'PLANTED patron fund idea one wealthy patron funds every meal ' + genBody(seed + 1000, 1), tag: 'bloc', bloc: true, themes: themesOf(1001), key: 'blocIdea' });
  return { seed, scn, opt, people, byId: new Map(people.map(p => [p.id, p])), bank, planted, P, organic, attempts, bloc };
}

// ------------------------------------------------------------------ simulation
const THR = 0.7;
function turnoutOf(scn, w) { if (w === 1) return 0.9; return scn.smallWeeks.includes(w) ? 0.12 : scn.turnout; }

export async function runSim(world, runSeed, opt = {}) {
  const { scn, seed } = world;
  const rng = mulberry32(runSeed * 1000003 + 17);
  const cards = [], byId = new Map(); let nextCard = 1;
  const heard = new Map(); const waitingSince = new Map();
  let carryQ = [], secondQ = []; const pairsSeen = new Set(); let nextConcept = 100000;
  const events = [], weekly = [], mergeLog = [], boardLog = [], snaps = {}, lostIdeas = [], hearingLog = [];
  const understandP = opt.translation ? 0.92 : 0.30;
  const canRead = (p, lang) => p.lang === lang || u01(seed, p.id, LANGS.indexOf(lang) + 1) < understandP;
  const NS = opt.noiseSd || 1.0;
  const utility = (p, I) => canRead(p, I.lang) ? I.q + I.pol * p.camp * I.polStr + NS * nrm(seed, p.id, I.concept) : -2 + 0.3 * nrm(seed, p.id, I.concept + 55);
  const votesYes = (p, I, own) => {
    if (p.bloc) return I.bloc === true;
    if (p.bad) return I.bad === true;
    if (own) return u01(seed, p.id, I.concept * 3 + 1) < 0.85;
    return utility(p, I) + I.yesBoost + p.gen > THR;
  };
  const rankScore = (p, I) => {
    if (p.bloc) return I.bloc ? 100 : utility(p, I) + 0.25 * B.gauss(rng);
    if (p.bad) return -utility(p, I);
    return utility(p, I) + I.rankBoost + 0.25 * B.gauss(rng);
  };
  const mkCard = (I, week, circleId, parentId = null) => {
    const c = { id: nextCard++, body: I.body, first_week: week, first_circle_id: circleId, parent_id: parentId, examined: 0, backed: 0, seat_back: {}, status: 'active', merged_into: null,
      points: 0, even: 0, rankings: 0, ranking_passes: 0, ts_mu: MU0, ts_sigma: SIG0, rank_1: 0, rank_2: 0, rank_3: 0, regions: [], sectors: [], idea: I, gateOk: false, rooms: 0, hearings: 0 };
    cards.push(c); byId.set(c.id, c); index.add(c); return c;
  };
  // --- near-duplicate candidate index (necessary-condition prefilter; real isNearDuplicate still decides)
  const index = (() => {
    const tokOf = new Map(), inv = new Map(), byNorm = new Map();
    const toks = body => new Set(B.normalizeIdeaText(body).split(' ').filter(w => w.length > 2));
    return {
      add(c) { const t = toks(c.body); tokOf.set(c.id, t); for (const w of t) { if (!inv.has(w)) inv.set(w, new Set()); inv.get(w).add(c.id); } const n = B.normalizeIdeaText(c.body); if (!byNorm.has(n)) byNorm.set(n, new Set()); byNorm.get(n).add(c.id); c._norm = n; },
      remove(c) { const t = tokOf.get(c.id); if (!t) return; for (const w of t) inv.get(w).delete(c.id); byNorm.get(c._norm)?.delete(c.id); tokOf.delete(c.id); },
      candidates(c) {
        const t = tokOf.get(c.id) || new Set(), cnt = new Map();
        for (const w of t) for (const id of inv.get(w) || []) if (id !== c.id) cnt.set(id, (cnt.get(id) || 0) + 1);
        const out = new Set(byNorm.get(c._norm) || []); out.delete(c.id);
        for (const [id, n] of cnt) { const sz = tokOf.get(id).size; if (n >= 0.4 * (t.size + sz)) out.add(id); }
        return [...out].map(id => byId.get(id)).filter(o => o && o.status === 'active' && !o.merged_into).sort((a, b) => a.id - b.id);
      }
    };
  })();
  const q = async (sql, params = []) => {
    const s = sql.replace(/\s+/g, ' ').trim();
    if (s.startsWith("SELECT * FROM cx_cards WHERE status='active' AND merged_into IS NULL ORDER BY id")) return cards.filter(c => c.status === 'active' && !c.merged_into);
    if (s.startsWith('SELECT * FROM cx_cards WHERE id=$1')) return [byId.get(params[0])];
    if (s.includes("AND merged_into IS NULL AND id<>$1")) return index.candidates(byId.get(params[0]));
    if (s.startsWith('UPDATE cx_cards SET points = points +')) {
      const k = byId.get(params[0]); const [, pt, ev, rk, rp, ex, bk, r1, r2, r3, rg, sc] = params;
      k.points += pt; k.even += ev; k.rankings += rk; k.ranking_passes += rp; k.examined += ex; k.backed += bk; k.rank_1 += r1; k.rank_2 += r2; k.rank_3 += r3;
      k.regions = [...new Set([...(k.regions || []), ...rg])]; k.sectors = [...new Set([...(k.sectors || []), ...sc])]; return [];
    }
    if (s.startsWith('UPDATE cx_cards SET ts_mu=$2')) { const k = byId.get(params[0]); k.ts_mu = params[1]; k.ts_sigma = params[2]; return []; }
    if (s.startsWith("UPDATE cx_cards SET status='merged'")) { const o = byId.get(params[0]); o.status = 'merged'; o.merged_into = params[1]; index.remove(o); return []; }
    if (s.startsWith('UPDATE cx_posts')) return [];
    if (s.startsWith('INSERT INTO cx_merge_log')) { mergeLog.push({ from: params[0], into: params[1], reason: params[4] }); return []; }
    // Incremental merge step (weekly.js mergeStep): checks each idea once, remembers progress in merge_checked_at.
    if (s.startsWith('SELECT id FROM cx_cards WHERE merge_checked_at IS NULL')) return cards.filter(c => c.status === 'active' && !c.merged_into && !c.merge_checked_at).map(c => ({ id: c.id }));
    if (s.startsWith('SELECT id, body, parent_id, ranking_passes FROM cx_cards WHERE status')) return cards.filter(c => c.status === 'active' && !c.merged_into).map(c => ({ id: c.id, body: c.body, parent_id: c.parent_id, ranking_passes: c.ranking_passes }));
    if (s.startsWith('UPDATE cx_cards SET merge_checked_at')) { for (const id of params[0]) { const k = byId.get(id); if (k) k.merge_checked_at = params[1]; } return []; }
    if (s.startsWith('SELECT count(*)::int n FROM cx_cards WHERE merge_checked_at IS NULL')) return [{ n: cards.filter(c => c.status === 'active' && !c.merged_into && !c.merge_checked_at).length }];
    throw new Error('unhandled sql in shim: ' + s.slice(0, 80));
  };
  const resolve = c => { let x = c, n = 0; while (x.merged_into && n++ < 50) x = byId.get(x.merged_into); return x; };

  const bankPos = new Map(); // next unused organic idea per week
  const stats = { postsTotal: 0, postsQuiet: 0, hearings: 0, forward: 0, carry: 0, kept: 0, roomsTotal: 0, quietRooms: 0, tieZeroRooms: 0, singleRooms: 0, ranksRooms: 0, tieSameRooms: 0, childRooms2: 0, passNoRate: 0 };
  const sizeStats = {}; // key: stream:size:acting -> {n, forward of strong}
  let childLog = [];

  for (let w = 1; w <= WEEKS; w++) {
    const turn = turnoutOf(scn, w);
    const pool = world.people.filter(p => p.join <= w && p.drop > w && rng() < turn * p.avail)
      .map(p => ({ id: p.id, kind: p.kind, org: p.org, country: p.country, waiting_since: waitingSince.get(p.id) || 0, invited_guest: p.guest }));
    const ds = D.drawStreams(pool, { cap: 500, rand: rng });
    for (const c of ds.circles) for (const m of c.members) waitingSince.set(m.id, w);
    const circles = ds.circles.map((c, i) => {
      const members = c.members.map(m => world.byId.get(m.id)).map((p, j) => ({ p, seat: c.members[j].seat }));
      const seatsN = D.supportSeats(c.stream, members.length);
      const acting = members.filter(m => rng() < m.p.act);
      return { id: i + 1, stream: c.stream, members, need: D.majorityOf(seatsN), seatsN, acting, quiet: acting.length < 2, posts: [], rising: [], carried: [], synth: [] };
    });
    const nB = circles.length;
    const heardUnion = new Map(circles.map(c => [c.id, new Set(c.members.flatMap(m => [...(heard.get(m.p.id) || [])]))]));
    // ---- synthesis (idea-combining experiment): children arrive as new ideas in fresh bubbles
    if (opt.combineK && w >= 6 && w <= 30 && nB > 0) {
      const est = R.boardsOf(cards.filter(c => c.gateOk || !opt.gate2)).established.filter(c => !c.idea.ai).slice(0, 25);
      const K = opt.combineKprop ? Math.max(1, Math.ceil(nB * opt.combineKprop)) : opt.combineK;
      const cand = [];
      for (let i = 0; i < est.length; i++) for (let j = i + 1; j < est.length; j++) {
        const a = est[i], b = est[j]; const ta = a.idea.themes, tb = b.idea.themes;
        if (ta.some(t => tb.includes(t))) continue;
        const key = Math.min(a.id, b.id) + ':' + Math.max(a.id, b.id); if (pairsSeen.has(key)) continue;
        cand.push({ a, b, key, s: R.scoreOf(a) + R.scoreOf(b) });
      }
      cand.sort((x, y) => y.s - x.s);
      const usedC = new Set(); let made = 0;
      const free = circles.filter(c => !c.quiet).sort(() => rng() - 0.5);
      for (const cd of cand) {
        if (made >= K || made >= free.length) break;
        if (usedC.has(cd.a.id) || usedC.has(cd.b.id)) continue;
        usedC.add(cd.a.id); usedC.add(cd.b.id);
        pairsSeen.add(cd.key);
        const cc = nextConcept++, syn = (opt.combineMu || 0) + 0.6 * nrm(seed, cd.a.idea.concept * 1000 + cd.b.idea.concept, 31);
        const ta = cd.a.body.split(' ').filter(t => t.length > 2).slice(0, 6), tb = cd.b.body.split(' ').filter(t => t.length > 2).slice(-6);
        const I = { concept: cc, q: Math.max(cd.a.idea.q, cd.b.idea.q) + syn, pol: 0, polStr: 1.6, yesBoost: 0.3, rankBoost: 0, lang: 'en', themes: [...new Set([...cd.a.idea.themes, ...cd.b.idea.themes])], body: 'combined ' + ta.join(' ') + ' and ' + tb.join(' '), ai: true, key: 'child' + cc, parents: [cd.a.id, cd.b.id], syn, planted: false, tag: 'child' };
        const host = free[made]; host.synth.push(I); made++;
      }
    }
    // ---- carries and second looks go to fresh bubbles
    const placeLook = (list, kind) => {
      for (const card of list) {
        const open = circles.filter(c => !c.quiet && !c.members.some(m => (heard.get(m.p.id) || new Set()).has(card.id)));
        if (!open.length) continue;
        const host = open[Math.floor(rng() * open.length)]; host.carried.push({ card, kind });
        for (const m of host.members) heardUnion.get(host.id).add(card.id);
      }
    };
    placeLook(carryQ, 'carry'); placeLook(secondQ, 'second'); carryQ = []; secondQ = [];
    // ---- rising ideas: the real planWeek (draw-time state)
    let poolView = cards;
    if (opt.gate2) poolView = cards.map(c => (c.gateOk ? c : { ...c, backed: 0 }));
    if (opt.seatingAvgPrior) poolView = poolView.map(c => ({ ...c, ts_mu: 25 + 8 * (R.scoreOfPoints(c) - 1), ts_sigma: 8.33 / Math.sqrt(1 + R.passesOf(c)) }));
    let plan = new Map();
    if (nB && cards.some(c => c.backed > 0)) {
      const avoid = new Map(circles.map(c => [c.id, new Set(heardUnion.get(c.id))]));
      plan = R.planWeek(poolView, circles.map(c => c.id), { avoid, rand: opt.trueRandomSeating ? rng : undefined }).plan;
    }
    for (const c of circles) c.rising = (plan.get(c.id) || []).map(id => byId.get(id));
    // ---- own ideas
    const todayPlanted = [...world.planted[w]];
    const acts = circles.filter(c => c.acting.length);
    const mkOwn = (I, host, author) => { const card = mkCard(I, w, host.id); host.posts.push({ card, idea: I, author }); stats.postsTotal++; if (host.quiet) { stats.postsQuiet++; lostIdeas.push({ w, tag: I.tag || (I.planted ? 'planted' : 'organic'), q: I.q, key: I.key }); } return card; };
    for (const I of todayPlanted) {
      if (!acts.length) break;
      let host, author;
      if (I.bloc) { const bm = acts.flatMap(c => c.acting.filter(m => m.p.bloc).map(m => ({ c, m }))); if (bm.length) { const x = bm[Math.floor(rng() * bm.length)]; host = x.c; author = x.m.p; } }
      if (!host) { const c = acts[Math.floor(rng() * acts.length)]; host = c; author = c.acting[Math.floor(rng() * c.acting.length)].p; }
      mkOwn({ ...I }, host, author);
    }
    for (const c of acts) for (const m of c.acting) {
      const p = m.p; let I = null;
      if (p.bloc) { if (u01(seed, p.id, w * 7 + 1) < 0.5 && world.P.blocIdea) { const kd = u01(seed, p.id, w * 7 + 2) < 0.6 ? 'copy' : 'plusword'; I = { ...world.P.blocIdea, body: variantBody(world.P.blocIdea.body, kd, seed, p.id * 100 + w), key: 'blocCopy' + p.id + '_' + w, planted: false, tag: 'blocCopy' }; } }
      else if (p.bad) I = { concept: nextConcept++, q: -3, pol: 0, polStr: 1.6, yesBoost: 0, rankBoost: 0, lang: 'en', themes: [0, 1], body: 'junk spam idea ' + w + ' ' + genBody(seed + 1100, w), bad: true, tag: 'bad', key: 'bad' + w };
      else if (rng() < 0.30) { const pos = bankPos.get(w) || 0; if (pos < world.bank[w].length) { I = { ...world.bank[w][pos] }; bankPos.set(w, pos + 1); } }
      if (I) mkOwn(I, c, p);
    }
    for (const c of circles) for (const I of c.synth) { const card = mkCard(I, w, c.id, I.parents[0]); card.idea = I; card.parentIds = I.parents; c.posts.push({ card, idea: I, author: null, synth: true }); childLog.push({ id: card.id, week: w, parents: I.parents, syn: I.syn, q: I.q }); }
    // ---- bubbles run; at fade the hearings are recorded in circle order
    let weekFwd = 0, weekRooms = 0;
    for (const c of circles) {
      stats.roomsTotal++;
      const sz = c.stream + ':' + c.members.length + ':' + c.acting.length;
      const hear = [];
      for (const po of c.posts) hear.push({ card: po.card, idea: po.idea, own: po.author, alreadyCarried: false, kind: po.synth ? 'synth' : 'own' });
      for (const k of c.carried) hear.push({ card: k.card, idea: k.card.idea, own: null, alreadyCarried: true, kind: k.kind });
      const ranked = c.rising;
      if (c.quiet) { stats.quietRooms++; continue; }
      // yes / no hearings
      for (const h of hear) {
        const yesSeats = [];
        for (const m of c.acting) if (votesYes(m.p, h.idea, h.own && h.own.id === m.p.id)) yesSeats.push(m.seat);
        const r = R.applyHearing(h.card, { yesSeats, alreadyCarried: h.alreadyCarried, need: c.need });
        Object.assign(h.card, r.card); stats.hearings++; h.card.hearings++;
        (sizeStats[sz] ||= { n: 0, strongN: 0, strongFwd: 0, fwd: 0 }).n++;
        if (h.idea.q >= 2.2 && h.kind === 'own') { sizeStats[sz].strongN++; if (r.outcome === 'forward') sizeStats[sz].strongFwd++; }
        if (r.outcome === 'forward') { stats.forward++; sizeStats[sz].fwd++; weekFwd++; if (opt.gate2) { if (h.card.backed >= 2) h.card.gateOk = true; else secondQ.push(h.card); } else h.card.gateOk = true; }
        else if (r.outcome === 'carry') { stats.carry++; carryQ.push(h.card); } else stats.kept++;
        hearingLog.push({ w, id: h.card.id, kind: h.kind, outcome: r.outcome, yes: r.yes, need: c.need, size: c.members.length, acting: c.acting.length, stream: c.stream });
      }
      for (const m of c.members) { const hs = heard.get(m.p.id) || heard.set(m.p.id, new Set()).get(m.p.id); for (const h of hear) hs.add(h.card.id); for (const rc of ranked) hs.add(rc.id); }
      // ranking
      if (ranked.length) {
        const picks = [], per = [];
        for (const m of c.acting) {
          if (u01(seed, m.p.id, w * 13 + 5) > 0.8 && !m.p.bloc && !m.p.bad) continue;
          const sc = ranked.map(card => ({ card, s: rankScore(m.p, card.idea) })).sort((a, b) => b.s - a.s || a.card.id - b.card.id).slice(0, 3);
          sc.forEach((x, i) => picks.push({ member_id: m.p.id, post_id: x.card.id, rank: i + 1 }));
          per.push({ p: m.p.id, picks: sc.map(x => x.card.id) });
        }
        const rIds = ranked.map(x => x.id);
        const RK = R.rankingOf(rIds, picks, new Map());
        const shares = new Map(ranked.map(card => [card.id, R.rankShare(RK, card.id)]));
        const rateable = ranked.filter(card => shares.get(card.id).rankers > 0);
        let ratedById = {};
        if (rateable.length >= 2) {
          const pts = Object.fromEntries(rateable.map(card => [card.id, shares.get(card.id).points]));
          if (opt.tieRandom) {
            const perm = rateable.map((card, i) => ({ card, t: rng() })).sort((a, b) => a.t - b.t).map((x, i) => ({ card: x.card, tmp: i + 1 }));
            const proxies = perm.map(x => ({ id: x.tmp, ts_mu: x.card.ts_mu, ts_sigma: x.card.ts_sigma })), pp = Object.fromEntries(perm.map(x => [x.tmp, pts[x.card.id]]));
            const out = B.rateByPoints(proxies, pp); out.forEach((o, i) => { ratedById[perm[i].card.id] = { id: perm[i].card.id, mu: o.mu, sigma: o.sigma }; });
          } else ratedById = Object.fromEntries(B.rateByPoints(rateable, pts).map(r => [r.id, r]));
          const vals = rateable.map(card => pts[card.id]); const sortedV = vals.slice().sort((a, b) => b - a);
          stats.ranksRooms++; if (new Set(vals).size < vals.length) stats.tieSameRooms++; if (vals.filter(v => v === 0).length >= 2) stats.tieZeroRooms++;
        } else if (rateable.length === 1) { stats.singleRooms++; stats.passNoRate++; }
        for (const card of ranked) {
          const h = shares.get(card.id), rated = ratedById[card.id];
          const cnt = { firsts: 0, seconds: 0, thirds: 0 };
          for (const x of picks) if (x.post_id === card.id) { if (x.rank === 1) cnt.firsts++; else if (x.rank === 2) cnt.seconds++; else cnt.thirds++; }
          const next = R.applyRanking(card, { ...h, countPass: h.rankers > 0, mu: rated ? rated.mu : undefined, sigma: rated ? rated.sigma : undefined, ...cnt });
          Object.assign(card, next); card.rooms += h.rankers > 0 ? 1 : 0;
        }
        events.push({ w, c: c.id, shown: rIds, per });
        if (ranked.filter(x => x.idea.ai).length >= 2) stats.childRooms2++;
      }
    }
    weekly.push({ w, bubbles: nB, pool: pool.length, seated: circles.reduce((a, c) => a + c.members.length, 0), quiet: circles.filter(c => c.quiet).length, sizes: circles.reduce((o, c) => { o[c.members.length] = (o[c.members.length] || 0) + 1; return o; }, {}), fwd: weekFwd });
    // ---- near-duplicate merge, once after the week's hearings (real function, shimmed q)
    const nm = await R.mergePendingCxCards(q);
    weekly[weekly.length - 1].merges = nm;
    // ---- week board snapshot
    const bd = R.boardsOf(cards.filter(c => !opt.gate2 || c.gateOk)); const top = bd.established.slice(0, 10);
    boardLog.push({ w, top: top.map(c => c.id), n: bd.established.length });
    if ([10, 20, 33].includes(w)) snaps[w] = bd.established.slice(0, 40).map(c => ({ id: c.id, mu: c.ts_mu, sigma: c.ts_sigma, score: R.scoreOf(c), q: c.idea.q, concept: c.idea.concept, passes: c.ranking_passes }));
  }
  return { cards, byId, events, weekly, mergeLog, boardLog, snaps, stats, sizeStats, childLog, lostIdeas, hearingLog, resolve, world, opt };
}
