// One new idea per person per bubble week; improvements and comments unlimited; ideas numbered (23 Nov 2026).
// Run: node scripts/test_idea_week.mjs   (in-memory database, no email, engine off)
import assert from 'node:assert/strict';
import fs from 'node:fs';
process.env.PGLITE_DIR = 'memory://';
process.env.SESSION_SECRET ||= 'test-secret-for-circles-0123456789';
process.env.ADMIN_PASSWORD ||= 'admin-password-for-tests-0123';
for (const k of ['DATABASE_URL', 'POSTGRES_URL', 'TURNSTILE_SECRET_KEY', 'RESEND_API_KEY', 'CIRCLES_ENGINE', 'VERCEL_ENV']) delete process.env[k];
const { db } = await import('../lib/core.js');
const { circlesSchema } = await import('../lib/circles/schema.js');
const A = await import('../lib/circles/api.js');
const S = await import('../lib/circles/simulate.js');
const G = await import('../lib/circles/guard.js');
const { t } = await import('../lib/circles/i18n.js');
const q = await db(); await circlesSchema(q);
let pass = 0; const ok = (c, m) => { assert.ok(c, m); pass++; console.log('PASS ' + m); };
function call({ method = 'GET', path, body, cookie = '' }) {
  return new Promise(async resolve => {
    const data = body === undefined ? '' : JSON.stringify(body);
    const req = { method, url: `/api/circles?path=${encodeURIComponent(path)}`, headers: { host: 'preview.test', 'x-forwarded-proto': 'https', 'content-type': 'application/json', cookie }, socket: { remoteAddress: '127.0.0.1' }, async *[Symbol.asyncIterator]() { if (data) yield data; } };
    const h = {}; const res = { statusCode: 200, setHeader: (k, v) => { h[k.toLowerCase()] = v; }, getHeader: k => h[k.toLowerCase()], end: s => { let j = null; try { j = JSON.parse(s); } catch {} resolve({ status: res.statusCode, headers: h, json: j }); } };
    await A.handle(req, res);
  });
}
await S.seedPeople(q, 6, { now: new Date('2026-12-20T00:00:00Z') });
const people = (await q(`SELECT id FROM cx_people ORDER BY id LIMIT 5`)).map(r => r.id);
const now = Date.now();
async function circle(week, code) {
  const c = (await q(`INSERT INTO cx_circles(week_no, code, opens_at, fades_at) VALUES($1,$2,$3,$4) RETURNING id`, [week, code, new Date(now - 36e5).toISOString(), new Date(now + 3 * 864e5).toISOString()]))[0].id;
  const cookies = [];
  for (const [i, pid] of people.entries()) {
    await q(`INSERT INTO cx_members(circle_id, person_id, token_hash) VALUES($1,$2,$3)`, [c, pid, G.hashToken(`${code}-${i}`)]);
    const r = await call({ path: `c/${code}-${i}` }); cookies.push(String(r.headers['set-cookie']).split(';')[0]);
  }
  return { id: c, cookies };
}
const post = (cookie, body) => call({ method: 'POST', path: 'api/post', cookie, body });
const W1 = await circle(1, 'W1TEST'), [me, other] = W1.cookies;

