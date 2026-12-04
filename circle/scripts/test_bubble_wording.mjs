// Wording rules for the invite / open-bubble / waiting / bubble-room strings in all 12 languages (22 Nov 2026).
// 'anyone' never 'everyday person'; 'bubble' never 'circle'; never a guaranteed seat. Translations are machine-written.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { t, phrases } from '../lib/circles/i18n.js';
const B0 = JSON.parse(fs.readFileSync(new URL('../lib/circles/i18n-bubbles.json', import.meta.url)));
// Anonymous bubbles + Yes / No idea cards (22 Nov 2026) follow the same rules.
const AN = JSON.parse(fs.readFileSync(new URL('../lib/circles/i18n-anon.json', import.meta.url)));
if (!(AN._note && /machine/i.test(JSON.stringify(AN._note)))) throw new Error('anon machine-written note missing');
const { _note: _an, ...AN_STRINGS } = AN;
const B = { ...B0, ...AN_STRINGS };
// Where the short rules page (i18n-rules.json) carries the same key, its wording wins by design (combined branch, 23 Nov 2026).
const RU = JSON.parse(fs.readFileSync(new URL('../lib/circles/i18n-rules.json', import.meta.url)));
const LANGS = ['fr', 'es', 'de', 'pt', 'ru', 'id', 'sw', 'ja', 'zh', 'hi', 'ar'];
const BAD = { en: /\bcircles?\b|everyday person|ordinary people|guarantee/i, fr: /cercle|garanti/i, es: /c[íi]rculo|garantiz/i, de: /Kreis|garantiert|Bubble/, pt: /c[íi]rculo|garantid/i,
  ru: /круг|гарант/i, id: /lingkaran/i, sw: /duara|bubble/i, ja: /輪|サークル/, zh: /圈|保证/, hi: /मंडल|गारंटी/, ar: /دائرة|مضمون/ };
const QUESTION = /every person on Earth/i; // the published question itself is quoted verbatim; skip its own words
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
ok(B._note && /machine/i.test(JSON.stringify(B._note)), 'machine-written note present');
const keys = Object.keys(B).filter(k => k !== '_note');
for (const k of keys) {
  const strip = s => s.replace(/[“"«「„].*?[”"»」“]/g, '');
  // PA-117 (1 Dec 2026): the question now uses the main-site hero wording, unquoted after the colon; skip that trailing question too.
  const stripQ = s => strip(s).replace(/[:：]\s*[^:：]*$/, '');
  ok(!BAD.en.test(QUESTION.test(k) ? strip(k) : k), 'english rule: ' + k.slice(0, 50));
  for (const l of LANGS) {
    const v = B[k][l]; ok(typeof v === 'string' && v.length > 0, `${l} present: ${k.slice(0, 40)}`);
    ok(!BAD[l].test(QUESTION.test(k) ? stripQ(v) : v), `${l} rule: ${k.slice(0, 40)} => ${v.slice(0, 60)}`);
    const ph = s => (s.match(/\{[a-z]+\}/g) || []).sort().join();
    ok(ph(k) === ph(v), `${l} placeholders: ${k.slice(0, 40)}`);
    ok(t(k, l) === (RU[k]?.[l] ?? v), `${l} wired into t(): ${k.slice(0, 40)}`);
  }
}
for (const l of ['en', ...LANGS]) ok(!Object.keys(phrases(l)).some(k => /everyday person/i.test(k)), 'no everyday person in client phrases ' + l);
const room = fs.readFileSync(new URL('../public/circles-assets/room.js', import.meta.url), 'utf8');
ok(!/T\('[^']*\bcircle/i.test(room), 'room.js shows no translated "circle" wording');
console.log(`ALL ${n} BUBBLE WORDING CHECKS PASSED (${keys.length} strings x ${LANGS.length} languages)`);
