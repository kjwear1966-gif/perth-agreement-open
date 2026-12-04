// 33-day living practice bubbles (PA-46, 24 Nov 2026). Run: node scripts/test_living_practice.mjs (in-memory DB, mock AI, no email)
import assert from 'node:assert/strict';
import fs from 'node:fs';
process.env.PGLITE_DIR = 'memory://';
process.env.SESSION_SECRET ||= 'test-secret-for-circles-0123456789';
process.env.ADMIN_PASSWORD ||= 'admin-password-for-tests-0123';
for (const k of ['DATABASE_URL', 'POSTGRES_URL', 'TURNSTILE_SECRET_KEY', 'TURNSTILE_SITE_KEY', 'RESEND_API_KEY', 'PXA_RESEND_KEY', 'CIRCLES_ENGINE', 'VERCEL_ENV', 'CIRCLES_EMAIL_ALLOWLIST', 'PXA_MAIL_ALLOW', 'PRACTICE_ROUND', 'VERCEL', 'PXA_ON', 'CRON_SECRET', 'PXA_LIVING', 'PXA_DAILY_USD', 'AI_GATEWAY_API_KEY', 'VERCEL_OIDC_TOKEN']) delete process.env[k];
process.env.PXA_MOCK = '1';
// Any outgoing network call (email or otherwise) fails the test.
const fetches = []; globalThis.fetch = async (u) => { fetches.push(String(u)); throw new Error('network call in test: ' + u); };
const { db } = await import('../lib/core.js');
const { circlesSchema } = await import('../lib/circles/schema.js');
const A = await import('../lib/circles/api.js');
const PX = await import('../lib/circles/practice.js');
const X = await import('../lib/circles/practice-ai.js');
const L = await import('../lib/circles/practice-living.js');
const D = await import('../lib/circles/practice-days.js');
const R = await import('../lib/circles/rise.js');
const { BANNED } = await import('./banned_wording.mjs');
const q = await db(); await circlesSchema(q); await PX.practiceSchema(q); await X.aiSchema(q);
let pass = 0; const ok = (c, m) => { assert.ok(c, m); pass++; console.log('PASS ' + m); };
function call({ method = 'GET', path, headers = {}, qs = '' }) {
  return new Promise(async resolve => {
    const req = { method, url: `/api/circles?path=${encodeURIComponent(path)}${qs}`, headers: { host: 'preview.test', 'x-forwarded-proto': 'https', 'x-forwarded-for': '10.9.0.1', ...headers }, socket: {}, async *[Symbol.asyncIterator]() {} };
    const h = {}; const res = { statusCode: 200, setHeader: (k, v) => { h[k.toLowerCase()] = v; }, getHeader: k => h[k.toLowerCase()],
      end: s => { let j = null; try { j = JSON.parse(s); } catch {} resolve({ status: res.statusCode, text: s || '', json: j }); } };
    await A.handle(req, res);
  });
}
const at = s => new Date(s);

// ---------- the 33-day calendar (AWST) ----------
ok(D.practiceDayNumber(at('2026-11-23T16:00:00Z')) === 1, 'Day 1 = 24 November 2026 from midnight AWST');
ok(D.practiceDayNumber(at('2026-11-23T15:59:59Z')) === 0, 'before midnight AWST on 24 November it is not Day 1 yet');
ok(D.practiceDayNumber(at('2026-11-24T15:59:59Z')) === 1 && D.practiceDayNumber(at('2026-11-24T16:00:00Z')) === 2, 'the day turns over at midnight AWST');
ok(D.practiceDayNumber(at('2026-12-26T15:59:00Z')) === 33, 'Day 33 = 26 December 2026 (AWST)');
ok(D.practiceDayNumber(at('2026-12-26T16:00:00Z')) === 34, '27 December (AWST) is past Day 33');
ok(D.practiceDayLabel(at('2026-11-24T04:00:00Z')) === 'Day 1 of 33' && D.practiceDayLabel(at('2026-12-26T04:00:00Z')) === 'Day 33 of 33', 'label: Day N of 33');
ok(D.practiceDayLabel(at('2026-12-28T04:00:00Z')) === '33-day practice run complete · real 33 weeks begin 1 January 2027', 'after Day 33: the run-complete line');
ok(D.LENSES.length === 33 && new Set(D.LENSES.map(l => l[0])).size === 33 && D.lensFor(1)[0] === 'First principles and a shared promise' && D.lensFor(33)[0] === 'Bringing the strongest ideas together', '33 distinct daily lenses, Day 1 to Day 33');

