// No invented rules or promises on public Circle pages, in all 12 languages (Kevin, 23 Nov 2026).
// One test for the combined branch (short rules page + practice-ai + ideas-weekly). It scans:
//   pages  /circles, /circles/hopes, /circles/privacy, /circles/reflections, /circles/room, /practice (human round),
//          /practice/ai, /practice/ai/weeks, /certificate/sample   (all 12 languages)
//   the phrase lists shipped to the browser (all 12 languages), the static scripts,
//   every user-facing string in the room, API replies, member emails and practice pages, and its 11 translations.
// It bans the English wording (scripts/banned_wording.mjs + the ideas-weekly list below), the TRANSLATIONS of every
// retired sentence, and translated forms of "2,000 institutions" and "Thursday 27 August".
// Run: node scripts/test_public_wording.mjs   (in-memory database, no email, engine off)
import assert from 'node:assert/strict';
import fs from 'node:fs';
process.env.PGLITE_DIR = 'memory://';
process.env.SESSION_SECRET ||= 'test-secret-for-circles-0123456789';
process.env.ADMIN_PASSWORD ||= 'admin-password-for-tests-0123';
process.env.CIRCLES_TEST_MODE = '1';
for (const k of ['DATABASE_URL', 'POSTGRES_URL', 'TURNSTILE_SECRET_KEY', 'TURNSTILE_SITE_KEY', 'RESEND_API_KEY', 'PXA_RESEND_KEY', 'CIRCLES_ENGINE', 'VERCEL_ENV', 'CIRCLES_EMAIL_ALLOWLIST', 'VERCEL']) delete process.env[k];
process.env.PRACTICE_ROUND = 'on';
const { BANNED } = await import('./banned_wording.mjs');
const { db } = await import('../lib/core.js');
const { circlesSchema } = await import('../lib/circles/schema.js');
const A = await import('../lib/circles/api.js');
const I = await import('../lib/circles/i18n.js');
const q = await db(); await circlesSchema(q);
let pass = 0; const ok = (c, m) => { assert.ok(c, m); pass++; };
function call(url) {
  return new Promise(async resolve => {
    const req = { method: 'GET', url, headers: { host: 'preview.test', 'x-forwarded-proto': 'https' }, socket: {}, async *[Symbol.asyncIterator]() {} };
    const h = {}; const res = { statusCode: 200, setHeader: (k, v) => { h[k.toLowerCase()] = v; }, getHeader: k => h[k.toLowerCase()], end: s => resolve({ status: res.statusCode, text: Buffer.isBuffer(s) ? '' : String(s || '') }) };
    await A.handle(req, res);
  });
}
// --- what is banned ---
// ideas-weekly list (PA), kept as is.
const IDEAS_BANNED = [/alive once|kept alive|keeps? it alive|keep it alive/i, /two supporters|exactly two|two of (you|five) support|2 of 5/i,
  /carried once|carried to a fresh|Carried from last week/i, /fresh eyes|fresh test/i, /five bubbles|five hearings/i,
  /leading idea|ideas? (can )?lead\b|Leaders are tested/i, /how popular|popularity/i, /day early|finish(es)? .{0,20}Wednesday/i,
  /open bubbles? of three|three to five people|Two Yes of three|two in an open bubble/i, /six weeks|every 6 weeks|renewal/i,
  /stress-tested/i, /pathways|five to seven/i, /under-18|under 18s/i, /automatic translation|fuller .{0,10}translation|translation helps/i,
  /a person (will|reads|looks|decides)|person reads|looks at it|glance at it|by a person|human check|human look|quick check by/i];
