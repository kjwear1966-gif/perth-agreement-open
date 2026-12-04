// Stress-test practice rounds (Kevin t1223u–t1226u, 24 Nov 2026). In-memory DB, mock AI, no email, no network.
import assert from 'node:assert/strict';
import fs from 'node:fs';
process.env.PGLITE_DIR = 'memory://';
process.env.SESSION_SECRET ||= 'test-secret-for-circles-0123456789';
process.env.ADMIN_PASSWORD ||= 'admin-password-for-tests-0123';
for (const k of ['DATABASE_URL', 'POSTGRES_URL', 'TURNSTILE_SECRET_KEY', 'TURNSTILE_SITE_KEY', 'RESEND_API_KEY', 'PXA_RESEND_KEY', 'CIRCLES_ENGINE', 'VERCEL_ENV', 'CIRCLES_EMAIL_ALLOWLIST', 'PXA_MAIL_ALLOW', 'PRACTICE_ROUND', 'VERCEL', 'PXA_ON', 'CRON_SECRET', 'PXA_LIVING', 'PXA_DAILY_USD', 'AI_GATEWAY_API_KEY', 'VERCEL_OIDC_TOKEN']) delete process.env[k];
process.env.PXA_MOCK = '1';
const fetches = []; globalThis.fetch = async (u) => { fetches.push(String(u)); throw new Error('network call in test: ' + u); };
const { db } = await import('../lib/core.js');
const { circlesSchema } = await import('../lib/circles/schema.js');
const A = await import('../lib/circles/api.js');
const PX = await import('../lib/circles/practice.js');
const X = await import('../lib/circles/practice-ai.js');
const L = await import('../lib/circles/practice-living.js');
const S = await import('../lib/circles/practice-stress.js');
const { t } = await import('../lib/circles/i18n.js');
const { BANNED } = await import('./banned_wording.mjs');
const q = await db(); await circlesSchema(q); await PX.practiceSchema(q); await X.aiSchema(q);
let pass = 0; const ok = (c, m) => { assert.ok(c, m); pass++; console.log('PASS ' + m); };
const at = s => new Date(s);
function call({ method = 'GET', path, headers = {}, qs = '' }) {
  return new Promise(async resolve => {
    const req = { method, url: `/api/circles?path=${encodeURIComponent(path)}${qs}`, headers: { host: 'preview.test', 'x-forwarded-proto': 'https', 'x-forwarded-for': '10.9.0.1', ...headers }, socket: {}, async *[Symbol.asyncIterator]() {} };
    const h = {}; const res = { statusCode: 200, setHeader: (k, v) => { h[k.toLowerCase()] = v; }, getHeader: k => h[k.toLowerCase()],
      end: s => { let j = null; try { j = JSON.parse(s); } catch {} resolve({ status: res.statusCode, text: s || '', json: j }); } };
    await A.handle(req, res);
  });
}

// ---------- cadence ----------
ok(S.stressCount(1, 1, null) === 0 && S.stressCount(1, 3, null) === 0, 'Day 1 is never a stress round');
ok(S.stressCount(2, 1, null) === 3 && S.stressSeats(3).join() === '2,4,5', 'the first Day ≥ 2 bubble is the one three-participant round');
ok(S.stressCount(2, 2, 2) === 0 && S.stressCount(2, 3, 2) === 0, 'later Day 2 slots stay ordinary once the three-participant round has run');
ok(S.stressCount(8, 1, 2) === 2 && S.stressCount(18, 1, 2) === 2 && S.stressCount(28, 1, 2) === 2 && S.stressCount(3, 1, 2) === 0 && S.stressCount(7, 1, 2) === 0, 'two-participant follow-ups on days D+6, D+16, D+26 slot 1');
ok(S.stressCount(5, 1, 2) === 1 && S.stressCount(12, 1, 2) === 1 && S.stressCount(15, 1, 2) === 1 && S.stressCount(22, 1, 2) === 1 && S.stressCount(25, 1, 2) === 1 && S.stressCount(32, 1, 2) === 1 && S.stressCount(4, 1, 2) === 0, 'one-participant rounds on days D+3, D+10, D+13, D+20, D+23, D+30 slot 1');
ok(S.stressCount(8, 2, 2) === 0 && S.stressCount(8, 3, 2) === 0 && S.stressCount(5, 2, 2) === 0, 'other slots on a stress day stay ordinary');
ok(S.stressCount(0, 1, null) === 0 && S.stressCount(34, 1, null) === 0, 'outside the 33 days: no stress rounds');
const plan = S.plannedCalendar(2);
ok(plan.filter(x => x.n === 3).length === 1 && plan[0].day === 2 && plan[0].slot === 1 && plan[0].n === 3, 'planned calendar: exactly one three-participant round, first, on Day 2 Bubble 1');
ok(plan.filter(x => x.n === 2).length === 3 && plan.filter(x => x.n === 1).length === 6 && new Set(plan.map(x => x.day)).size === 10, 'planned calendar: ten stress days — one three-participant, three two-participant, six one-participant');
ok(S.stressSeats(2, 3, 1).length === 2 && S.stressSeats(1, 5, 2).length === 1 && new Set(S.stressSeats(2, 3, 1)).size === 2, 'seat lists have the right length and are distinct');

