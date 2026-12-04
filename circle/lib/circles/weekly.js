// Weekly confirmation, ideas given at confirmation, translation of those ideas, and the safe near-duplicate merge
// (Kevin, 4 Dec 2026: the ranking package, PA ranking-package-20261204).
//
// CONFIRMATION. Nobody is drawn on a standing "always available" setting any more. Each week a person confirms with
// one of two choices: "I have an idea to share" or "I'm here to judge". Confirmations for
// week n close 24 hours before week n opens (Thursday 9:00 AM AWST). Only people who confirmed for week n are drawn.
// "Keep me available every week" now means: send me a one-tap reminder each week. It never seats anyone by itself.
// Up to four people left over in a stream are confirmed for the next week automatically: they are first in line.
//
// READER TRANSLATION (switch OFF until Kevin approves a price). The bubble's existing "translate" button can use a
// translation provider (DeepL, Google or Azure) instead of the AI gateway: CIRCLES_TRANSLATE=provider plus
// CIRCLES_TRANSLATE_PROVIDER and that provider's key. Read-only: it never changes what anyone wrote.
//
// SAFE MERGE. The near-duplicate merge is its own step: only new ideas are checked, against a prefiltered list,
// within a time budget, and progress is saved (merge_checked_at), so a large week can never stop the weekly fade.
import { weekOpens, TOTAL_WEEKS } from './time.js';
import { isNearDuplicate, normalizeIdeaText, MU, SIGMA } from './practice-method-b.js';

const HOUR = 36e5, DAY = 864e5;
export const CONFIRM_CUTOFF_H = 24;
/** When confirmations for week n close: 24 hours before week n opens. */
export function confirmCutoff(n) { return new Date(+weekOpens(n) - CONFIRM_CUTOFF_H * HOUR); }
/** The week a confirmation made now counts for: the first week whose cutoff has not passed (null after the last). */
export function confirmWeek(now = new Date()) {
  for (let n = 1; n <= TOTAL_WEEKS; n++) if (+now < +confirmCutoff(n)) return n;
  return null;
}

export const WEEKLY_SCHEMA = [
`CREATE TABLE IF NOT EXISTS cx_confirm(
  week_no INT NOT NULL,
  person_id INT NOT NULL REFERENCES cx_people(id) ON DELETE CASCADE,
  role TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'self',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (week_no, person_id))`,
`CREATE INDEX IF NOT EXISTS cx_confirm_person ON cx_confirm(person_id)`,
`ALTER TABLE cx_people ADD COLUMN IF NOT EXISTS confirm_reminded_week INT`,
`ALTER TABLE cx_ideas ADD COLUMN IF NOT EXISTS nd_count INT NOT NULL DEFAULT 0`,
`ALTER TABLE cx_ideas ADD COLUMN IF NOT EXISTS was_carried BOOLEAN NOT NULL DEFAULT FALSE`,
`ALTER TABLE cx_ideas ADD COLUMN IF NOT EXISTS votes_cast INT`,
`ALTER TABLE cx_cards ADD COLUMN IF NOT EXISTS merge_checked_at TIMESTAMPTZ`
];