// ---------- real data first, to prove it never changes ----------
await q(`INSERT INTO pxa_sessions(token_hash, name, email, email_hash, lang, stage) VALUES('humantok','Secret Visitor Name','secret.visitor@example.org','hh','en','done')`);
const hsid = (await q(`SELECT id FROM pxa_sessions WHERE token_hash='humantok'`))[0].id;
for (const [b, seen] of [['HUMAN-IDEA-A: grandparents teach cooking in schools', 4], ['HUMAN-IDEA-B: a seed library at every clinic', 0], ['HUMAN-IDEA-C: bus drivers carry food boxes to far villages', 1]])
  await q(`INSERT INTO pxa_ideas(body, source, status, session_id, seat, seen_bubbles) VALUES($1,'human','active',$2,$3,$4)`, [b, hsid, seen === 4 ? 0 : seen === 0 ? 1 : 2, seen]);
await q(`INSERT INTO pxa_ideas(body, source, status, seen_bubbles) VALUES('HELD-LIVING-SECRET do not show','human','held',0)`);
const others = async () => (await q(`SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_name NOT LIKE 'pxa\\_%' AND table_name <> 'hits' ORDER BY 1`)).map(r => r.table_name);
async function fingerprint() { const o = {}; for (const t of await others()) o[t] = (await q(`SELECT count(*)::int n, md5(coalesce(string_agg(x::text,'|' ORDER BY x::text),'')) h FROM "${t}" x`))[0]; return JSON.stringify(o); }
const before = await fingerprint();
ok((await others()).includes('cx_people'), 'real (cx_) tables present for the isolation check');
const src = fs.readFileSync('lib/circles/practice-living.js', 'utf8').replace(/\/\/.*$/gm, '');
ok(!/\bcx_[a-z]/.test(src) && !/\bpx_[a-z]/.test(src) && !/\b(users|invites)\b/.test(src), 'living code never names a real Circle table');
ok(!/resend|mailCert|sendMail|letter\(/i.test(src), 'living code has no path to any email sender');

// ---------- gates ----------
const day1 = at('2026-11-24T00:00:00Z'); // 8:00 am AWST, Day 1
ok((await L.runLivingBubble(q, { now: at('2026-11-23T12:00:00Z') })).reason === 'not_started', 'before Day 1: skipped (not_started)');
ok((await L.runLivingBubble(q, { now: at('2026-12-27T00:00:00Z') })).reason === 'complete', 'after Day 33: skipped (complete)');
process.env.VERCEL_ENV = 'production';
ok((await L.runLivingBubble(q, { now: day1 })).reason === 'off', 'production without PXA_ON=on: skipped (off)');
delete process.env.VERCEL_ENV;
process.env.PXA_DAILY_USD = '0';
ok((await L.runLivingBubble(q, { now: day1 })).reason === 'budget', 'daily US$ cap respected (budget)');
delete process.env.PXA_DAILY_USD;
ok((await q(`SELECT count(*)::int n FROM pxa_living`))[0].n === 0, 'skipped runs leave no living rows');

// ---------- one full living bubble ----------
const mailBefore = (await q(`SELECT count(*)::int n FROM pxa_mail`))[0].n;
const pre = Object.fromEntries((await q(`SELECT id, seen_bubbles, rank_points, rank_even, rank_votes FROM pxa_ideas`)).map(r => [r.id, r]));
const r1 = await L.runLivingBubble(q, { now: day1 });
ok(r1.ok && r1.ran && r1.day === 1 && r1.slot === 1 && r1.lens === 'First principles and a shared promise', 'Day 1 Bubble 1 runs on the Day 1 lens');
ok(r1.ideas === 5 && r1.emails === 0, 'five AI ideas, zero emails');
const lv = (await q(`SELECT * FROM pxa_living WHERE id=$1`, [r1.living_id]))[0];
const sid = lv.session_id, sess = (await q(`SELECT * FROM pxa_sessions WHERE id=$1`, [sid]))[0];
ok(sess.kind === 'living' && sess.email === null && sess.name === '' && sess.stage === 'done', 'stored as a kind=living practice session with no name or email');
const votes = await q(`SELECT * FROM pxa_votes WHERE session_id=$1`, [sid]);
ok(votes.length === 25 && [1, 2, 3, 4, 5].every(v => votes.filter(x => x.voter === v).length === 5) && votes.every(v => v.why), 'all five AIs vote Yes/No on all five ideas, with reasons');
const rec = lv.record;
const fw = rec.ideas.filter(i => i.yes >= 3);
ok(rec.ideas.every(i => i.forward === (i.yes >= 3) && i.yes + i.no === 5), 'an idea moves forward with Yes from a majority of the group');
const newIdeas = await q(`SELECT * FROM pxa_ideas WHERE session_id=$1`, [sid]);
ok(newIdeas.length === fw.length && newIdeas.every(i => i.source === 'ai' && i.day_no === 1 && i.seen_bubbles === 1 && i.status === 'active'), 'forward ideas enter pxa_ideas as AI-origin, linked to the bubble and Day 1 (' + fw.length + ')');
const carried = await q(`SELECT c.pos, i.* FROM pxa_session_carried c JOIN pxa_ideas i ON i.id=c.idea_id WHERE c.session_id=$1 ORDER BY c.pos`, [sid]);
ok(carried.length === 5 && carried.every(c => c.session_id !== sid && c.status === 'active'), 'five carried-in ideas, none from this bubble, none held');
const hum = carried.filter(c => c.source === 'human');
ok(hum.length === 2 && hum.map(c => c.body.slice(0, 12)).sort().join() === 'HUMAN-IDEA-B,HUMAN-IDEA-C', 'Human-Voice Guarantee: 2 of 5 places go to the least-seen visitors\u2019 ideas');
ok(carried.slice(0, 2).every(c => c.source === 'human'), 'the human ideas take the first two carried places');
const ranks = await q(`SELECT voter, idea, rank FROM pxa_ranks WHERE session_id=$1`, [sid]);
ok(ranks.length === 15 && [1, 2, 3, 4, 5].every(v => ranks.filter(x => x.voter === v).map(x => x.rank).sort().join() === '1,2,3'), 'all five AIs pick a 1st, 2nd and 3rd');
const preById = Object.fromEntries((await q(`SELECT id, seen_bubbles, rank_points, rank_even, rank_votes FROM pxa_ideas`)).map(r => [r.id, r]));
const exp = R.rankingOf(carried.map(c => c.id), ranks.map(p => ({ member_id: p.voter, post_id: p.idea, rank: p.rank })));
{ const sumPts = carried.reduce((a, c) => a + preById[c.id].rank_points, 0); ok(sumPts === 30, '5 AIs x 6 points = 30 points given (exact rise.js 3/2/1)'); }
{ // exact fair-average maths: replay rise.js on the stored picks against the pre-bubble values
  const ok2 = carried.every(c => { const sh = R.rankShare(exp, c.id), a = preById[c.id], b = pre[c.id]; return Math.abs(a.rank_points - (b.rank_points + sh.points)) < 1e-6 && Math.abs(a.rank_even - (b.rank_even + sh.even)) < 1e-6 && a.rank_votes === b.rank_votes + sh.rankers && a.seen_bubbles === b.seen_bubbles + 1; });
  ok(ok2, 'each carried idea gets exactly rise.js rankShare points, even share and one more bubble seen'); }
await X.applyRanks(q, sid, carried.map(c => ({ ...c, n: 5 + c.pos })));
ok((await q(`SELECT sum(rank_points)::int n FROM pxa_ideas WHERE id = ANY($1::int[])`, [carried.map(c => c.id)]))[0].n === 30, 'ranking is applied once only');
ok(rec.carried.length === 5 && rec.carried.every(c => c.picks.every(p => p.why)) && rec.carried.reduce((a, c) => a + c.pts, 0) === 30, 'the public record keeps every pick and reason');
ok((await q(`SELECT count(*)::int n FROM pxa_mail`))[0].n === mailBefore && fetches.length === 0, 'zero emails and zero network calls');
ok(await fingerprint() === before, 'real Circle tables byte-for-byte untouched');

// ---------- daily cap ----------
const r2 = await L.runLivingBubble(q, { now: at('2026-11-24T08:00:00Z') });
const r3 = await L.runLivingBubble(q, { now: at('2026-11-24T15:00:00Z') });
const r4 = await L.runLivingBubble(q, { now: at('2026-11-24T15:30:00Z') });
ok(r2.ran && r3.ran && r2.slot === 2 && r3.slot === 3, 'bubbles 2 and 3 of the day run');
ok(!r4.ran && r4.reason === 'daily_cap', 'a 4th bubble the same AWST day is refused (max 3 a day)');
const r5 = await L.runLivingBubble(q, { now: at('2026-11-24T16:00:00Z') });
ok(r5.ran && r5.day === 2 && r5.slot === 1 && r5.lens === 'Schools and children', 'midnight AWST starts Day 2 with its own lens');
ok(r5.stress_n === 3, 'Day 2 Bubble 1 is the one three-participant stress test (Day 1 records stay ordinary)');
const c2 = await q(`SELECT i.source, i.body FROM pxa_session_carried c JOIN pxa_ideas i ON i.id=c.idea_id WHERE c.session_id=(SELECT session_id FROM pxa_living WHERE id=$1)`, [r2.living_id]);
ok(c2.filter(c => c.source === 'human').length === 2, 'every living bubble keeps two places for visitors\u2019 ideas');
const seenH = await q(`SELECT body, seen_bubbles FROM pxa_ideas WHERE source='human' AND status='active' ORDER BY body`);
ok(seenH.every(h => h.seen_bubbles >= 2), 'all visitors\u2019 ideas get seen as bubbles rotate (' + seenH.map(h => h.seen_bubbles).join('/') + ')');

// ---------- human practice bubbles get the guarantee too ----------
{ const pool = [{ id: 1, source: 'seed', examined: 0, points: 0, even: 0, rankings: 0, backed: 1, status: 'active' }, { id: 2, source: 'ai', examined: 0, points: 0, even: 0, rankings: 0, backed: 1, status: 'active' },
    { id: 3, source: 'ai', examined: 3, points: 9, even: 6, rankings: 3, backed: 1, status: 'active' }, { id: 4, source: 'seed', examined: 2, points: 1, even: 4, rankings: 2, backed: 1, status: 'active' },
    { id: 5, source: 'ai', examined: 1, points: 0, even: 2, rankings: 1, backed: 1, status: 'active' }, { id: 6, source: 'human', examined: 5, points: 2, even: 10, rankings: 5, backed: 1, status: 'active' },
    { id: 7, source: 'human', examined: 1, points: 0, even: 2, rankings: 1, backed: 1, status: 'active' }, { id: 8, source: 'human', examined: 2, points: 0, even: 4, rankings: 2, backed: 1, status: 'active' }];
  const ids = X.pickCarried(pool, { rand: () => 0.3, mode: 'human', key: 99 });
  ok(ids.length === 5 && new Set(ids).size === 5 && ids[0] === 7 && ids[1] === 8 && ids.filter(i => [6, 7, 8].includes(i)).length === 2, 'human practice bubbles: 2 of 5 carried places for visitors\u2019 ideas (least-seen first)');
  const one = X.pickCarried(pool.filter(c => c.id !== 7 && c.id !== 8), { rand: () => 0.3, mode: 'human', key: 99 });
  ok(one.length === 5 && one[0] === 6, 'with one visitor idea in the pool, it is always carried');
  const none = X.pickCarried(pool.filter(c => c.source !== 'human'), { rand: () => 0.3, mode: 'human', key: 99 });
  ok(none.length === 5, 'with no visitor ideas, five AI and starter ideas fill the bubble'); }

// ---------- cron auth ----------
ok((await call({ path: 'practice-cron' })).status === 401, 'practice-cron without CRON_SECRET configured: 401');
process.env.CRON_SECRET = 'dummy-test-value-not-a-real-key1';
ok((await call({ path: 'practice-cron' })).status === 401, 'practice-cron without the Bearer secret: 401');
ok((await call({ path: 'practice-cron', headers: { authorization: 'Bearer wrong' } })).status === 401, 'practice-cron with a wrong secret: 401');
const cr = await call({ path: 'practice-cron', headers: { authorization: 'Bearer ' + process.env.CRON_SECRET } });
ok(cr.status === 200 && cr.json && cr.json.ok !== undefined && (cr.json.ran || ['daily_cap', 'complete', 'not_started'].includes(cr.json.reason)), 'practice-cron with the secret: 200 JSON status (' + (cr.json.ran ? 'ran' : cr.json.reason) + ')');
const rc = await call({ path: 'cron', headers: { authorization: 'Bearer ' + process.env.CRON_SECRET } });
ok(rc.status === 200 && rc.json.engine === 'off', 'the real engine cron is unchanged and still off');
ok(JSON.parse(fs.readFileSync('vercel.json', 'utf8')).crons.map(c => c.path + ' ' + c.schedule).join('|') === '/api/circles?path=cron 5 1 * * *|/api/circles?path=practice-cron 0 0,8,16 * * *', 'vercel.json: engine cron untouched + practice-cron at 8 am, 4 pm and midnight AWST');

// ---------- public board ----------
for (const lang of ['en', 'fr', 'ar', 'ja', 'zh', 'de', 'es', 'ru', 'pt', 'hi', 'id', 'sw']) {
  const p = await call({ path: 'practice/ai/ideas', qs: '&lang=' + lang });
  const plain = p.text.replace(/<style>[\s\S]*?<\/style>/g, '').replace(/<script[\s\S]*?<\/script>/g, '')
    // Kevin's own exact copy for 'What happens next?' (t1220u, 24 Nov 2026): practice bubbles are always five, so 'three of the five' is exact here.
    .replace('If at least three of the five members support an idea, it moves forward.', '');
  ok(p.status === 200 && /class="lvday"/.test(p.text) && /<details class="lb"/.test(p.text) && /class="rc"><span class="badge">#1</.test(p.text), `board (${lang}): Day pill, rising cards and clickable completed bubbles`);
  ok(2 * (p.text.match(/<details/g) || []).length === (p.text.match(/class="ddx" data-close>/g) || []).length && (p.text.match(/<details/g) || []).length === (p.text.match(/<p class="ddc top">/g) || []).length && /\[data-close\]/.test(p.text), `board (${lang}): every expandable (records and full bubble records) ends with a Close button that works`);
  ok(!/Secret Visitor Name|secret\.visitor|@example\.org|HELD-LIVING-SECRET/.test(p.text), `board (${lang}): no visitor name, email or held idea`);
  ok(!BANNED.test(plain) && !/popularity|leading ideas|most good|reached/i.test(plain), `board (${lang}): no banned wording`);
}
const en = await call({ path: 'practice/ai/ideas' });
ok(/Round 1 · Day 1/.test(en.text) && /Every vote and reason is shown here/.test(en.text) && /Ideas ranked by this bubble/.test(en.text), 'board keeps each living bubble\u2019s full record (ideas, votes, rankings)');
ok(/data-stress="3"/.test(en.text) && /Stress test: three participants are deliberately trying to trick the group/.test(en.text) && /Some rounds are labelled stress tests/.test(en.text) && /Stress-test participant/.test(en.text) && /id="stress-watch"/.test(en.text) && /class="lvstress"/.test(en.text) && !/<a[^>]*class="lvstress"/.test(en.text), 'board labels the Day 2 three-participant stress test in plain text, marks the participants, and lists planted ideas');
// ---------- simplified board (Kevin 24 Nov 2026, t1163u): clear goal, Top 5 only, AI labels, open test summary, logs tucked away ----------
{
  const plain = en.text.replace(/<style>[\s\S]*?<\/style>/g, '').replace(/<script[\s\S]*?<\/script>/g, '');
  ok(/class="lvday">Open 33-day practice test</.test(en.text) && /<h1>The 33-Round AI Trial<\/h1>/.test(en.text) && /A simulated practice among AI participants, before real people join on 1 January 2027/.test(en.text) && /every test result is shown openly/.test(en.text), 'simplified board: clear open-test goal at the top');
  ok(/class="lvstat">Day \d+ of 33 · \d+ practice rounds? completed · as of /.test(en.text), 'simplified board: compact Day N of 33 · practice rounds · as of date line');
  const cards = (en.text.match(/<div class="rc"><span class="badge">#\d+/g) || []);
  ok(cards.length >= 1 && cards.length <= 5 && cards.every((c, i) => c.endsWith('#' + (i + 1))), 'simplified board: one Top 5 list, #1 to #' + cards.length + ' (' + cards.length + ' cards)');
  ok((en.text.match(/class="lvh"[^>]*>Top ideas so far</g) || []).length === 1, 'simplified board: one Top ideas heading');
  ok(!/Newly entered|being tested|Ideas rising</.test(plain), 'simplified board: no second "Newly entered" list');
  ok(!/Starter idea|Fair-average score|Ranking rooms|Rankings: \d|From an AI participant|\d\.\d\d\b/.test(plain), 'simplified board: no "Starter idea", score decimals or ranking jargon');
  const top = en.text.split('id="top5"')[1].split('class="tsum"')[0];
  ok(/class="tg">AI test idea</.test(top) && (top.match(/class="tg[^"]*">([^<]+)</g) || []).every(x => /AI test idea|Visitor practice idea/.test(x)), 'simplified board: every Top 5 card is labelled "AI test idea" or "Visitor practice idea" (Rule 6)');
  ok(/class="tsum" id="tests"><h2>What the 33-round test found<\/h2>/.test(en.text) && /We ran 33 practice rounds to test the scoring\. No idea could reach the Top 5 from one lucky round, and ideas added late still rose to #2 and #3\./.test(en.text) && !/independently checked at 6:47 AM AWST/.test(en.text) && /<details class="tsmore">/.test(en.text) && !/<details class="tsmore"[^>]* open/.test(en.text) && /30 of 33 rooms/.test(en.text) && /0 single-round ideas in the Top 5/.test(en.text) && /from 30 to 15 rooms/.test(en.text) && /Rounds 16 and 17\) rose to #2 and #3/.test(en.text) && /8 am, 4 pm and midnight AWST/.test(en.text), 'simplified board: Kevin\'s exact 33-round summary line, fuller notes in a closed dropdown, verified Test 1 / Test 2 figures kept');
  ok(/<details class="lvrec" id="latest"><summary>(See completed practice rounds and full records \(\d+ completed\)|See all \d+ completed practice rounds \(over \d+ days\))<\/summary>/.test(en.text) && !/<details class="lvrec"[^>]* open/.test(en.text), 'simplified board: completed rounds tucked inside one closed <details>');
  ok(en.text.indexOf('id="top5"') < en.text.indexOf('class="tsum"') && en.text.indexOf('class="tsum"') < en.text.indexOf('class="lvrec"') && en.text.indexOf('class="lvrec"') < en.text.indexOf('<details class="lb"'), 'simplified board: order is goal, Top 5, test summary, then the tucked-away records');
  const L = await import('../lib/circles/practice-living.js');
  const mk = (id, board, p, source = 'ai') => ({ id, body: 'Idea ' + id, source, board, ranking_passes: p });
  const r1 = L.topFive([mk(1, 'established', 2), mk(2, 'testing', 1), mk(3, 'testing', 1), mk(4, 'testing', 0), mk(5, 'testing', 1), mk(6, 'testing', 1), mk(7, 'testing', 1)]);
  ok(r1.top.map(c => c.id).join() === '1,2,3,5,6' && r1.early && r1.top.map(c => c.rank).join() === '1,2,3,4,5', 'topFive: settled ideas first, then once-ranked ideas fill to 5, never-ranked skipped, early note on');
  const r2 = L.topFive([1, 2, 3, 4, 5, 6].map(i => mk(i, 'established', 2)).concat([mk(9, 'testing', 1)]));
  ok(r2.top.length === 5 && r2.top.every(c => c.board === 'established') && !r2.early, 'topFive: once five ideas have settled, only settled ideas show and the early note goes');
  ok(L.ideaLabel({ source: 'seed' }) === 'AI test idea' && L.ideaLabel({ source: 'ai' }) === 'AI test idea' && L.ideaLabel({ source: 'human' }) === 'Visitor practice idea', 'ideaLabel: seed and AI ideas are "AI test idea", visitors\u2019 are "Visitor practice idea"');
  for (const lang of ['fr', 'es', 'ar', 'zh', 'ru', 'pt', 'hi', 'id', 'ja', 'de', 'sw']) {
    const p = await call({ path: 'practice/ai/ideas', qs: '&lang=' + lang });
    const pl = p.text.replace(/<style>[\s\S]*?<\/style>/g, '').replace(/<script[\s\S]*?<\/script>/g, '');
    ok(!/Starter idea|Fair-average score|Ranking rooms|AI test idea|How the fairness test is going|What the 33-round test found|See the full test notes|We ran 33 practice rounds to test the scoring|Top 5 practice ideas|Top ideas so far|The 33-Round AI Trial|A simulated practice among AI participants|Open 33-day practice test|See completed practice rounds/.test(pl) && /class="tsum"/.test(p.text), `simplified board (${lang}): new wording translated, no stale English`);
  }
}
ok(/href="\/practice\/ai">Try a practice round/.test(en.text) && /href="\/circles">Take part from 1 January/.test(en.text), 'board: both buttons');
const viaCircles = await call({ path: 'practice/ai/ideas' }); ok(viaCircles.status === 200, '/circles/practice/ai/ideas uses the same route');
const start = await call({ path: 'practice/ai' });
ok(/class="pxday"><a href="\/practice\/ai\/ideas"><span class="badge">Day \d+ of 33/.test(start.text), 'welcome page links to the 33-day board with the Day pill');
ok(/data-sitekey|cf-turnstile/.test(start.text) || !process.env.TURNSTILE_SITE_KEY, 'Turnstile block still present when a site key is set');
const fr = await call({ path: 'practice/ai/ideas', qs: '&lang=fr' });
ok(!/>Top 5 practice ideas</.test(fr.text) && !/>Top ideas so far</.test(fr.text) && !/>The 33-Round AI Trial</.test(fr.text) && !/How the fairness test is going/.test(fr.text) && !/What the 33-round test found/.test(fr.text), 'board headings are translated (French)');
// ---------- /circles practice card (Kevin t1145u) ----------
for (const lang of ['en', 'fr', 'ar', 'ja', 'zh', 'de', 'es', 'ru', 'pt', 'hi', 'id', 'sw']) {
  const h = (await call({ path: '', qs: '&lang=' + lang })).text, qs = lang === 'en' ? '' : '?lang=' + lang;
  const ideas = 'https://theperthagreement.com' + (lang === 'en' ? '' : '/' + lang) + '/ideas-so-far';
  const i1 = h.indexOf('class="pxc pxa-try"'), i2 = h.indexOf('id="join"');
  const card = i1 >= 0 ? h.slice(i1, i1 + 2500) : '';
  // Minimal first screen (3 Dec 2026): the play button and one line sit on the first screen; the explanation and ideas link sit in How it works.
  const play = h.indexOf('class="jm-btn2" href="/practice/ai' + qs + '"'), how = h.indexOf('class="howbox jm-how"');
  const hw = how >= 0 ? h.slice(how, how + 9000) : '';
  ok(play > 0 && play < i2 && how > play && hw.includes(`href="${ideas}"`) && !/class="pxc-day">/.test(h), `/circles (${lang}): play button on first screen, ideas-so-far link in How it works, no Day pill`);
  ok(i2 >= 0 && play < i2, `/circles (${lang}): first screen first, sign-up step after Count me in`);
  ok(hw && !BANNED.test(hw) && !/popularity|leading ideas|most good|reached/i.test(hw) && (lang === 'en' || !/Try a Thought Bubble|See the ideas emerging so far|Come and have a play\.|Explore today/.test(hw)), `/circles (${lang}): translated, no banned wording`);
}

// ---------- PA-94 public Top 5 JSON (theperthagreement.com/ideas-so-far) ----------
const pub = await L.topFivePublic(q);
ok(Array.isArray(pub.ideas) && pub.ideas.length <= 5, 'topFivePublic: at most five ideas');
const allowedTop = new Set(['updated_at', 'early', 'ideas']);
const allowedIdea = new Set(['rank', 'text', 'source', 'seen', 'settled']);
ok(Object.keys(pub).every(k => allowedTop.has(k)), 'topFivePublic: only public top-level keys');
ok(pub.ideas.every(i => Object.keys(i).every(k => allowedIdea.has(k))), 'topFivePublic: only public idea keys');
ok(pub.ideas.every(i => typeof i.text === 'string' && typeof i.rank === 'number' && (i.source === 'ai' || i.source === 'human') && typeof i.seen === 'number' && typeof i.settled === 'boolean'), 'topFivePublic: field types');
const blob = JSON.stringify(pub);
ok(!/secret\.visitor@example\.org|Secret Visitor Name|HELD-LIVING-SECRET|session_id/.test(blob) && !/"id"\s*:/.test(blob), 'topFivePublic: no names, emails, held ideas or ids');
ok(typeof pub.early === 'boolean' && (pub.updated_at === null || /\d{4}-\d{2}-\d{2}T/.test(pub.updated_at)), 'topFivePublic: early flag and ISO updated_at');
const boardTop = L.topFive(await X.risingIdeas(q, 100));
ok(pub.ideas.map(i => i.text).join('\n') === boardTop.top.map(c => c.body).join('\n') && pub.early === boardTop.early, 'topFivePublic: same Top 5 and early state as the board');

import top5route from '../lib/routes/practice-top5.js';
function callTop5({ method = 'GET', origin = '' } = {}) {
  return new Promise(async resolve => {
    const headers = { host: 'preview.test' };
    if (origin) headers.origin = origin;
    const req = { method, url: '/api/pub?r=practice-top5', headers };
    const h = {};
    const res = { statusCode: 200, setHeader: (k, v) => { h[k.toLowerCase()] = v; }, end: s => {
      let j = null; try { j = JSON.parse(s || '{}'); } catch {}
      resolve({ status: res.statusCode, headers: h, json: j, text: s || '' });
    } };
    await top5route(req, res);
  });
}
const t5 = await callTop5({ origin: 'https://theperthagreement.com' });
ok(t5.status === 200 && t5.headers['access-control-allow-origin'] === 'https://theperthagreement.com' && t5.headers['cache-control'] === 'public, max-age=0, s-maxage=60' && Array.isArray(t5.json.ideas), 'practice-top5.json: 200, CORS for theperthagreement.com, 60s CDN cache');
const t5www = await callTop5({ origin: 'https://www.theperthagreement.com' });
ok(t5www.headers['access-control-allow-origin'] === 'https://www.theperthagreement.com', 'practice-top5.json: CORS for www.theperthagreement.com');
const t5bad = await callTop5({ origin: 'https://evil.example' });
ok(!t5bad.headers['access-control-allow-origin'], 'practice-top5.json: no CORS for other origins');
const t5none = await callTop5({});
ok(t5none.status === 200 && t5none.headers['vary'] === 'Origin' && !t5none.headers['access-control-allow-origin'], 'practice-top5.json: no-Origin still varies on Origin, no CORS');
ok(t5.headers['vary'] === 'Origin' && t5bad.headers['vary'] === 'Origin', 'practice-top5.json: Vary Origin on allowed and denied origins');
const t5opt = await callTop5({ method: 'OPTIONS', origin: 'https://theperthagreement.com' });
ok(t5opt.status === 204 && t5opt.headers['access-control-allow-origin'] === 'https://theperthagreement.com', 'practice-top5.json: OPTIONS preflight for theperthagreement.com');
const t5post = await callTop5({ method: 'POST', origin: 'https://theperthagreement.com' });
ok(t5post.status === 405 && t5post.headers['vary'] === 'Origin', 'practice-top5.json: POST is refused');

console.log(`\n${pass} passed`);
