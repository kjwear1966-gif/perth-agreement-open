// Voluntary-participation clarity on the join form and the personal invitation page (t1183u, 24 Nov 2026), 12 languages.
import assert from 'node:assert/strict';
import * as P from '../lib/circles/pages.js';
import { t, LANGS } from '../lib/circles/i18n.js';
const K1 = 'No meetings. Your own language. Your own time. Equal voice.';
const K2 = 'Take part in whichever weeks suit you — no fixed hours, and you can skip a week or withdraw at any time.';
const BAD = /few minutes|if selected|not guaranteed|up to 500|popularity|leading ideas|most good|\breached\b|zero exposure/i;
let n = 0;
for (const lang of Object.keys(LANGS)) {
  for (const needEmail of [false, true]) {
    const h = P.invitePage({ lang, token: 'TESTTOKEN', needEmail });
    const a = h.indexOf(t(K1, lang)), b = h.indexOf('id="yesBtn"'), r = h.indexOf('class="clar-r"');
    assert.ok(a > 0 && a < b && b < r, `invite order ${lang} ${needEmail}`);
    assert.ok(h.includes(t(K2, lang)), `K2 invite ${lang}`);
    if (lang !== 'en') assert.notEqual(t(K1, lang), K1, `translated ${lang}`);
    assert.ok(!BAD.test(h), `banned invite ${lang}`);
    n++;
  }
  const j = P.homePage({ lang });
  const form = j.indexOf('id="joinForm"');
  const btn = j.indexOf('type="submit">' + P.esc(t('Count me in', lang)));
  const r = j.indexOf('class="clar-r"');
  const how = j.indexOf('class="howbox');
  const clar = j.indexOf('<div class="clar">');
  assert.ok(form > 0 && r > form && btn > r, `join form, then confirm line, then button ${lang}`);
  assert.ok(how > 0 && clar > how && j.includes(t(K1, lang)) && j.includes(t(K2, lang)), `clarity sits in How it works, after the form ${lang}`);
  assert.ok(!BAD.test(j), `banned join ${lang}`);
  if (lang === 'ar') assert.ok(j.includes('dir="rtl"'));
  n++;
}
console.log(`test_clarity: ${n} checks passed`);