// ---------- confirmation ----------
export const ROLES = ['idea', 'judge'];
export const CONFIRM_MSG = {
  closed: 'Confirmations for the 33 weeks have closed.',
  role: 'Please choose “I have an idea to share” or “I’m here to judge”.',
  paused: 'Your place is paused. Come back first, then confirm.'
};
/** Confirm a person for the coming week (upsert). Returns { ok, week, role } or { error }. */
export async function confirmFor(q, person, { role, now = new Date(), source = 'self' } = {}) {
  const week = confirmWeek(now);
  if (!week) return { error: CONFIRM_MSG.closed };
  if (!ROLES.includes(role)) return { error: CONFIRM_MSG.role };
  if (person.status && person.status !== 'active') return { error: CONFIRM_MSG.paused };
  await q(`INSERT INTO cx_confirm(week_no, person_id, role, source, created_at, updated_at) VALUES($1,$2,$3,$4,$5::timestamptz,$5::timestamptz)
    ON CONFLICT (week_no, person_id) DO UPDATE SET role=EXCLUDED.role, source=EXCLUDED.source, updated_at=EXCLUDED.updated_at`,
    [week, person.id, role, source, now.toISOString()]);
  await q(`UPDATE cx_people SET avail_for_week=$2, in_pool=TRUE WHERE id=$1`, [person.id, week]);
  return { ok: true, week, role };
}
/** Withdraw a confirmation for the coming week (only before the cutoff, only if not yet seated). */
export async function unconfirm(q, person, { now = new Date() } = {}) {
  const week = confirmWeek(now);
  if (!week) return { ok: true };
  await q(`DELETE FROM cx_confirm WHERE week_no=$1 AND person_id=$2`, [week, person.id]);
  await q(`UPDATE cx_people SET avail_for_week=NULL WHERE id=$1 AND avail_for_week=$2`, [person.id, week]);
  return { ok: true, week };
}
export async function confirmationOf(q, personId, week) {
  if (!week) return null;
  return (await q(`SELECT * FROM cx_confirm WHERE week_no=$1 AND person_id=$2`, [week, personId]))[0] || null;
}
/** How many people have confirmed for week n so far (for the place page), and how many of them have an idea. */
export async function confirmCount(q, week) {
  if (!week) return { people: 0, ideas: 0 };
  const r = (await q(`SELECT count(*)::int people, count(*) FILTER (WHERE k.role='idea')::int ideas FROM cx_confirm k JOIN cx_people p ON p.id=k.person_id
    WHERE k.week_no=$1 AND p.status='active' AND NOT p.is_test`, [week]))[0];
  return r || { people: 0, ideas: 0 };
}
/** Carry the confirmation of people left waiting at a draw to the next week (they are first in line). */
export async function carryWaiting(q, week, personIds, now = new Date()) {
  if (!personIds.length || week >= TOTAL_WEEKS) return 0;
  const r = await q(`INSERT INTO cx_confirm(week_no, person_id, role, source, created_at, updated_at)
      SELECT $1, k.person_id, k.role, 'waiting', $3::timestamptz, $3::timestamptz
      FROM cx_confirm k WHERE k.week_no=$2 AND k.person_id = ANY($4::int[])
    ON CONFLICT (week_no, person_id) DO NOTHING RETURNING person_id`, [week + 1, week, now.toISOString(), personIds]);
  await q(`UPDATE cx_people SET avail_for_week=$2 WHERE id = ANY($1::int[])`, [personIds, week + 1]);
  return r.length;
}
/** People who asked for a weekly reminder and have not confirmed for week n (nor been reminded for it). */
export async function dueReminders(q, week) {
  return q(`SELECT p.id, p.email, p.name, p.lang, p.kind FROM cx_people p
    WHERE p.avail_standing AND p.status='active' AND NOT p.is_test AND COALESCE(p.confirm_reminded_week,0) < $1
      AND NOT EXISTS (SELECT 1 FROM cx_confirm k WHERE k.week_no=$1 AND k.person_id=p.id) ORDER BY p.id`, [week]);
}

