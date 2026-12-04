// Twelve languages. English is the authoritative text; other languages fall back to English
// string by string. Shared phrases match the homepage (main-site/<lang>/index.html).
import BASE from './i18n-data.json' with { type: 'json' };
// Extra strings added 19 Nov 2026 (review fixes). Source: scripts/build_i18n_extra.py.
import EXTRA from './i18n-extra.json' with { type: 'json' };
// 'How the best ideas rise' (19 Nov 2026), shared wording with the homepage.
import RISE from './i18n-rise.json' with { type: 'json' };
// Idea-development relay (20 Nov 2026, machine-written, not yet native-reviewed). Source: scripts/build_i18n_relay.py.
import RELAY from './i18n-relay.json' with { type: 'json' };
// Invite, open-bubble and waiting strings (22 Nov 2026). MACHINE-WRITTEN by scripts/build_i18n_bubbles.py,
// not yet reviewed by native speakers. Wording rules: "anyone", "bubble", never a guaranteed seat.
import BUBBLES from './i18n-bubbles.json' with { type: 'json' };
const { _note: _bubblesNote, ...BUBBLE_STRINGS } = BUBBLES;
// Practice round + Founding Participant certificate (22 Nov 2026). MACHINE-WRITTEN by scripts/build_i18n_practice.py,
// not yet reviewed by native speakers.
import PRACTICE from './i18n-practice.json' with { type: 'json' };
const { _note: _practiceNote, ...PRACTICE_STRINGS } = PRACTICE;
// Anonymous bubbles + Yes / No idea cards (22 Nov 2026). MACHINE-WRITTEN by scripts/build_i18n_anon.py,
// not yet reviewed by native speakers.
import ANON from './i18n-anon.json' with { type: 'json' };
const { _note: _anonNote, ...ANON_STRINGS } = ANON;
// Short How-the-33-weeks page, privacy and safety, honest notices (23 Nov 2026). MACHINE-WRITTEN by
// scripts/build_i18n_rules.py, not yet reviewed by native speakers.
import RULES from './i18n-rules.json' with { type: 'json' };
const { _note: _rulesNote, ...RULES_STRINGS } = RULES;
// Retired English keys (23 Nov 2026): wording Kevin did not decide. Not shipped to the browser.
import RETIRED_LIST from './i18n-retired.json' with { type: 'json' };
const RETIRED = new Set(RETIRED_LIST);
// Numbered ideas, one new idea a week, the AI practice bubble and the week 1 / week 2 example (23 Nov 2026).
// MACHINE-WRITTEN (scripts/build_i18n_ideas.py and hand edits), not yet reviewed by native speakers.
import IDEAS from './i18n-ideas.json' with { type: 'json' };
const { _note: _ideasNote, ...IDEA_STRINGS } = IDEAS;
// Strings new or changed when the three branches were combined (23 Nov 2026). MACHINE-WRITTEN by
// scripts/build_i18n_combined.py, not yet reviewed by native speakers. It only adds keys no other file carries.
import COMBINED from './i18n-combined.json' with { type: 'json' };
const { _note: _combinedNote, ...COMBINED_STRINGS } = COMBINED;
// An author sharing their own idea publicly (23 Nov 2026). MACHINE-WRITTEN by scripts/build_i18n_share.py,
// not yet reviewed by native speakers. It only adds keys no other file carries.
import SHARE from './i18n-share.json' with { type: 'json' };
const { _note: _shareNote, ...SHARE_STRINGS } = SHARE;
// One bubble per person per week, and AI bubbles (23 Nov 2026). MACHINE-WRITTEN by scripts/build_i18n_ai.py,
// not yet reviewed by native speakers.
import AIB from './i18n-ai.json' with { type: 'json' };
const { _note: _aiNote, ...AI_STRINGS } = AIB;
// Ranking for oxygen (23 Nov 2026): ideas from earlier bubbles are ranked 1st, 2nd and 3rd. MACHINE-WRITTEN by
// scripts/build_i18n_rank.py, not yet reviewed by native speakers.
import RANK from './i18n-rank.json' with { type: 'json' };
const { _note: _rankNote, ...RANK_STRINGS } = RANK;
// Optional "Show my region" (23 Nov 2026). MACHINE-WRITTEN by scripts/build_i18n_region.py, not yet reviewed by native speakers.
import REGION from './i18n-region.json' with { type: 'json' };
const { _note: _regionNote, ...REGION_STRINGS } = REGION;
// Voluntary-participation clarity above the join buttons, and one reassurance line below (24 Nov 2026, Kevin t1183u).
// Source: scripts/build_i18n_clarity.py. Hand-written, gateway-checked, not yet native-reviewed.
import CLARITY from './i18n-clarity.json' with { type: 'json' };
const { _note: _clarityNote, ...CLARITY_STRINGS } = CLARITY;
// Two-card join page (26 Nov 2026, Kevin). MACHINE-WRITTEN short strings, not yet native-reviewed.
import JOIN_SIMPLE from './i18n-join-simple.json' with { type: 'json' };
const { _note: _joinSimpleNote, ...JOIN_SIMPLE_STRINGS } = JOIN_SIMPLE;
// Minimal first screen of the join page (3 Dec 2026, Kevin). Hand-written, not yet native-reviewed.
import JOIN_MIN from './i18n-join-minimal.json' with { type: 'json' };
const { _note: _joinMinNote, ...JOIN_MIN_STRINGS } = JOIN_MIN;
// Thought Bubbles section on How the 33 weeks work (3 Dec 2026, Kevin t1604u). Hand-written, not yet native-reviewed.
import TBSEC from './i18n-tb-section.json' with { type: 'json' };
import REVIEWIMP from './i18n-review-improvements.json' with { type: 'json' };
const { _note: _reviewImpNote, ...REVIEWIMP_STRINGS } = REVIEWIMP;
const { _note: _tbSecNote, ...TBSEC_STRINGS } = TBSEC;
// The short rules page comes last, so its wording wins wherever both files carry a key.
// Weekly confirmation, fives only and no self-vote (4 Dec 2026). Hand-written, not yet native-reviewed.
import WEEKLY from './i18n-weekly.json' with { type: 'json' };
const { _note: _weeklyNote, ...WEEKLY_STRINGS } = WEEKLY;
const DATA = { ...BASE, ...EXTRA, ...RISE, ...RELAY, ...BUBBLE_STRINGS, ...PRACTICE_STRINGS, ...ANON_STRINGS, ...IDEA_STRINGS, ...COMBINED_STRINGS, ...SHARE_STRINGS, ...AI_STRINGS, ...RULES_STRINGS, ...RANK_STRINGS, ...REGION_STRINGS, ...CLARITY_STRINGS, ...JOIN_SIMPLE_STRINGS, ...JOIN_MIN_STRINGS, ...TBSEC_STRINGS, ...REVIEWIMP_STRINGS , ...WEEKLY_STRINGS };