let r = await post(me, { body: 'Every school serves a hot breakfast made with local food.', is_idea: true });
ok(r.json.ok, 'first new idea of the week is accepted');
const first = r.json.id;
r = await post(me, { body: 'A second brand-new idea in the same week.', is_idea: true });
ok(r.status === 409 && r.json.error === A.IDEA_LIMIT_MSG && r.json.limit === 'idea', 'a second new idea that week gets the friendly limit message');
ok(A.IDEA_LIMIT_MSG === 'You\u2019ve shared your idea for this week. You can still improve others\u2019 ideas.', 'the message reads as agreed');
r = await post(me, { body: 'A comment is always welcome.' });
ok(r.json.ok, 'comments stay unlimited after the idea');
const comment = r.json.id;
r = await call({ method: 'POST', path: 'api/idea', cookie: me, body: { post_id: comment, on: true } });
ok(r.status === 409 && r.json.error === A.IDEA_LIMIT_MSG, 'turning a comment into a second idea is held to the same limit');
r = await post(other, { body: 'Community kitchens in every neighbourhood.', is_idea: true });
ok(r.json.ok, 'another member keeps their own idea for the week');
const theirs = r.json.id;
for (const n of [1, 2, 3]) { r = await call({ method: 'POST', path: 'api/improve', cookie: me, body: { post_id: theirs, body: `Community kitchens, version ${n + 1}.` } }); ok(r.json.ok, `improving another's idea is unlimited (${n})`); }
let room = (await call({ path: 'api/room', cookie: me })).json;
ok(room.me.ideaShared === true, 'the room knows this member has shared their idea this week');
ok((await call({ path: 'api/room', cookie: W1.cookies[2] })).json.me.ideaShared === false, 'a member who has not shared yet still can');
r = await call({ method: 'POST', path: 'api/idea', cookie: me, body: { post_id: first, on: false } });
ok(r.json.ok, 'withdrawing your idea is always fine');
r = await call({ method: 'POST', path: 'api/idea', cookie: me, body: { post_id: comment, on: true } });
ok(r.json.ok, 'after withdrawing, a different post can be offered instead');
r = await call({ method: 'POST', path: 'api/idea', cookie: me, body: { post_id: first, on: true } });
ok(r.status === 409, 'but still only one at a time');
// a new week, a new idea
const W2 = await circle(2, 'W2TEST');
r = await post(W2.cookies[0], { body: 'Next week: a fresh idea.', is_idea: true });
ok(r.json.ok, 'next week brings a fresh allowance');
r = await post(W2.cookies[0], { body: 'And another in week 2.', is_idea: true });
ok(r.status === 409, 'and the limit applies again in week 2');
// ---- race: five simultaneous tries give exactly one idea ----
const W3 = await circle(3, 'W3TEST');
const tries = await Promise.all([1, 2, 3, 4, 5].map(n => post(W3.cookies[0], { body: `Simultaneous idea ${n}`, is_idea: true })));
ok(tries.filter(x => x.json?.ok).length === 1 && tries.filter(x => x.status === 409).length === 4, '5 simultaneous new ideas from one person: exactly 1 accepted, 4 get the friendly limit');
const ideasNow = async (cid, mem) => (await q(`SELECT count(*)::int n FROM cx_posts p JOIN cx_members m ON m.id=p.member_id WHERE p.circle_id=$1 AND p.is_idea AND m.person_id=$2`, [cid, mem]))[0].n;
ok(await ideasNow(W3.id, people[0]) === 1, 'and the database holds exactly one idea for them');
const cms = [];
for (const n of [1, 2, 3, 4, 5]) cms.push((await post(W3.cookies[1], { body: `Comment ${n}` })).json.id);
const flips = await Promise.all(cms.map(id => call({ method: 'POST', path: 'api/idea', cookie: W3.cookies[1], body: { post_id: id, on: true } })));
ok(flips.filter(x => x.json?.ok).length === 1 && await ideasNow(W3.id, people[1]) === 1, '5 simultaneous comment-to-idea switches: exactly 1 becomes an idea');
// ---- your own improvement edits your idea, keeping its number ----
const mine = (await q(`SELECT p.id, p.idea_no FROM cx_posts p JOIN cx_members m ON m.id=p.member_id WHERE p.circle_id=$1 AND p.is_idea AND m.person_id=$2`, [W3.id, people[0]]))[0];
const before = (await q(`SELECT count(*)::int n FROM cx_posts WHERE circle_id=$1 AND is_idea`, [W3.id]))[0].n;
r = await call({ method: 'POST', path: 'api/improve', cookie: W3.cookies[0], body: { post_id: mine.id, body: 'Simultaneous idea, now clearer.' } });
const after = (await q(`SELECT id, idea_no, body FROM cx_posts WHERE id=$1`, [mine.id]))[0];
ok(r.json.ok && r.json.edited && after.body === 'Simultaneous idea, now clearer.' && after.idea_no === mine.idea_no, 'improving your own idea edits it in place and keeps its number');
ok((await q(`SELECT count(*)::int n FROM cx_posts WHERE circle_id=$1 AND is_idea`, [W3.id]))[0].n === before, 'and creates no second card to vote on');
r = await call({ method: 'POST', path: 'api/improve', cookie: W3.cookies[0], body: { post_id: (await q(`SELECT p.id FROM cx_posts p JOIN cx_members m ON m.id=p.member_id WHERE p.circle_id=$1 AND p.is_idea AND m.person_id=$2`, [W3.id, people[1]]))[0].id, body: 'Building on theirs.' } });
ok(r.json.ok && !r.json.edited, 'improving someone else\u2019s idea still makes a linked new version (unlimited)');
// ---- cards handed in from elsewhere cannot be withdrawn by the host seat ----
const hostMember = (await q(`SELECT id FROM cx_members WHERE circle_id=$1 ORDER BY id LIMIT 1`, [W3.id]))[0].id;
const placedIds = [];
for (const kind of ['rising', 'open']) placedIds.push((await q(`INSERT INTO cx_posts(circle_id,member_id,body,is_idea,status,placed) VALUES($1,$2,$3,TRUE,'visible',$4) RETURNING id`, [W3.id, hostMember, 'A card from elsewhere (' + kind + ')', kind]))[0].id);
const carriedIdea = (await q(`INSERT INTO cx_ideas(post_id,from_circle_id,from_week,body,support_count,status,carry_count) VALUES($1,$2,2,'Carried card',2,'carried',1) RETURNING id`, [first, W1.id]))[0].id;
placedIds.push((await q(`INSERT INTO cx_posts(circle_id,member_id,body,is_idea,status,carry_of,placed) VALUES($1,$2,'Carried card',TRUE,'visible',$3,'carry') RETURNING id`, [W3.id, hostMember, carriedIdea]))[0].id);
for (const id of placedIds) { r = await call({ method: 'POST', path: 'api/idea', cookie: W3.cookies[0], body: { post_id: id, on: false } }); ok(r.status === 403 && r.json.error === A.WITHDRAW_MSG, `the host seat cannot withdraw a handed-in card (${id})`); }
ok((await q(`SELECT count(*)::int n FROM cx_posts WHERE id = ANY($1::int[]) AND is_idea`, [placedIds]))[0].n === 3, 'handed-in cards stay in the bubble');
r = await call({ method: 'POST', path: 'api/idea', cookie: W3.cookies[2], body: { post_id: mine.id, on: false } });
ok(r.status === 403, 'nobody can withdraw another person\u2019s idea');
// ---- stable numbers ----
const nums = await q(`SELECT id, idea_no FROM cx_posts WHERE circle_id=$1 AND is_idea ORDER BY id`, [W3.id]);
ok(nums.every((x, i) => x.idea_no === i + 1), 'every idea gets the next number in arrival order, handed-in cards included');
r = await call({ method: 'POST', path: 'api/idea', cookie: W3.cookies[1], body: { post_id: nums[1].id, on: false } });
const newer = (await post(W3.cookies[3], { body: 'A later idea.', is_idea: true })).json.id;
const n2 = Object.fromEntries((await q(`SELECT id, idea_no FROM cx_posts WHERE circle_id=$1 AND idea_no IS NOT NULL`, [W3.id])).map(x => [x.id, x.idea_no]));
ok(n2[nums[0].id] === 1 && n2[nums[2].id] === 3 && n2[newer] === nums.length + 1, 'withdrawing an idea never renumbers the others; the next idea takes a new number');
await q(`UPDATE cx_posts SET status='held' WHERE id=$1`, [newer]); await q(`UPDATE cx_posts SET status='visible' WHERE id=$1`, [newer]);
ok((await q(`SELECT idea_no FROM cx_posts WHERE id=$1`, [newer]))[0].idea_no === nums.length + 1, 'a hold and an approval keep the same number');
r = await call({ method: 'POST', path: 'api/idea', cookie: W3.cookies[1], body: { post_id: nums[1].id, on: true } });
ok(r.json.ok && (await q(`SELECT idea_no FROM cx_posts WHERE id=$1`, [nums[1].id]))[0].idea_no === 2, 're-sharing a withdrawn idea brings back its own number');
const room3 = (await call({ path: 'api/room', cookie: W3.cookies[0] })).json;
ok(room3.posts.filter(x => x.is_idea).every(x => Number.isInteger(x.idea_no)), 'the room receives each idea\u2019s stored number');
// numbering in the room script and wording
const js = fs.readFileSync('public/circles-assets/room.js', 'utf8');
ok(/function ideaLabel\(p\)\{var n=p\.idea_no/.test(js) && js.includes("T('Idea {n}',{n:n})") && js.includes("T('Your idea')+' · '+T('Improves Idea {n}',{n:imp})"), 'the bubble page shows each idea\u2019s stored number, and "Your idea · Improves Idea N" on your own improvement');
ok(js.includes("j.limit==='idea'?T(LIMIT)") && (js.match(/errOf\(j\)/g) || []).length >= 3, 'the room shows the limit message in the reader\u2019s language');
ok(js.includes('S.me.ideaShared') && js.includes('You\u2019ve shared your idea for this week.'), 'the bubble page shows the limit kindly instead of the tick box');
ok(t('Idea {n}', 'fr', { n: 2 }) === 'Idée 2' && t(A.IDEA_LIMIT_MSG, 'es') !== A.IDEA_LIMIT_MSG, 'translations are in place');
const hopes = await new Promise(async res => { const h = {}; await A.handle({ method: 'GET', url: '/api/circles?path=hopes', headers: { host: 'x' }, socket: {} }, { statusCode: 200, setHeader: () => {}, getHeader: () => {}, end: s => res(String(s)) }); });
// Combined branch (23 Nov 2026): Kevin's approved short rules page wins and has no FAQ, so the one-idea rule is explained
// where it happens (the room's kind limit message, checked above). Adding a line to the short page is an open choice for Kevin.
ok(hopes.includes('When a majority of the group agrees, the idea moves forward.') && !hopes.includes('When a majority of the bubble agrees, the idea moves forward.') && !hopes.includes('How many ideas can I share?'), 'the short rules page is the approved one (no FAQ added)');
// ---- round 5: an edit clears the votes on that idea and shows a gentle note ----
const W5 = await circle(5, 'W5TEST');
const ed = (await post(W5.cookies[0], { body: 'Plant shade trees on the school run.', is_idea: true })).json.id;
const other5 = (await post(W5.cookies[1], { body: 'A different idea.', is_idea: true })).json.id;
for (const [i, c] of [[1, 'yes'], [2, 'yes'], [3, 'no']]) await call({ method: 'POST', path: 'api/choose', cookie: W5.cookies[i], body: { post_id: ed, choice: c } });
await call({ method: 'POST', path: 'api/choose', cookie: W5.cookies[2], body: { post_id: other5, choice: 'yes' } });
const tally = async id => (await q(`SELECT (SELECT count(*)::int FROM cx_votes WHERE post_id=$1) y, (SELECT count(*)::int FROM cx_objections WHERE post_id=$1) n`, [id]))[0];
let tb = await tally(ed);
ok(tb.y === 2 && tb.n === 1, 'two Yes and one No recorded before the edit');
r = await call({ method: 'POST', path: 'api/improve', cookie: W5.cookies[0], body: { post_id: ed, body: 'Plant shade trees on the school run.' } });
ok(r.json.ok && !r.json.edited && (await tally(ed)).y === 2, 'saving the same words changes nothing and keeps the votes');
r = await call({ method: 'POST', path: 'api/improve', cookie: W5.cookies[0], body: { post_id: ed, body: 'Plant shade trees along the school run, with the council.' } });
tb = await tally(ed);
ok(r.json.ok && r.json.edited && r.json.cleared === 3 && tb.y === 0 && tb.n === 0, 'editing your idea clears everyone\u2019s Yes and No on it');
ok((await tally(other5)).y === 1, 'votes on other ideas are untouched');
const room5 = (await call({ path: 'api/room', cookie: W5.cookies[2] })).json;
const card5 = room5.posts.find(x => x.id === ed);
ok(card5 && card5.edited_at && card5.body.includes('council') && !room5.posts.find(x => x.id === other5).edited_at, 'the room marks only the edited card as edited');
ok(js.includes("p.edited_at?'<p class=\"small muted iedit\">'+esc(T('Edited \u2014 please look again'))") && t('Edited \u2014 please look again', 'fr') !== 'Edited \u2014 please look again' && t('Edited \u2014 please look again', 'ar') !== 'Edited \u2014 please look again', 'the card shows a small, translated "Edited \u2014 please look again" note');
ok(!/\d+\s*(votes?|Yes)/i.test(card5.body) && !('votes' in card5) && !('yes' in card5), 'no counts are shown with the note');
// a held idea cannot be edited until it is back
await q(`UPDATE cx_posts SET status='held', screen_reason='test' WHERE id=$1`, [ed]);
r = await call({ method: 'POST', path: 'api/improve', cookie: W5.cookies[0], body: { post_id: ed, body: 'Another try.' } });
ok(r.status === 409 && r.json.error === 'This idea is on hold for now, so it can\u2019t be edited yet.' && (await q(`SELECT body FROM cx_posts WHERE id=$1`, [ed]))[0].body.includes('council'), 'editing a held idea says simply that it is on hold for now');
ok(t(A.HELD_EDIT_MSG, 'es') !== A.HELD_EDIT_MSG, 'and that message is translated');
r = await call({ method: 'POST', path: 'api/improve', cookie: W5.cookies[1], body: { post_id: ed, body: 'Not mine.' } });
ok(r.status === 400 && r.json.error === 'Only offered ideas can be improved.', 'someone else still cannot see or improve a held idea');
await q(`UPDATE cx_posts SET status='visible', screen_reason=NULL WHERE id=$1`, [ed]);
// ---- round 5: non-numeric ids get a polite 400 ----
for (const [path, body] of [['api/idea', { post_id: 'abc', on: true }], ['api/idea', { post_id: 'abc', on: false }], ['api/improve', { post_id: 'abc', body: 'x' }], ['api/choose', { post_id: 'abc', choice: 'yes' }], ['api/object', { post_id: 'abc', reason: 'x' }], ['api/idea', { post_id: '99999999999', on: true }], ['api/improve', { post_id: '-3', body: 'x' }], ['api/report', { post_id: 'abc' }], ['api/post', { body: 'Hello', parent_id: 'abc' }]]) {
  r = await call({ method: 'POST', path, cookie: W5.cookies[0], body });
  ok(r.status === 400 && typeof r.json.error === 'string' && !/syntax|invalid input|NaN|out of range|error:/i.test(r.json.error), `${path} with post id ${JSON.stringify(body.post_id ?? body.parent_id)} answers a polite 400 ("${r.json.error}")`);
}
ok(A.postId('12') === 12 && A.postId(7) === 7 && A.postId('abc') === null && A.postId('12abc') === null && A.postId('0') === null && A.postId('2147483648') === null && A.postId(null) === null, 'the id check accepts only whole positive numbers that fit');
// ---- round 5: reporting a handed-in card never counts against the host ----
const W6 = await circle(6, 'W6TEST');
const host6 = (await q(`SELECT id FROM cx_members WHERE circle_id=$1 ORDER BY id LIMIT 1`, [W6.id]))[0].id;
const hostOwn = (await post(W6.cookies[0], { body: 'The host\u2019s own idea.', is_idea: true })).json.id;
const handed = [];
for (const kind of ['rising', 'open']) handed.push((await q(`INSERT INTO cx_posts(circle_id,member_id,body,is_idea,status,placed) VALUES($1,$2,$3,TRUE,'visible',$4) RETURNING id`, [W6.id, host6, 'Handed-in ' + kind, kind]))[0].id);
handed.push((await q(`INSERT INTO cx_posts(circle_id,member_id,body,is_idea,status,carry_of,placed) VALUES($1,$2,'Handed-in carried',TRUE,'visible',$3,'carry') RETURNING id`, [W6.id, host6, carriedIdea]))[0].id);
for (const id of handed) for (const i of [1, 2, 3]) { r = await call({ method: 'POST', path: 'api/report', cookie: W6.cookies[i], body: { post_id: id, reason: 'test' } }); ok(r.status === 200, `report on handed-in card ${id} accepted`); }
const hostRow = (await q(`SELECT status FROM cx_members WHERE id=$1`, [host6]))[0];
ok(hostRow.status === 'member', 'nine reports on three handed-in cards do not suspend the host');
ok((await q(`SELECT count(*)::int n FROM cx_reports WHERE reported_id=$1`, [host6]))[0].n === 0, 'and none are recorded against the host');
ok((await q(`SELECT status FROM cx_posts WHERE id=$1`, [hostOwn]))[0].status === 'visible', 'the host\u2019s own idea stays visible');
ok((await q(`SELECT count(*)::int n FROM cx_posts WHERE id = ANY($1::int[]) AND status='held'`, [handed]))[0].n === 3, 'the reported handed-in cards are hidden for a person to look at');
for (const i of [1, 2]) await call({ method: 'POST', path: 'api/report', cookie: W6.cookies[i], body: { post_id: hostOwn, reason: 'test' } });
ok((await q(`SELECT status FROM cx_members WHERE id=$1`, [host6]))[0].status === 'member' && (await q(`SELECT status FROM cx_posts WHERE id=$1`, [hostOwn]))[0].status === 'held', 'two reports on the host\u2019s OWN idea hide it but do not suspend (threshold is three)');
await call({ method: 'POST', path: 'api/report', cookie: W6.cookies[3], body: { post_id: hostOwn, reason: 'test' } });
ok((await q(`SELECT status FROM cx_members WHERE id=$1`, [host6]))[0].status === 'suspended', 'three reports on the host\u2019s OWN idea pause the real author');
const outsider = (await q(`SELECT id FROM cx_members WHERE circle_id=$1 ORDER BY id DESC LIMIT 1`, [W5.id]))[0].id;
r = await call({ method: 'POST', path: 'api/report', cookie: W6.cookies[1], body: { member_id: outsider } });
ok(r.status === 400 && (await q(`SELECT count(*)::int n FROM cx_reports WHERE reported_id=$1`, [outsider]))[0].n === 0, 'a report cannot count against someone who is not in this bubble');
// ---- public wording (review, 23 Nov 2026 5:42 AM AWST): one wording, a majority of the bubble, in all 11 languages ----
// Open bubbles seat 3 to 5 (draw.js supportSeats), so "three of the five" is not true for every bubble.
const BUB = JSON.parse(fs.readFileSync('lib/circles/i18n-bubbles.json', 'utf8'));
const pagesSrc = fs.readFileSync('lib/circles/pages.js', 'utf8');
const { t: tr } = await import('../lib/circles/i18n.js');
ok(!Object.keys(BUB).some(k => /one short of a majority|alive once/.test(k)), 'the old "two supporters, one short of a majority, keep it alive once" strings are gone');
// No self-vote (4 Dec 2026): "most of the others agree" (a majority of the votes cast by the others).
const RULE_KEYS = ['Ideas are read without names or titles. Nobody votes on their own idea. When most of the others agree, the idea moves forward. Then the bubble fades, and you can confirm again for the next week.'];
const MAJW = { fr: 'la plupart', es: 'mayoría', ar: 'معظم', zh: '多数', ru: 'большинство', pt: 'maioria', hi: 'अधिकांश', id: 'sebagian besar', ja: '多数', de: 'die meisten', sw: 'Wengi' };
const THREE = { fr: 'trois des cinq', es: 'tres de los cinco', ar: 'ثلاثة من الخمسة', zh: '五人中有三人', ru: 'трое из пяти', pt: 'três dos cinco', hi: 'पाँच में से तीन', id: 'tiga dari lima', ja: '5人のうち3人', de: 'drei der fünf', sw: 'Watatu kati ya watano' };
ok(!/three of the five/.test(pagesSrc), 'pages.js no longer says "three of the five"');
for (const k of RULE_KEYS) { ok(pagesSrc.includes(k.slice(0, 70)), 'the page uses: ' + k.slice(0, 50)); for (const [l, frag] of Object.entries(MAJW)) { const v = tr(k, l); ok(v !== k && v.includes(frag) && !v.includes(THREE[l]), `${l}: "${k.slice(0, 30)}…" says most of the others`); } }
ok(/machine translated/.test(BUB._note.public_rules_r6 || ''), 'the new public wording is marked machine translated');
console.log(`\n${pass} passed`);