const enHit = s => { const m = s.match(BANNED) || IDEAS_BANNED.map(re => s.match(re)).find(Boolean); return m ? `"${m[0]}" … ${s.slice(Math.max(0, m.index - 50), m.index + 60)}` : null; };
// Translations of every retired / banned English sentence, in every language.
const RETIRED = new Set(JSON.parse(fs.readFileSync('lib/circles/i18n-retired.json', 'utf8')));
const OLD = new Map(); // translated text -> English key
const LIVE = new Set(); // translations of keys still in use (a retired sentence may share a translation with a live one)
const DICTS = fs.readdirSync('lib/circles').filter(f => /^i18n-.*\.json$/.test(f) && f !== 'i18n-retired.json').map(f => JSON.parse(fs.readFileSync('lib/circles/' + f, 'utf8')));
for (const d of DICTS) for (const [k, v] of Object.entries(d)) if (k !== '_note' && v && typeof v === 'object' && !RETIRED.has(k) && !enHit(k)) for (const tr of Object.values(v)) LIVE.add(tr);
for (const d of DICTS) for (const [k, v] of Object.entries(d)) {
  if (k === '_note' || !v || typeof v !== 'object') continue;
  if (!(RETIRED.has(k) || enHit(k))) continue;
  const min = enHit(k) ? 12 : 40; // short neutral headings ("How it works") also occur inside live sentences
  for (const tr of Object.values(v)) if (typeof tr === 'string' && tr.length >= min && tr !== k && !LIVE.has(tr)) OLD.set(tr, k);
}
ok(OLD.size > 300, `translations of retired sentences collected (${OLD.size})`);
// Translated "2,000 (institutions)" and "Thursday 27 (August)". Form attributes such as maxlength="2000" do not count.
const TWO_THOUSAND = /(?<![\d.,="'])2[\s,.\u00a0\u202f']?000(?![\d"'])/;
const THURSDAY = '(Thursday|jeudi|jueves|الخميس|星期四|周四|週四|четверг|quinta|गुरुवार|Kamis|木曜|Donnerstag|Alhamisi)';
const THU27 = new RegExp(`${THURSDAY}[^<\\n]{0,12}27|27[^<\\n]{0,24}${THURSDAY}`, 'i');
const visible = html => html.replace(/<style[\s\S]*?<\/style>/g, ' ');
function check(text, where) {
  const e = enHit(text); ok(!e, `${where}: no banned English wording${e ? ': ' + e : ''}`);
  let old = null; for (const [tr, k] of OLD) if (text.includes(tr)) { old = `${tr.slice(0, 60)} (= "${k.slice(0, 60)}")`; break; }
  ok(!old, `${where}: no translation of a retired sentence${old ? ': ' + old : ''}`);
  const t = text.match(TWO_THOUSAND); ok(!t, `${where}: no "2,000" in any form${t ? ': ' + text.slice(Math.max(0, t.index - 60), t.index + 40) : ''}`);
  const d = text.match(THU27); ok(!d, `${where}: no "Thursday 27" in any language${d ? ': ' + d[0] : ''}`);
}
// --- 1. pages, 12 languages ---
const LANGS = Object.keys(I.LANGS);
ok(LANGS.length === 12, '12 languages');
const PAGES = ['', 'hopes', 'privacy', 'reflections', 'room', 'practice', 'practice/ai', 'practice/ai/weeks', 'certificate/sample'];
for (const lang of LANGS) for (const pg of PAGES) {
  const r = await call(`/api/circles?path=${encodeURIComponent(pg)}&lang=${lang}`);
  ok(r.status === 200 && r.text.length > 500, `/${pg || 'circles'} (${lang}) opens`);
  check(visible(r.text), `/${pg || 'circles'} (${lang})`);
}
// --- 2. phrase lists shipped to the browser ---
for (const lang of LANGS) {
  const ph = I.phrases(lang);
  ok(!Object.keys(ph).some(k => RETIRED.has(k)), `phrases (${lang}) ship no retired key`);
  check(Object.entries(ph).map(([k, v]) => k + '\n' + v).join('\n'), `phrases (${lang})`);
}
// --- 3. static scripts ---
// admin.js is the signed-in admin screen (internal counts), not a public page; it is left out and listed for Kevin.
for (const f of fs.readdirSync('public/circles-assets').filter(f => f.endsWith('.js') && f !== 'admin.js')) check(fs.readFileSync('public/circles-assets/' + f, 'utf8'), `static ${f}`);
// --- 3b. the site's static pages and llms.txt (English bans; the outreach count is dated) ---
const STATIC = ['public/llms.txt', 'public/app.js', 'public/index.html', 'public/outreach.html', 'public/how-we-invite.html', 'public/bigger-picture.html', ...LANGS.slice(1).flatMap(l => [`public/${l}/how-we-invite.html`, `public/${l}/index.html`, `public/${l}/bigger-picture.html`])].filter(f => fs.existsSync(f));
for (const f of STATIC) { const x = fs.readFileSync(f, 'utf8'); const e = enHit(x); ok(!e, `${f}: no banned English wording${e ? ': ' + e : ''}`); ok(!/223 reached|three or more agree|gathered 20/.test(x), `${f}: no unproven "reached" count or old gathering wording`); }
{ const L = fs.readFileSync('public/llms.txt', 'utf8'); ok(L.includes('When a majority of the group agrees, the idea moves forward.') && L.includes('New groups then rank the ideas handed to them:') && L.includes('AIs and bots take part in groups of their own, always labelled AI.') && !L.includes('When a majority of the bubble agrees, the idea moves forward.') && !L.includes('New bubbles then rank the ideas handed to them') && L.includes('As of 24 November 2026, 224 universities in 153 countries have been invited.'), 'llms.txt: majority wording and the dated contacted count'); }
{ const a = fs.readFileSync('public/app.js', 'utf8'), m = fs.readFileSync('public/mapdots.js', 'utf8'); ok(!/237 universities|287 on the list/.test(a) && /dataset\.tpl/.test(a) && /dataset\.tpl/.test(m), 'app.js/mapdots.js: map count line comes from /api/map counts, nothing hardcoded'); }
for (const f of ['public/index.html', ...['fr','es','ar','zh','ru','pt','hi','id','ja','de','sw'].map(l => `public/${l}/index.html`)]) { const x = fs.readFileSync(f, 'utf8'); ok(/id="mapCountsP" data-tpl="[^"]*\{inv\}[^"]*\{date\}/.test(x), `${f}: dated count line under the map`); }
// --- 4. every user-facing string (room, API replies, emails, practice pages) and its translations ---
const unq = s => s.replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16))).replace(/\\(['"])/g, '$1');
const SRC = ['public/circles-assets/room.js', 'public/circles-assets/join.js', 'lib/circles/api.js', 'lib/circles/engine.js', 'lib/circles/mail.js', 'lib/circles/pages.js', 'lib/circles/practice.js', 'lib/circles/practice-weeks.js', 'lib/circles/practice-ai.js'].filter(f => fs.existsSync(f));
for (const f of SRC) {
  const src = fs.readFileSync(f, 'utf8');
  const keys = [...src.matchAll(/\b(?:T_?|t|L)\(\s*(?:m\s*,\s*)?'((?:[^'\\]|\\.)*)'/g)].map(x => unq(x[1]));
  const lits = [...src.matchAll(/(?:error|notice|message|title|subject): '((?:[^'\\]|\\.)*)'/g)].map(x => unq(x[1]));
  const all = [...new Set([...keys, ...lits])];
  check(all.join('\n'), `${f} (English strings)`);
  for (const lang of LANGS.slice(1)) check(keys.map(k => I.t(k, lang)).join('\n'), `${f} (${lang} translations)`);
}
// The certificate email (practice-ai), with and without a PDF.
const X = await import('../lib/circles/practice-ai.js');
for (const pdf of [true, false]) { const m = X.certEmail({ name: 'Test', code: 'PR-ABCD-EFGH', date: '1 January 2027', base: 'https://preview.test', pdf }); check(m.text + m.html, `certificate email (pdf ${pdf})`); }
// --- 5. the approved wording is there, and old wording stays gone ---
const g = async (p, l = 'en') => (await call(`/api/circles?path=${encodeURIComponent(p)}&lang=${l}`)).text;
const hopes = await g('hopes'), home = await g(''), privacy = await g('privacy');
ok(hopes.includes('When a majority of the group agrees, the idea moves forward.') && hopes.includes('New groups then rank the ideas handed to them. Each person picks a 1st, 2nd and 3rd for themselves.') && !hopes.includes('When a majority of the bubble agrees, the idea moves forward.') && !hopes.includes('New bubbles then rank the ideas handed to them.') && !hopes.includes('Each week, new bubbles look at it again, question it and improve it.'), 'hopes states the approved rule: majority entry, then ranking');
ok(hopes.includes('“Which of these ideas would you most like to see happen?”') && !/most good/i.test(hopes), 'hopes: Kevin\'s exact question, never "the most good"');
ok(hopes.includes('Five people, one week') && hopes.includes('No meetings. Write in your own time, in your own language.') && !hopes.includes('Each bubble has one week.') && !hopes.includes('Friday to Thursday'), 'hopes: Five people, one week; no meetings');
ok(hopes.includes('On Friday 27 August 2027, in Perth'), 'hopes: the signing is Friday 27 August 2027');
{ const T = await import('../lib/circles/time.js'); ok(hopes.includes('We have invited nations, universities, student guilds, faiths and companies. Each invited group keeps a seat for a member of the public.') && !hopes.includes('Invited bubbles for nations, universities, student guilds, faiths and companies, each keeping a seat for anyone.') && !/up to \d+ bubbles|\d+ bubbles are kept/.test(hopes) && T.TOTAL_WEEKS === 33 && T.SIGNING === '2027-08-27' && new Date(T.startMs()).toISOString() === '2027-01-01T01:00:00.000Z', 'hopes: no number for invited groups; 33 weeks, the start and the signing are live from the code that runs'); }
process.env.CIRCLES_CAP = '400'; ok(!/400/.test(await g('hopes')), 'the hopes page shows no invited-bubble cap'); delete process.env.CIRCLES_CAP;
ok(!/The rules are public|running costs|2,000/.test(hopes), 'hopes: the old long page is gone');
ok(home.includes('Ideas are read without names or titles. Nobody votes on their own idea. When most of the others agree, the idea moves forward.'), 'home states the approved rule (no self-vote, 4 Dec 2026)');
ok(privacy.includes('Press Report and the message is hidden straight away.') && privacy.includes('id="safety"'), 'privacy#safety: "Press Report and the message is hidden straight away."');
ok(!/Abuse means removal|from future draws|suspended/i.test(privacy) && privacy.includes('Bubbles are for people aged 18 and over.'), 'privacy#safety says only the 18+ line and Report hides the message (Kevin, 5:28 AM): no removal or suspension line');
ok(!/reviewed by the youthful council/.test(privacy) && privacy.includes('Bubble conversations are kept until the signing on 27 August 2027. You can ask'), 'privacy: no invented council review');
const zh = await g('hopes', 'zh'); ok(zh.includes('五个人，一周') && zh.includes('气泡') && !/五人圈/.test(zh.replace(/<script[\s\S]*?<\/script>/g, '')), 'zh hopes says 五个人，一周 and keeps 气泡, never 五人圈');
ok(hopes.includes('Ideas matter. Status doesn&#39;t.') && hopes.includes('Five people. Five equal voices. One week.') && hopes.includes('Together, we give the best ideas from around the world an opportunity to rise to the top.') && hopes.includes('Every invited expert and institution is offered a platform here to share their wisdom openly and transparently. We respectfully hope they will contribute.') && hopes.includes('Inside our Thought Bubbles, nobody is asked to identify themselves at any stage.') && hopes.includes('Take part') && hopes.includes('href="/circles#join"') && hopes.includes('class="walk-idea"'), 'hopes Thought Bubbles section uses the approved wording (t1604u), with the platform offered not provided, and the Take part link kept');
ok(!hopes.includes('randomly formed') && !hopes.includes('has been provided with a platform') && !hopes.includes('One week to share your thinking and consider each other&#39;s ideas.') && !hopes.includes('Nobody knows who you are, before, during or after, unless you choose to reveal it.'), 'hopes: old Thought Bubbles walk lines and unadjusted claims are gone');
ok(hopes.includes('When a majority of the group agrees, the idea moves forward.') && hopes.includes('More about how it works'), 'hopes: How it works dropdown is unchanged');
const frH = await g('hopes', 'fr'); ok(frH.includes('Les idées comptent. Le statut, non.') && frH.includes('se voient offrir ici une tribune') && !frH.includes('Ideas matter. Status doesn&#39;t.') && !frH.includes('Inside our Thought Bubbles, nobody is asked to identify themselves at any stage.'), 'fr hopes translates the new Thought Bubbles section');
const room = fs.readFileSync('public/circles-assets/room.js', 'utf8');
ok(room.includes("T('What felt wrong? (optional) The message is hidden straight away.')") && room.includes("T('Nobody votes on their own idea. When most of the others agree, the idea moves forward.')") && !/most of you agree|three of the five/.test(room), 'the room uses the approved wording');
ok(room.includes("T('Edit your idea. It keeps its number, and everyone votes on it again.')") && !/The original stays/.test(room), 'the room keeps edit-in-place for your own idea');
const eng = fs.readFileSync('lib/circles/engine.js', 'utf8');
ok(eng.includes('Nobody votes on their own idea. An idea moves forward when most of the others who vote say Yes') && eng.includes('any idea that most of the others who voted supported moves forward.') && !/three of you support/.test(eng), 'emails say "most of the others" (no self-vote, 4 Dec 2026)');
const prh = await g('practice'); ok(!/three people are here|majority of Yes/.test(prh.replace(/<script[\s\S]*?<\/script>/g, "")) && prh.includes('When a majority of the bubble agrees, the idea moves forward.'), '/practice uses the rule wording, no invented mechanics');
// Nothing on these pages falls back to English in another language (changed and new strings).
for (const lang of LANGS.slice(1)) {
  const pai = await g('practice/ai', lang);
  for (const s of ['Join four AI participants to explore the question, share ideas and vote on which go forward.', 'Start my bubble', 'Finish your bubble and your practice certificate arrives by email.']) ok(!pai.includes(s), `/practice/ai (${lang}) is translated: ${s.slice(0, 40)}`);
  for (const s of ['When a majority of the bubble agrees, the idea moves forward.', 'Invited bubbles for nations, universities, student guilds, faiths and companies, each keeping a seat for anyone.', 'Each bubble has a week to talk, in its own time. When a majority of the bubble agrees, the idea moves forward.', 'Four friendly AI participants will think it through with you, share ideas and vote. When a majority of the bubble agrees, the idea moves forward.', 'Write your improved version. It becomes a new idea, linked to this one.', 'An idea that a majority of you support moves forward. Everything else is kept in your reflection. Nothing you discuss is shown on our public pages.', 'Your practice bubble begins as soon as a few people are here. Keep this page open and you will be brought in.'])
    ok(I.t(s, lang) !== s, `"${s.slice(0, 40)}…" has a ${lang} translation`);
}
ok(!/أأمل/.test(JSON.stringify(I.phrases('ar'))), 'Arabic: no "أأمل" typo');
console.log(`ALL ${pass} PUBLIC WORDING CHECKS PASSED`);