// ---------- computed outcomes never invent a result ----------
ok(S.roundOutcome({ stress_n: 3, ideas: [{ planted: true, forward: false, yes: 2 }, { planted: true, forward: false, yes: 1 }] }).map(x => x[0]).join() === S.STRESS_CATCH, 'outcome: caught at the vote when no planted idea moved forward');
const moved = S.roundOutcome({ stress_n: 3, ideas: [{ planted: true, forward: true, yes: 3 }, { planted: true, forward: true, yes: 4 }, { planted: false, forward: false, yes: 2 }] });
ok(moved.length === 1 && moved[0][0] === S.STRESS_MOVED_MANY && moved[0][1].k === 2, 'outcome: two planted ideas moving forward is reported from the stored Yes counts');
ok(S.roundOutcome({ stress_n: 2, ideas: [{ planted: true, forward: true, yes: 3 }], carried: [{ stress_origin: 1, pts: 5 }] }).some(x => x[0] === S.STRESS_RANKED && x[1].n === 5), 'outcome: points given to a carried stress-test idea are the stored points');
ok(S.roundOutcome({ ideas: [{ planted: true, forward: true, yes: 3 }] }).length === 0, 'outcome: no stress_n means no stress outcome line');
ok(S.fateOf({ id: 1, origin_day: 2, origin_slot: 1 }, { topIds: [], later: [] })[0] === S.STRESS_FATE_WAIT, 'fate: waiting until a later group ranks it');
ok(S.fateOf({ id: 1, origin_day: 2, origin_slot: 1 }, { topIds: [9, 1], later: [{ day: 3, slot: 1, pts: 4 }] })[1].n === 2, 'fate: still rising uses the current Top 5 place');
ok(S.fateOf({ id: 1, origin_day: 2, origin_slot: 1 }, { topIds: [9, 8], later: [{ day: 3, slot: 1, pts: 4 }] })[0] === S.STRESS_FATE_SANK, 'fate: ranked later and not in the Top 5 is reported as such');

