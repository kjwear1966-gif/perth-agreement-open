/** Method B: used by the practice rounds and by the live 33-week path in rise.js.
 *  TrueSkill (mu-3sigma) + modest bridging bonus + Thompson sampling + late-idea
 *  guarantee (a new idea is seen in at least NEW_IDEA_MIN_ROOMS rooms before its
 *  score is treated as settled). Parameters match the 4 Dec 2026 sandbox rerun
 *  (tau = 25/40, one TrueSkill update per bubble).
 */
import { rate as tsRate, MU, SIGMA, TAU, createRating } from './practice-trueskill.js';

export { MU, SIGMA, TAU, createRating };
export const NEW_IDEA_MIN_ROOMS = 5;
export const APPEAR_CAP = 0.40;
const POINTS = [0, 3, 2, 1];

export const REGIONS = ['africa', 'americas', 'asia', 'europe', 'oceania'];
export const SECTORS = ['public', 'civic', 'business', 'education', 'faith'];
export const REGION_LABELS = {
  africa: 'Africa', americas: 'Americas', asia: 'Asia', europe: 'Europe', oceania: 'Oceania'
};
export const SECTOR_LABELS = {
  public: 'Public service', civic: 'Community and civic life', business: 'Business',
  education: 'Education', faith: 'Faith'
};

export const LENSES = [
  { id: 'people_affected', name: 'People affected', question: 'What would someone who goes hungry say about this?', first: true },
  { id: 'evidence', name: 'Evidence', question: 'What evidence supports or weakens this idea?' },
  { id: 'ethics', name: 'Ethics', question: 'Who could be harmed, and is anyone left without a voice?' },
  { id: 'economics', name: 'Economics', question: 'Could this be funded, and who would pay?' },
  { id: 'practicality', name: 'Practicality', question: 'Who would carry this out, and what would get in the way?' },
  { id: 'culture', name: 'Culture', question: 'How would this sit with different cultures and traditions?' },
  { id: 'future', name: 'Future generations', question: 'What would this mean for children not yet born?' }
];

export const SCHEMA_SQL = [
  `ALTER TABLE pxa_ideas ADD COLUMN IF NOT EXISTS ts_mu DOUBLE PRECISION NOT NULL DEFAULT 25`,
  `ALTER TABLE pxa_ideas ADD COLUMN IF NOT EXISTS ts_sigma DOUBLE PRECISION NOT NULL DEFAULT 8.333333333333334`,
  `ALTER TABLE pxa_ideas ADD COLUMN IF NOT EXISTS rank_1 INT NOT NULL DEFAULT 0`,
  `ALTER TABLE pxa_ideas ADD COLUMN IF NOT EXISTS rank_2 INT NOT NULL DEFAULT 0`,
  `ALTER TABLE pxa_ideas ADD COLUMN IF NOT EXISTS rank_3 INT NOT NULL DEFAULT 0`,
  `ALTER TABLE pxa_ideas ADD COLUMN IF NOT EXISTS merged_into INT`,
  `ALTER TABLE pxa_ideas ADD COLUMN IF NOT EXISTS regions TEXT[] NOT NULL DEFAULT '{}'`,
  `ALTER TABLE pxa_ideas ADD COLUMN IF NOT EXISTS sectors TEXT[] NOT NULL DEFAULT '{}'`,
  `ALTER TABLE pxa_ideas ADD COLUMN IF NOT EXISTS objection TEXT`,
  `ALTER TABLE pxa_sessions ADD COLUMN IF NOT EXISTS region TEXT`,
  `ALTER TABLE pxa_sessions ADD COLUMN IF NOT EXISTS sector TEXT`,
  `CREATE TABLE IF NOT EXISTS pxa_merge_log(id SERIAL PRIMARY KEY, from_id INT, into_id INT, from_body TEXT NOT NULL, into_body TEXT NOT NULL, reason TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now())`
];

export function passesOf(c) { return c.ranking_passes || c.rank_passes || 0; }
export function isSettled(c) { return passesOf(c) >= NEW_IDEA_MIN_ROOMS; }
export function ratingOf(c) {
  const mu = c.ts_mu != null ? +c.ts_mu : (c.mu != null ? +c.mu : MU);
  const sigma = c.ts_sigma != null ? +c.ts_sigma : (c.sigma != null ? +c.sigma : SIGMA);
  return { mu, sigma };
}