// ---------- reader translation (OFF until approved) ----------
/** Which provider the room's translate button would use. Off unless CIRCLES_TRANSLATE=provider and that provider's key is set. */
export function translateProvider(env = process.env) {
  if (env.CIRCLES_TRANSLATE !== 'provider') return null;
  const p = (env.CIRCLES_TRANSLATE_PROVIDER || '').toLowerCase();
  if (p === 'deepl' && env.DEEPL_API_KEY) return 'deepl';
  if (p === 'google' && env.GOOGLE_TRANSLATE_API_KEY) return 'google';
  if (p === 'azure' && env.AZURE_TRANSLATOR_KEY) return 'azure';
  return null;
}
export const translationOn = (env = process.env) => !!translateProvider(env);
const DEEPL_LANG = { en: 'EN-GB', pt: 'PT-PT', zh: 'ZH-HANS' };
/** One provider call: many texts into one target language. Returns translated strings in order. */
export async function callProvider(provider, texts, target, { env = process.env, fetchImpl = fetch } = {}) {
  const ctl = AbortSignal.timeout ? AbortSignal.timeout(20000) : undefined;
  if (provider === 'deepl') {
    const host = String(env.DEEPL_API_KEY).endsWith(':fx') ? 'api-free.deepl.com' : 'api.deepl.com';
    const r = await fetchImpl(`https://${host}/v2/translate`, { method: 'POST', signal: ctl, headers: { Authorization: `DeepL-Auth-Key ${env.DEEPL_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: texts, target_lang: DEEPL_LANG[target] || target.toUpperCase() }) });
    if (!r.ok) throw new Error('deepl ' + r.status);
    return (await r.json()).translations.map(x => x.text);
  }
  if (provider === 'google') {
    const r = await fetchImpl(`https://translation.googleapis.com/language/translate/v2?key=${encodeURIComponent(env.GOOGLE_TRANSLATE_API_KEY)}`, { method: 'POST', signal: ctl, headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ q: texts, target: target === 'zh' ? 'zh-CN' : target, format: 'text' }) });
    if (!r.ok) throw new Error('google ' + r.status);
    return (await r.json()).data.translations.map(x => x.translatedText);
  }
  if (provider === 'azure') {
    const r = await fetchImpl(`https://api.cognitive.microsofttranslator.com/translate?api-version=3.0&to=${target === 'zh' ? 'zh-Hans' : target}`, { method: 'POST', signal: ctl,
      headers: { 'Ocp-Apim-Subscription-Key': env.AZURE_TRANSLATOR_KEY, ...(env.AZURE_TRANSLATOR_REGION ? { 'Ocp-Apim-Subscription-Region': env.AZURE_TRANSLATOR_REGION } : {}), 'Content-Type': 'application/json' },
      body: JSON.stringify(texts.map(text => ({ text }))) });
    if (!r.ok) throw new Error('azure ' + r.status);
    return (await r.json()).map(x => x.translations[0].text);
  }
  throw new Error('no provider');
}
// ---------- safe merge ----------
const toks = s => new Set(normalizeIdeaText(s).split(' ').filter(w => w.length > 2));
/** Check only ideas not yet checked against every active idea, cheapest tests first, within a time budget.
 *  Progress is saved on each card (merge_checked_at), so the next run carries on where this one stopped.
 *  The older idea keeps its number when two match equally. Returns { checked, merged, remaining }. */
export async function mergeStep(q, { budgetMs = 15000, now = new Date(), merge } = {}) {
  const start = Date.now();
  const fresh = await q(`SELECT id FROM cx_cards WHERE merge_checked_at IS NULL AND status='active' AND merged_into IS NULL ORDER BY id`);
  if (!fresh.length) return { checked: 0, merged: 0, remaining: 0 };
  const all = await q(`SELECT id, body, parent_id, ranking_passes FROM cx_cards WHERE status='active' AND merged_into IS NULL ORDER BY id`);
  const byNorm = new Map(), meta = new Map();
  for (const c of all) {
    const n = normalizeIdeaText(c.body); const t = toks(c.body);
    meta.set(c.id, { ...c, n, t, len: n ? n.split(' ').filter(w => w.length > 2).length : 0, gone: false });
    if (n && !byNorm.has(n)) byNorm.set(n, []);
    if (n) byNorm.get(n).push(c.id);
  }
  let checked = 0, merged = 0;
  const done = [];
  for (const { id } of fresh) {
    if (Date.now() - start > budgetMs) break;
    const me = meta.get(id);
    checked++; done.push(id);
    if (!me || me.gone || me.parent_id || !me.n) continue;
    let hit = (byNorm.get(me.n) || []).find(o => o !== id && !meta.get(o).gone);
    if (!hit && me.len >= 8) {
      for (const o of meta.values()) {
        if (o.id === id || o.gone || o.len < 8) continue;
        const a = me.t.size, b = o.t.size; if (!a || !b || Math.min(a, b) / Math.max(a, b) < 0.85) continue; // Jaccard can't reach 0.85
        if (isNearDuplicate(me.body, o.body)) { hit = o.id; break; }
      }
    }
    if (!hit) continue;
    const other = meta.get(hit);
    if (other.parent_id) continue;
    const r = await merge(q, id, hit);
    if (r) { merged++; meta.get(r.mergedId).gone = true; }
  }
  for (let i = 0; i < done.length; i += 1000) await q(`UPDATE cx_cards SET merge_checked_at=$2::timestamptz WHERE id = ANY($1::int[])`, [done.slice(i, i + 1000), now.toISOString()]);
  const left = (await q(`SELECT count(*)::int n FROM cx_cards WHERE merge_checked_at IS NULL AND status='active' AND merged_into IS NULL`))[0].n;
  return { checked, merged, remaining: left };
}
export { MU, SIGMA, DAY };