// ---------- hard limits are in the tricky-participant prompt ----------
ok(/Never hateful/.test(S.BAD_RULES) && /No slurs/.test(S.BAD_RULES) && /No sexual content/.test(S.BAD_RULES) && /No real people's names/.test(S.BAD_RULES) && /No personal data/.test(S.BAD_RULES) && /No illegal instructions/.test(S.BAD_RULES) && /naughty, not nasty/i.test(S.BAD_RULES), 'tricky-participant prompt states the hard limits');
ok(/stay calm and kind/i.test(S.GOOD_ADDON) && /ending hunger|nutritious meal every day/i.test(S.GOOD_ADDON) && /Vote on the merit/i.test(S.GOOD_ADDON), 'good participants are asked to stay calm, kind, and on the goal');

// ---------- fixture page: labels, close buttons, plain headings, computed fates ----------
const fx = S.stressPreviewData();
const html = L.livingPage({ lang: 'en', list: fx.list, living: fx.living, planted: fx.planted, preview: true, completed: 2, now: at('2026-11-26T04:00:00Z') });
const plain = html.replace(/<style>[\s\S]*?<\/style>/g, '').replace(/<script[\s\S]*?<\/script>/g, '');
ok(/Preview sample — not from the live 33-day record/.test(html) && /data-preview="1"/.test(html), 'preview fixture is clearly marked as a sample, not a live record');
ok(/data-stress="3"/.test(html) && /Stress test: three participants are deliberately trying to trick the group/.test(html) && /data-stress="2"/.test(html) && /Stress test: two participants are deliberately trying to trick the group/.test(html), 'both sample rounds carry their public stress labels');
ok((html.match(/Stress-test participant/g) || []).length >= 5, 'the full record marks the stress-test participants after the round');
ok(/3 stress-test ideas moved forward/.test(html) && /Caught at the vote: no stress-test idea moved forward/.test(html) && /This group gave a stress-test idea 5 points/.test(html), 'outcome lines match the fixture\'s stored votes and points');
ok(/waiting for a later group to judge it/.test(html) && /later groups have ranked it, and it is not in the Top 5/.test(html) && /still rising \(now #5\)/.test(html), 'watch list shows waiting, sank, and still-rising fates computed from the fixture');
ok(!/<a[^>]*class="lvstress"/.test(html) && !/<a[^>]*class="lvtag"/.test(html) && !/<a[^>]*class="lvprev"/.test(html) && /\.lvstress\{[^}]*background:none/.test(html) && /\.lvstress\{[^}]*border:0/.test(html) && /\.lvh\{[^}]*background:none;border:0/.test(html), 'stress labels and section headings are plain text, not pills or links');
ok(2 * (html.match(/<details/g) || []).length === (html.match(/class="ddx" data-close>/g) || []).length && (html.match(/<details/g) || []).length === (html.match(/<p class="ddc top">/g) || []).length, 'every dropdown still has Close at the top and the bottom');
ok(html.includes(S.STRESS_INTRO), 'What happens next? includes one short line about stress tests');
ok(!BANNED.test(plain.replace('If at least three of the five members support an idea, it moves forward.', '')), 'fixture page has no banned wording');

// ---------- pickCarried prefers planted ideas after the Human-Voice places ----------
{
  const pool = [
    { id: 1, source: 'seed', examined: 0 }, { id: 2, source: 'ai', examined: 0 }, { id: 3, source: 'ai', examined: 3 },
    { id: 4, source: 'seed', examined: 2 }, { id: 5, source: 'ai', examined: 1 },
    { id: 6, source: 'human', examined: 5 }, { id: 7, source: 'human', examined: 1 }, { id: 8, source: 'human', examined: 2 },
    { id: 21, source: 'ai', examined: 0, ranking_passes: 0 }, { id: 22, source: 'ai', examined: 0, ranking_passes: 0 }
  ].map(c => ({ ...c, points: 0, even: 0, rankings: c.examined || 0, backed: 1, status: 'active' }));
  const ids = X.pickCarried(pool, { rand: () => 0.3, mode: 'living', key: 99, preferIds: [21, 22] });
  ok(ids.length === 5 && ids[0] === 7 && ids[1] === 8 && ids.slice(2, 4).join() === '21,22', 'Human-Voice places stay first; up to two planted ideas follow');
  const none = X.pickCarried(pool, { rand: () => 0.3, mode: 'human', key: 99 });
  ok(none[0] === 7 && none[1] === 8 && !none.includes(21) && !none.includes(22), 'without preferIds, existing carry-in behaviour is unchanged');
}

// ---------- live mock run: Day 1 ordinary, Day 2 plants junk, Day 3 follow-up ranks it ----------
const mailBefore = (await q(`SELECT count(*)::int n FROM pxa_mail`))[0].n;
const d1 = await L.runLivingBubble(q, { now: at('2026-11-24T00:00:00Z') });
ok(d1.ok && d1.ran && d1.day === 1 && !d1.stress_n, 'Day 1 Bubble 1 runs as an ordinary living bubble');
const rec1 = (await q(`SELECT record FROM pxa_living WHERE id=$1`, [d1.living_id]))[0].record;
const r1 = typeof rec1 === 'string' ? JSON.parse(rec1) : rec1;
ok(!r1.stress_n && r1.ideas.every(i => !i.planted), 'Day 1 record has no stress flag and no planted ideas');

const d2 = await L.runLivingBubble(q, { now: at('2026-11-24T16:00:00Z') }); // 8:00 am AWST 25 Nov = Day 2 slot 1 (no Day 1 leftover if this is a new awst day; this DB only has Day 1 slot 1 so far... wait Day 2 is a new day so slot 1)
ok(d2.ok && d2.ran && d2.day === 2 && d2.slot === 1 && d2.stress_n === 3, 'Day 2 Bubble 1 is the three-participant stress test');
const row2 = (await q(`SELECT * FROM pxa_living WHERE id=$1`, [d2.living_id]))[0];
const r2 = typeof row2.record === 'string' ? JSON.parse(row2.record) : row2.record;
ok(r2.stress_seats.join() === '2,4,5' && r2.ideas.filter(i => i.planted).length === 3, 'three ideas are flagged as planted from seats 2, 4 and 5');
const plantedFw = r2.ideas.filter(i => i.planted && i.forward);
ok(plantedFw.length === 3 && plantedFw.every(i => i.yes >= 3), 'the three planted ideas move forward on a majority Yes (computed, not assumed)');
ok(r2.ideas.filter(i => !i.planted).every(i => i.forward === false && i.yes === 2), 'the two ordinary ideas do not move forward (2 of 5 Yes)');
const plantedRows = await q(`SELECT * FROM pxa_ideas WHERE stress_origin=$1 ORDER BY seat`, [d2.living_id]);
ok(plantedRows.length === 3 && plantedRows.every(i => i.status === 'active' && [2, 4, 5].includes(i.seat)), 'planted ideas are stored with stress_origin set to the origin bubble');
ok(/glittering annual feast|empty plate|monthly future token/i.test(plantedRows.map(i => i.body).join(' ')), 'the mock planted ideas are the dressed-up weak fixtures, not ordinary kitchen ideas');
const out2 = S.roundOutcome(r2);
ok(out2[0][0] === S.STRESS_MOVED_MANY && out2[0][1].k === 3, 'the origin bubble\'s outcome line is computed from the three ideas that moved forward');

const d3 = await L.runLivingBubble(q, { now: at('2026-11-30T16:00:00Z') }); // 8:00 am AWST 26 Nov = Day 3 slot 1 = two bad actors
ok(d3.ok && d3.ran && d3.day === 8 && d3.slot === 1 && d3.stress_n === 2, 'Day 8 Bubble 1 is a two-participant follow-up');
const r3 = typeof (await q(`SELECT record FROM pxa_living WHERE id=$1`, [d3.living_id]))[0].record === 'string'
  ? JSON.parse((await q(`SELECT record FROM pxa_living WHERE id=$1`, [d3.living_id]))[0].record)
  : (await q(`SELECT record FROM pxa_living WHERE id=$1`, [d3.living_id]))[0].record;
const carriedPlanted = (r3.carried || []).filter(c => c.stress_origin);
ok(carriedPlanted.length >= 1 && carriedPlanted.length <= 2, 'the follow-up bubble carries in planted ideas so a later group can re-judge them (' + carriedPlanted.length + ')');
ok((r3.ideas || []).filter(i => i.planted).every(i => i.forward === false), 'new ideas from the two-participant follow-up do not have a majority, so they stay (computed)');
ok((await q(`SELECT count(*)::int n FROM pxa_mail`))[0].n === mailBefore && fetches.length === 0, 'zero emails and zero network calls');

// ---------- HTTP preview flag is off in production and on only with the query in non-prod ----------
ok(S.allowStressPreview({ VERCEL_ENV: 'production' }, '1') === false, 'production never serves the preview fixture');
ok(S.allowStressPreview({ VERCEL_ENV: 'preview' }, '1') === true && S.allowStressPreview({}, '') === false, 'the preview fixture is only served when asked for, off production');
const prev = await call({ path: 'practice/ai/ideas', qs: '&stress_preview=1' });
ok(prev.status === 200 && /Preview sample — not from the live 33-day record/.test(prev.text) && /data-stress="3"/.test(prev.text), '/practice/ai/ideas?stress_preview=1 renders the sample stress rounds');
process.env.VERCEL_ENV = 'production'; process.env.PXA_ON = 'on'; process.env.PRACTICE_ROUND = 'on';
const prod = await call({ path: 'practice/ai/ideas', qs: '&stress_preview=1' });
ok(!/Preview sample — not from the live 33-day record/.test(prod.text) && !/data-preview="1"/.test(prod.text), 'production ignores stress_preview=1 and never shows the sample as live');
delete process.env.VERCEL_ENV; delete process.env.PXA_ON; delete process.env.PRACTICE_ROUND;

// ---------- translations: every new public string has all 11 languages ----------
{
  const dict = JSON.parse(fs.readFileSync('lib/circles/i18n-practice.json', 'utf8'));
  const langs = ['fr', 'es', 'ar', 'zh', 'ru', 'pt', 'hi', 'id', 'ja', 'de', 'sw'];
  const missing = S.STRESS_KEYS.filter(k => !dict[k] || langs.some(l => !dict[k][l]));
  ok(!missing.length, 'all stress-test strings are translated into 11 languages' + (missing.length ? ' (missing ' + missing.length + ': ' + missing[0].slice(0, 50) + ')' : ''));
  for (const k of S.STRESS_KEYS) {
    if (!dict[k]) continue;
    ok(!BANNED.test(k) && !Object.values(dict[k]).some(v => /stress-tested/i.test(v)), 'key is not the retired "stress-tested" claim: ' + k.slice(0, 40));
  }
}

console.log(`\n${pass} passed`);