/** Modest bridging bonus. Categories are optional and coarse. Only the aggregate is published. */
export function bridgingBonus(c) {
  const regions = new Set((c.regions || []).filter(Boolean));
  const sectors = new Set((c.sectors || []).filter(Boolean));
  const clusters = new Set((c.clusters || []).filter(Boolean));
  const breadth = ((Math.min(regions.size, 5) / 5) + (Math.min(sectors.size, 4) / 4) + (Math.min(clusters.size, 5) / 5)) / 3;
  const cross = Math.min(1, 0.25 * (c.cross_pairs || 0));
  const bonus = 2 * breadth + 1.5 * cross;
  return { bonus, breadth, regions: regions.size, sectors: sectors.size, cross };
}

export function publicScore(c) {
  const { mu, sigma } = ratingOf(c);
  return mu - 3 * sigma + bridgingBonus(c).bonus;
}

export function appearanceCap(roomsSoFar = 0) {
  return Math.max(2, Math.ceil(APPEAR_CAP * ((+roomsSoFar || 0) + 3)));
}

export function mulberry32(a) {
  let s = (a >>> 0) || 1;
  return function () {
    s |= 0; s = (s + 0x6D2B79F5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function gauss(rng) {
  const u = Math.max(rng(), 1e-12), v = Math.max(rng(), 1e-12);
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

/** Thompson sampling, with unsettled (late) ideas seated first until they have NEW_IDEA_MIN_ROOMS. */
export function thompsonSelect(pool, n, rng, appear = {}, roomsSoFar = 0) {
  if (!pool.length || n <= 0) return [];
  const cap = appearanceCap(roomsSoFar);
  const picked = [], used = new Set();
  const unsettled = pool.filter(c => !isSettled(c))
    .sort((a, b) => (passesOf(a) - passesOf(b)) || ((b.id - a.id)) || 0);
  const reserved = pool.some(isSettled) && n >= 2 ? 1 : 0;
  const underCap = c => (appear[c.id] || 0) < cap;
  for (const c of unsettled.filter(underCap)) {
    if (picked.length >= n - reserved) break;
    picked.push(c); used.add(c.id);
  }
  // If every unsettled idea is already at the appearance cap, still seat them so the five-room guarantee holds.
  if (picked.length < n - reserved) {
    for (const c of unsettled) {
      if (used.has(c.id)) continue;
      if (picked.length >= n - reserved) break;
      picked.push(c); used.add(c.id);
    }
  }
  const rest = pool.filter(c => !used.has(c.id));
  const ranked = rest.map(c => {
    const { mu, sigma } = ratingOf(c);
    const { bonus } = bridgingBonus(c);
    const over = (appear[c.id] || 0) < cap ? 0 : -8;
    return { c, s: (mu + gauss(rng) * sigma) + 0.35 * bonus + over };
  });
  ranked.sort((a, b) => b.s - a.s);
  for (const { c } of ranked) {
    if (picked.length >= n) break;
    picked.push(c); used.add(c.id);
  }
  if (picked.length < n) {
    for (const c of pool) {
      if (used.has(c.id)) continue;
      picked.push(c); used.add(c.id);
      if (picked.length >= n) break;
    }
  }
  return picked.slice(0, n);
}

/** One TrueSkill update from a bubble's combined 1st/2nd/3rd points. Ties broken by id. */
export function rateByPoints(carried, pointsById) {
  if (carried.length < 2) return carried.map(c => ({ id: c.id, ...ratingOf(c) }));
  const order = carried.slice().sort((a, b) => ((pointsById[b.id] || 0) - (pointsById[a.id] || 0)) || (a.id - b.id));
  const rated = tsRate(order.map(c => ratingOf(c)), order.map((_, i) => i));
  const byId = {};
  order.forEach((c, i) => { byId[c.id] = { id: c.id, mu: rated[i].mu, sigma: rated[i].sigma }; });
  return carried.map(c => byId[c.id]);
}

export function practiceBoards(cards) {
  const scored = cards.map(c => ({ ...c, score: publicScore(c) }))
    .sort((a, b) => (b.score - a.score) || (passesOf(b) - passesOf(a)) || (a.id - b.id));
  const established = scored.filter(isSettled).map((c, i) => ({ ...c, rank: i + 1, board: 'established' }));
  const testing = scored.filter(c => !isSettled(c)).map((c, i) => ({ ...c, rank: i + 1, board: 'testing' }));
  return { established, testing };
}

export function normPracticeEmail(e) {
  const raw = String(e || '').trim().toLowerCase().slice(0, 160);
  const m = raw.match(/^([^\s@]+)@([^\s@]+\.[^\s@]{2,})$/);
  if (!m) return null;
  let user = m[1], domain = m[2];
  if (domain === 'googlemail.com') domain = 'gmail.com';
  if (domain === 'gmail.com') user = user.split('+')[0].replace(/\./g, '');
  // Providers where name+anything@ reaches the same inbox (4 Dec 2026): Outlook, iCloud, Fastmail and Proton.
  else if (PLUS_DOMAINS.has(domain)) user = user.split('+')[0] || user;
  return `${user}@${domain}`;
}
export const PLUS_DOMAINS = new Set(['outlook.com', 'hotmail.com', 'live.com', 'msn.com', 'outlook.com.au', 'hotmail.co.uk', 'live.com.au',
  'icloud.com', 'me.com', 'mac.com', 'fastmail.com', 'fastmail.fm', 'proton.me', 'protonmail.com', 'protonmail.ch', 'pm.me']);

export function normalizeIdeaText(s) {
  return String(s || '').toLowerCase().normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\u00c0-\u024f\u0400-\u04ff\u4e00-\u9fff\u3040-\u30ff\u0600-\u06ff\s]/g, ' ')
    .replace(/\s+/g, ' ').trim();
}
function tokens(s) { return normalizeIdeaText(s).split(' ').filter(w => w.length > 2); }
export function jaccard(a, b) {
  const A = new Set(tokens(a)), B = new Set(tokens(b));
  if (!A.size || !B.size) return 0;
  let inter = 0; for (const x of A) if (B.has(x)) inter++;
  return inter / new Set([...A, ...B]).size;
}
/** Cautious near-duplicate: exact normalised text, or high overlap on reasonably long ideas. */
export function isNearDuplicate(a, b) {
  const na = normalizeIdeaText(a), nb = normalizeIdeaText(b);
  if (!na || !nb) return false;
  if (na === nb) return true;
  const ta = tokens(a), tb = tokens(b);
  if (ta.length < 8 || tb.length < 8) return false;
  return jaccard(a, b) >= 0.85;
}

export async function maybeMergeNewIdea(q, idea) {
  if (!idea || !idea.id || idea.status !== 'active') return null;
  const others = await q(`SELECT * FROM pxa_ideas WHERE status='active' AND id<>$1 ORDER BY id`, [idea.id]);
  const hit = others.find(o => isNearDuplicate(idea.body, o.body));
  if (!hit) return null;
  const keeper = (hit.rank_passes || 0) >= (idea.rank_passes || 0) ? hit : idea;
  const other = keeper.id === hit.id ? idea : hit;
  const reason = normalizeIdeaText(idea.body) === normalizeIdeaText(hit.body)
    ? 'The same words, or the same words in another form.'
    : 'Very similar wording, treated as the same idea, with credit kept together.';
  await q(`UPDATE pxa_ideas SET
      rank_points = rank_points + $2, rank_even = rank_even + $3, rank_votes = rank_votes + $4,
      rank_passes = rank_passes + $5, seen_bubbles = seen_bubbles + $6,
      rank_1 = rank_1 + $7, rank_2 = rank_2 + $8, rank_3 = rank_3 + $9,
      regions = (SELECT ARRAY(SELECT DISTINCT unnest(COALESCE(regions, '{}') || $10::text[]))),
      sectors = (SELECT ARRAY(SELECT DISTINCT unnest(COALESCE(sectors, '{}') || $11::text[])))
    WHERE id=$1`, [
    keeper.id, other.rank_points || 0, other.rank_even || 0, other.rank_votes || 0,
    other.rank_passes || 0, other.seen_bubbles || 0,
    other.rank_1 || 0, other.rank_2 || 0, other.rank_3 || 0,
    other.regions || [], other.sectors || []
  ]);
  if ((other.rank_passes || 0) > (keeper.rank_passes || 0)) {
    await q(`UPDATE pxa_ideas SET ts_mu=$2, ts_sigma=$3 WHERE id=$1`, [keeper.id, other.ts_mu || MU, other.ts_sigma || SIGMA]);
  }
  await q(`UPDATE pxa_ideas SET status='merged', merged_into=$2 WHERE id=$1`, [other.id, keeper.id]);
  await q(`INSERT INTO pxa_merge_log(from_id, into_id, from_body, into_body, reason) VALUES($1,$2,$3,$4,$5)`,
    [other.id, keeper.id, other.body, keeper.body, reason]);
  return { keeperId: keeper.id, mergedId: other.id, reason };
}

export async function backfillTrueSkillIfNeeded(q) {
  const pending = (await q(`SELECT count(*)::int n FROM pxa_ideas WHERE rank_passes > 0 AND abs(ts_mu - 25) < 1e-9 AND abs(ts_sigma - $1) < 1e-9`, [SIGMA]))[0].n;
  const already = (await q(`SELECT count(*)::int n FROM pxa_ideas WHERE abs(ts_mu - 25) > 1e-6 OR abs(ts_sigma - $1) > 1e-6`, [SIGMA]))[0].n;
  if (!pending || already) {
    await backfillRankRecord(q);
    return false;
  }
  const sessions = await q(`SELECT id FROM pxa_sessions WHERE ranks_applied=TRUE ORDER BY id`);
  for (const s of sessions) {
    const carried = await q(`SELECT i.id, i.ts_mu, i.ts_sigma FROM pxa_session_carried c JOIN pxa_ideas i ON i.id=c.idea_id WHERE c.session_id=$1`, [s.id]);
    if (carried.length < 2) continue;
    const picks = await q(`SELECT idea, rank FROM pxa_ranks WHERE session_id=$1`, [s.id]);
    const pts = Object.fromEntries(carried.map(c => [c.id, 0]));
    for (const p of picks) if (p.idea in pts) pts[p.idea] += POINTS[p.rank] || 0;
    const updated = rateByPoints(carried, pts);
    for (const u of updated) await q(`UPDATE pxa_ideas SET ts_mu=$2, ts_sigma=$3 WHERE id=$1`, [u.id, u.mu, u.sigma]);
  }
  await backfillRankRecord(q);
  return true;
}

async function backfillRankRecord(q) {
  await q(`UPDATE pxa_ideas i SET
      rank_1 = COALESCE(s.r1, 0), rank_2 = COALESCE(s.r2, 0), rank_3 = COALESCE(s.r3, 0)
    FROM (
      SELECT idea,
        count(*) FILTER (WHERE rank=1)::int r1,
        count(*) FILTER (WHERE rank=2)::int r2,
        count(*) FILTER (WHERE rank=3)::int r3
      FROM pxa_ranks GROUP BY idea
    ) s
    WHERE i.id = s.idea AND i.rank_1 = 0 AND i.rank_2 = 0 AND i.rank_3 = 0`);
}

export function suggestLenses(body = '') {
  const t = String(body).toLowerCase();
  const hits = new Set(['people_affected']);
  if (/(evidence|study|data|proof|research|measure|report)/.test(t)) hits.add('evidence');
  if (/(right|dignity|fair|harm|ethic|justice|voice)/.test(t)) hits.add('ethics');
  if (/(fund|pay|cost|tax|money|econom|price|ledger)/.test(t)) hits.add('economics');
  if (/(deliver|carry|implement|practical|law|legal|government|work)/.test(t)) hits.add('practicality');
  if (/(culture|tradition|faith|language|custom)/.test(t)) hits.add('culture');
  if (/(child|future|generation|born|tomorrow)/.test(t)) hits.add('future');
  const rest = LENSES.map(l => l.id).filter(id => id !== 'people_affected');
  for (const id of rest) {
    if (hits.size >= 3) break;
    hits.add(id);
  }
  return LENSES.filter(l => hits.has(l.id)).slice(0, 3);
}

export function scorecardHtml(c, { T = (s, v) => s, esc = s => String(s), lang = 'en' } = {}) {
  const seen = passesOf(c);
  const settled = isSettled(c);
  const rec = `${c.rank_1 || 0} / ${c.rank_2 || 0} / ${c.rank_3 || 0}`;
  const br = bridgingBonus(c);
  const breadth = (br.regions || br.sectors)
    ? T('Heard in {r} regions and {s} walks of life', { r: br.regions, s: br.sectors })
    : '';
  const obj = (c.objection && String(c.objection).trim())
    ? `<p class="sc-obj"><strong>${T('Recorded objection')}</strong> ${esc(c.objection)}</p>` : '';
  const shown = suggestLenses(c.body);
  const shownIds = new Set(shown.map(l => l.id));
  const hidden = LENSES.filter(l => !shownIds.has(l.id));
  const lensItem = l => `<li><strong>${T(l.name)}.</strong> ${T(l.question)}</li>`;
  const ethics = /ethic|harm|dignity|rights/.test(String(c.objection || ''))
    ? `<p class="sc-eth">${T('A serious ethics concern has been recorded. It is shown here; it does not move this idea’s place.')}</p>` : '';
  return `<div class="scard">
    <p class="sc-meta">${settled ? T('Seen by {n} practice groups', { n: seen }) : T('Still being seen · {n} of {m} groups so far, then its score settles.', { n: seen, m: NEW_IDEA_MIN_ROOMS })}</p>
    <p class="sc-rec">${T('Rank record (1st / 2nd / 3rd): {r}', { r: rec })}</p>
    ${breadth ? `<p class="sc-br">${esc(breadth)}</p>` : ''}
    ${obj}${ethics}
    <p class="sc-lens-h">${T('Optional lenses. These are questions to think with. They are never averaged and they never change an idea’s place.')}</p>
    <ul class="sc-lenses">${shown.map(lensItem).join('')}</ul>
    ${hidden.length ? `<details class="sc-more"><summary>${T('More lenses')}</summary><ul class="sc-lenses">${hidden.map(lensItem).join('')}</ul></details>` : ''}
  </div>`;
}

export function scorecardCss() {
  return `.scard{margin:.6rem 0 0;padding:.7rem .85rem;border:1px solid #d7dee6;border-radius:12px;background:#fff;color:#1a1a1a;font-size:.95rem;line-height:1.5}
.scard p,.scard li{margin:.25rem 0;color:#1a1a1a}
.scard a{color:#18324a;font-weight:700;text-decoration:underline}
.sc-lens-h,.sc-obj,.sc-eth{margin-top:.5rem}
.sc-eth{font-weight:700}
.sc-lenses{margin:.25rem 0 .2rem;padding-left:1.2rem}
.sc-more{margin-top:.35rem}
.sc-more>summary{cursor:pointer;color:#18324a;font-weight:700;text-decoration:underline;list-style:none}
.sc-more>summary::-webkit-details-marker{display:none}`;
}

export function mergeLogPage({ lang = 'en', rows = [], T = s => s, esc = s => String(s), layout, closeBtn, CLOSE_JS, CSS }) {
  const list = rows.length
    ? `<ol class="mlog">${rows.map(r => `<li><p>${esc(r.reason)}</p><p dir="auto"><strong>${T('Kept.')}</strong> ${esc(r.into_body)}</p><p dir="auto"><strong>${T('Merged in, with credit.')}</strong> ${esc(r.from_body)}</p><p class="quiet">${esc(r.created_at ? String(r.created_at) : '')}</p></li>`).join('')}</ol>`
    : `<p>${T('No practice ideas have been merged yet.')}</p>`;
  return layout({
    title: T('Practice idea merges'), lang, current: 'practice', noindex: false,
    body: `<style>${CSS}${scorecardCss()}
.mlog{padding-left:1.2rem}.mlog li{margin:0 0 1.1rem}.quiet{color:#36414c;font-size:.95rem}</style>
<section class="sect"><div class="pxa">
<p class="pxe">${T('Practice bubbles')}</p>
<h1>${T('When two practice ideas are treated as one')}</h1>
<p class="lead">${T('If two practice ideas are the same, or almost the same, they are kept together and the credit is combined. This log is public.')}</p>
${list}
<p><a href="/practice/ai/ideas">${T('Back to the practice board')}</a></p>
</div></section>`,
    scripts: CLOSE_JS || ''
  });
}

export function categoriesFromBody(b = {}) {
  const region = REGIONS.includes(String(b.region || '').toLowerCase()) ? String(b.region).toLowerCase() : null;
  const sector = SECTORS.includes(String(b.sector || '').toLowerCase()) ? String(b.sector).toLowerCase() : null;
  return { region, sector };
}

export function categoryFieldsHtml({ T = s => s, esc = s => String(s) } = {}) {
  const ropts = ['<option value="">' + T('Prefer not to say') + '</option>']
    .concat(REGIONS.map(r => `<option value="${r}">${T(REGION_LABELS[r])}</option>`)).join('');
  const sopts = ['<option value="">' + T('Prefer not to say') + '</option>']
    .concat(SECTORS.map(s => `<option value="${s}">${T(SECTOR_LABELS[s])}</option>`)).join('');
  return `<div class="field"><label for="pxa-region">${T('Region')} <span class="muted">${T('(optional)')}</span></label>
<select id="pxa-region" name="region">${ropts}</select>
<p class="muted">${T('Used only as a combined picture of how widely an idea has been heard, never to name you.')}</p></div>
<div class="field"><label for="pxa-sector">${T('Walk of life')} <span class="muted">${T('(optional)')}</span></label>
<select id="pxa-sector" name="sector">${sopts}</select></div>`;
}