export const LANGS = { en: 'English', fr: 'Français', es: 'Español', ar: 'العربية', zh: '中文', ru: 'Русский', pt: 'Português', hi: 'हिन्दी', id: 'Bahasa Indonesia', ja: '日本語', de: 'Deutsch', sw: 'Kiswahili' };
export const RTL = new Set(['ar']);

export function t(s, lang = 'en', vars) {
  let out = (lang && lang !== 'en' && DATA[s] && DATA[s][lang]) || s;
  if (vars) {
    for (const [k, v] of Object.entries(vars)) out = out.replaceAll('{' + k + '}', String(v ?? ''));
  }
  return out;
}
/** All known English keys, translated into lang — for the client (join.js, room.js). */
export function phrases(lang = 'en') {
  const out = {};
  for (const k of Object.keys(DATA)) {
    const v = t(k, lang);
    // Do not ship retired "everyday person" wording into the page (Kevin, 21 Nov 2026).
    if (/everyday person/i.test(k) || /everyday person/i.test(v)) continue;
    if (RETIRED.has(k)) continue;
    out[k] = v;
  }
  return out;
}
export function pickLang(req) {
  const u = new URL(req.url, 'http://x');
  const q = u.searchParams.get('lang');
  if (q && LANGS[q]) return q;
  const c = (req.headers.cookie || '').match(/(?:^|;\s*)cx_lang=([a-z]{2})/);
  if (c && LANGS[c[1]]) return c[1];
  const al = String(req.headers['accept-language'] || '').toLowerCase();
  for (const part of al.split(',')) { const l = part.trim().slice(0, 2); if (LANGS[l]) return l; }
  return 'en';
}
