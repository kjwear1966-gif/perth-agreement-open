// An author shares their own idea publicly (23 Nov 2026): author only, consent recorded, same moderation path,
// no vote / discussion leak, withdraw at any time, and the language strings.
// Run: node scripts/test_share_idea.mjs   (in-memory database, no email, engine off)
import assert from 'node:assert/strict';
import fs from 'node:fs';
process.env.PGLITE_DIR = 'memory://';
process.env.SESSION_SECRET ||= 'test-secret-for-circles-0123456789';
process.env.ADMIN_PASSWORD ||= 'admin-password-for-tests-0123';
for (const k of ['DATABASE_URL', 'POSTGRES_URL', 'TURNSTILE_SECRET_KEY', 'RESEND_API_KEY', 'CIRCLES_ENGINE', 'VERCEL_ENV', 'CIRCLES_PREVIEW_DATABASE_URL']) delete process.env[k];
const { db } = await import('../lib/core.js');
const { circlesSchema } = await import('../lib/circles/schema.js');
const A = await import('../lib/circles/api.js');
const S = await import('../lib/circles/simulate.js');
const G = await import('../lib/circles/guard.js');
const M = await import('../lib/moderation.js');
const SH = await import('../lib/circles/share.js');
const { t, phrases } = await import('../lib/circles/i18n.js');
const P = await import('../lib/circles/pages.js');
const ideasPage = (await import('../lib/routes/ideas-page.js')).default;
const ideasJson = (await import('../lib/routes/ideas-json.js')).default;
const heldback = (await import('../lib/routes/heldback.js')).default;
const q = await db(); await circlesSchema(q);
let pass = 0; const ok = (c, m) => { assert.ok(c, m); pass++; console.log('PASS ' + m); };
function call({ method = 'GET', path, body, cookie = '' }) {
  return new Promise(async resolve => {
    const data = body === undefined ? '' : JSON.stringify(body);
    const req = { method, url: `/api/circles?path=${encodeURIComponent(path)}`, headers: { host: 'preview.test', 'x-forwarded-proto': 'https', 'content-type': 'application/json', cookie }, socket: { remoteAddress: '127.0.0.1' }, async *[Symbol.asyncIterator]() { if (data) yield data; } };
    const h = {}; const res = { statusCode: 200, setHeader: (k, v) => { h[k.toLowerCase()] = v; }, getHeader: k => h[k.toLowerCase()], end: s => { let j = null; try { j = JSON.parse(s); } catch {} resolve({ status: res.statusCode, headers: h, json: j, text: String(s ?? '') }); } };
    await A.handle(req, res);
  });
}
function route(fn, url) {
  return new Promise(async resolve => {
    const h = {}; const res = { statusCode: 200, setHeader: (k, v) => { h[k.toLowerCase()] = v; }, end: s => resolve({ status: res.statusCode, text: String(s ?? ''), headers: h }) };
    await fn({ method: 'GET', url, headers: { host: 'preview.test' } }, res);
  });
}
const page = id => route(ideasPage, '/api/pub?r=ideas-page' + (id ? '&id=' + id : ''));
const list = async () => JSON.parse((await route(ideasJson, '/api/pub?r=ideas-json')).text);

await S.seedPeople(q, 6, { now: new Date('2026-12-20T00:00:00Z') });
const people = (await q(`SELECT id FROM cx_people ORDER BY id LIMIT 5`)).map(r => r.id);
const now = Date.now();
async function circle(week, code, { faded = false } = {}) {
  const c = (await q(`INSERT INTO cx_circles(week_no, code, opens_at, fades_at) VALUES($1,$2,$3,$4) RETURNING id`, [week, code, new Date(now - 36e5).toISOString(), new Date(now + 3 * 864e5).toISOString()]))[0].id;
  const cookies = [];
  for (const [i, pid] of people.entries()) {
    await q(`INSERT INTO cx_members(circle_id, person_id, token_hash) VALUES($1,$2,$3)`, [c, pid, G.hashToken(`${code}-${i}`)]);
    const r = await call({ path: `c/${code}-${i}` }); cookies.push(String(r.headers['set-cookie']).split(';')[0]);
  }
  return { id: c, cookies };
}
const post = (cookie, body) => call({ method: 'POST', path: 'api/post', cookie, body });
const share = (cookie, body) => call({ method: 'POST', path: 'api/share', cookie, body });
const unshare = (cookie, body) => call({ method: 'POST', path: 'api/unshare', cookie, body });
const room = cookie => call({ path: 'api/room', cookie }).then(r => r.json);

const roomJs0 = fs.readFileSync(new URL('../public/circles-assets/room.js', import.meta.url), 'utf8');
const W = await circle(1, 'SHTEST'), [me, other, third] = W.cookies;
const IDEA = 'Every school serves a hot breakfast made with local food.';
const SECRET_TALK = 'A private reply that must never leave the bubble.';
let r = await post(me, { body: IDEA, is_idea: true }); const mine = r.json.id;
r = await post(other, { body: 'Community kitchens in every neighbourhood.', is_idea: true }); const theirs = r.json.id;
await post(third, { body: SECRET_TALK, parent_id: mine });
// some private votes and a reason, which must never show anywhere public
await call({ method: 'POST', path: 'api/choose', cookie: other, body: { post_id: mine, choice: 'yes' } });
await call({ method: 'POST', path: 'api/choose', cookie: third, body: { post_id: mine, choice: 'no' } });
await call({ method: 'POST', path: 'api/object', cookie: third, body: { post_id: mine, reason: 'Needs a funding plan first' } });

// ---- private by default ----
let st = await room(me);
ok(st.shares && Object.keys(st.shares).length === 0, 'default is private: nothing is shared until the author chooses');
ok(st.me.inviteOrg === null && st.me.canShare === true, 'an author without an organisation on their invitation sees only the Anonymous choice');
ok((await q(`SELECT count(*)::int n FROM comments WHERE kind='bubble'`))[0].n === 0, 'no public copy exists before a choice');

// ---- author only ----
r = await share(other, { post_id: mine, as: 'anonymous', consent: true });
ok(r.status === 403 && r.json.error === SH.AUTHOR_ONLY_MSG, 'another member cannot share someone else\u2019s idea');
r = await share(me, { post_id: theirs, as: 'anonymous', consent: true });
ok(r.status === 403, 'the author cannot share another member\u2019s idea either');
const W2 = await circle(2, 'SHTEST2');
r = await share(W2.cookies[1], { post_id: mine, as: 'anonymous', consent: true });
ok(r.status === 403, 'the same person from another bubble session cannot reach a post outside their bubble seat');
r = await call({ method: 'POST', path: 'api/share', body: { post_id: mine, as: 'anonymous', consent: true } });
ok(r.status === 401, 'no bubble session, no sharing');
const cmt = (await post(me, { body: 'Just a comment, not an idea.' })).json.id;
r = await share(me, { post_id: cmt, as: 'anonymous', consent: true });
ok(r.status === 403, 'a plain comment cannot be shared, only your own idea');
const card = (await q(`INSERT INTO cx_posts(circle_id,member_id,body,is_idea,status,placed) VALUES($1,(SELECT id FROM cx_members WHERE circle_id=$1 ORDER BY id LIMIT 1),'A card from earlier bubbles',TRUE,'visible','rising') RETURNING id`, [W.id]))[0].id;
r = await share(me, { post_id: card, as: 'anonymous', consent: true });
ok(r.status === 403, 'a card handed in from other bubbles cannot be shared by its host seat');
r = await share(me, { post_id: 'abc', as: 'anonymous', consent: true });
ok(r.status === 400, 'a malformed id is refused gently');

// ---- explicit consent, nothing pre-ticked ----
r = await share(me, { post_id: mine, as: 'anonymous' });
ok(r.status === 400 && r.json.error === SH.CHOOSE_MSG, 'without an explicit yes nothing is shared');
r = await share(me, { post_id: mine, consent: true });
ok(r.status === 400 && r.json.error === SH.CHOOSE_MSG, 'without a chosen display nothing is shared (no default)');
r = await share(me, { post_id: mine, as: 'org', consent: true });
ok(r.status === 400, 'the organisation choice is refused when the invitation names no organisation');
ok((await q(`SELECT count(*)::int n FROM comments WHERE kind='bubble'`))[0].n === 0, 'refused tries leave no public copy');

// ---- consent recorded, into the normal moderation queue ----
const before = Date.now() - 5000;
r = await share(me, { post_id: mine, as: 'anonymous', consent: true });
ok(r.json.ok && r.json.share.state === 'pending', 'the author shares their own idea; it waits for the usual check');
const cid = r.json.share.id;
let row = (await q(`SELECT * FROM comments WHERE id=$1`, [cid]))[0];
ok(row.kind === 'bubble' && row.status === 'pending' && row.university_id === null, 'it enters the existing comments queue as pending');
ok(row.consent_publish === true && row.consent_policy_version === SH.SHARE_POLICY && new Date(row.consent_at).getTime() >= before, 'consent recorded with a timestamp and policy version');
ok(row.body === IDEA && row.name === null && row.country === null && row.affiliation === null && row.share_as === 'anonymous', 'only the idea\u2019s words go in: no name, no country, no organisation');
const ev = await q(`SELECT actor, op, at FROM moderation_events WHERE comment_id=$1`, [cid]);
ok(ev.length === 1 && ev[0].actor === 'author' && ev[0].op === 'author_share' && ev[0].at, 'the consent is in the append-only audit with its time');
const pend = await M.listPendingMeta(q);
ok(pend.some(x => x.id === cid && x.kind === 'bubble' && x.consent_publish === true), 'the hourly moderation list sees it like any other pending idea');
ok(!JSON.stringify(pend).includes(IDEA), 'the moderation list stays metadata only');
let j = await list();
ok(!j.ideas.some(i => i.id === cid) && (await page(cid)).status === 404, 'not public before moderation approves it (no bypass)');
r = await share(me, { post_id: mine, as: 'anonymous', consent: true });
ok(r.json.ok && r.json.already && (await q(`SELECT count(*)::int n FROM comments WHERE share_post_id=$1`, [mine]))[0].n === 1, 'sharing twice keeps one public copy');
st = await room(me);
ok(st.shares[mine]?.state === 'pending' && st.shares[mine].link === null, 'the author sees “waiting for our usual check”');
const st2 = await room(other);
ok(Object.keys(st2.shares).length === 0 && !/share/i.test(JSON.stringify(st2.posts)), 'other members are never told whether anyone shared');

// ---- moderation approves: public page, its own link, no leak ----
ok((await M.approve(q, { id: cid, actor: 'agent', request_id: 'share-test-approve' })).ok, 'the usual moderation approve publishes it');
j = await list();
const pubItem = j.ideas.find(i => i.id === cid);
ok(pubItem && pubItem.text === IDEA && pubItem.name === 'Anonymous' && pubItem.from === 'bubble', 'it is on the public JSON as Anonymous');
ok(pubItem.status === 'Discussed in a bubble' && pubItem.link === 'https://circle.theperthagreement.com/ideas/' + cid, 'with a simple status and its own shareable link');
ok(Object.keys(pubItem).sort().join() === 'country,date,files,from,id,link,name,role,source,status,student_body,text', 'the public item carries only these fields');
const one = await page(cid), all = await page();
ok(one.status === 200 && one.text.includes(IDEA) && one.text.includes('Discussed in a bubble') && !one.text.includes('Being discussed') && one.text.includes('/ideas/' + cid), 'its own public page shows the words, the status and the link');
ok(all.text.includes(IDEA) && all.text.includes(`href="/ideas/${cid}"`), 'the ideas page lists it with a link');
const leak = [SECRET_TALK, 'Community kitchens', 'Needs a funding plan', 'Member 1', 'Member 2', 'SHTEST', ' supports', 'Seed '];
for (const L of leak) ok(!one.text.includes(L) && !JSON.stringify(pubItem).includes(L), 'no leak on the public page or JSON: ' + L.trim());
const art = one.text.match(/<article[\s\S]*?<\/article>/)[0];
ok(!/vote|yes|support|member|\b[0-9]+ of [0-9]+\b/i.test(art.replace(IDEA, '')), 'the idea itself shows no votes, counts or members');
const person = (await q(`SELECT name, email, country FROM cx_people WHERE id=$1`, [people[0]]))[0];
ok(!one.text.includes(person.email) && !JSON.stringify(j).includes(person.email) && !JSON.stringify(j).includes(person.name), 'no email or personal name anywhere public');
st = await room(me);
ok(st.shares[mine].state === 'public' && st.shares[mine].link === '/ideas/' + cid, 'the author sees “Shared publicly” and the link');

// ---- status follows the bubble's outcome, never a count ----
await q(`INSERT INTO cx_ideas(post_id, from_circle_id, from_week, body, support_count, status) VALUES($1,$2,1,$3,3,'forwarded')`, [mine, W.id, IDEA]);
j = await list();
ok(j.ideas.find(i => i.id === cid).status === 'Moved forward by a bubble', 'when its bubble moves it forward the status says so');
ok(!JSON.stringify(j).includes('support_count') && !/"3"|: ?3[,}]/.test(JSON.stringify(j.ideas.find(i => i.id === cid))), 'and no count is shown');
// ---- status follows the carry chain (an idea carried to a new bubble lives on as a new post there) ----
const statusOf = async () => (await list()).ideas.find(i => i.id === cid).status;
await q(`DELETE FROM cx_ideas WHERE post_id=$1`, [mine]);
ok(await statusOf() === 'Discussed in a bubble', 'not forwarded: the always-true label');
const hop1 = (await q(`INSERT INTO cx_posts(circle_id,member_id,body,is_idea,status,placed) VALUES($1,(SELECT id FROM cx_members WHERE circle_id=$1 ORDER BY id LIMIT 1),$2,TRUE,'visible','carry') RETURNING id`, [W2.id, IDEA]))[0].id;
await q(`INSERT INTO cx_ideas(post_id, from_circle_id, from_week, body, support_count, status, carry_count, to_circle_id, to_week, to_post_id) VALUES($1,$2,1,$3,2,'carried',1,$4,2,$5)`, [mine, W.id, IDEA, W2.id, hop1]);
ok(await statusOf() === 'Discussed in a bubble', 'carried on, not yet forwarded: still the always-true label');
await q(`INSERT INTO cx_ideas(post_id, from_circle_id, from_week, body, support_count, status) VALUES($1,$2,2,$3,1,'kept')`, [hop1, W2.id, IDEA]);
ok(await statusOf() === 'Discussed in a bubble', 'carried and then kept: not shown as moved forward');
await q(`UPDATE cx_ideas SET status='forwarded' WHERE post_id=$1`, [hop1]);
ok(await statusOf() === 'Moved forward by a bubble', 'carried, then moved forward in the next bubble: the chain is followed');
ok((await page(cid)).text.includes('Moved forward by a bubble'), 'its own page shows the same status');
ok(!(await page()).text.includes('Being discussed') && !JSON.stringify(await list()).includes('Being discussed'), 'the old label is gone');
ok(Object.keys(await SH.shareStatuses(q, [])).length === 0 && (await SH.shareStatuses(q, [999999]))[999999] === undefined, 'no status for unknown ideas');
await q(`DELETE FROM cx_ideas WHERE post_id = ANY($1::int[])`, [[mine, hop1]]);
await q(`DELETE FROM cx_posts WHERE id=$1`, [hop1]);
// ---- moderation inspect shows how it will be shown ----
const ins = await M.inspectOne(q, cid);
ok(ins.share && ins.share.share_as === 'anonymous' && ins.share.shown_as === 'Anonymous', 'moderation inspect shows share_as and how it will be shown');
ok((await M.inspectOne(q, (await q(`INSERT INTO comments(kind, body, status, is_private) VALUES('open','x','pending',FALSE) RETURNING id`))[0].id)).share === undefined, 'inspect adds nothing for ideas not shared from a bubble');

// ---- withdraw ----
r = await unshare(other, { post_id: mine });
ok(r.status === 403 && r.json.error === SH.WITHDRAW_ONLY_MSG && t(SH.WITHDRAW_ONLY_MSG, 'fr') !== SH.WITHDRAW_ONLY_MSG, 'only the author can withdraw it (translated message)');
const hb0 = JSON.parse((await route(heldback, '/api/pub?r=heldback')).text).total;
r = await unshare(me, { post_id: mine });
ok(r.json.ok, 'the author withdraws it');
row = (await q(`SELECT status, withdrawn_at FROM comments WHERE id=$1`, [cid]))[0];
ok(row.status === 'withdrawn' && row.withdrawn_at, 'withdrawn with its time');
ok((await page(cid)).status === 404 && !(await list()).ideas.some(i => i.id === cid) && !(await page()).text.includes(IDEA), 'gone from the public page, its link and the JSON');
ok(!(await M.approve(q, { id: cid, actor: 'agent' })).ok && !(await M.releaseToPending(q, { id: cid, actor: 'agent' })).ok, 'moderation cannot bring a withdrawn idea back');
ok(JSON.parse((await route(heldback, '/api/pub?r=heldback')).text).total === hb0, 'a withdrawal is not counted as held back');
ok((await q(`SELECT op FROM moderation_events WHERE comment_id=$1 AND op='author_withdraw'`, [cid])).length === 1, 'the withdrawal is in the audit');
st = await room(me);
ok(!st.shares[mine], 'after withdrawing, the author can choose again later');

// ---- editing a shared idea withdraws its public copy; the share choice is offered again for the new words ----
const improve = (cookie, body) => call({ method: 'POST', path: 'api/improve', cookie, body });
r = await share(me, { post_id: mine, as: 'anonymous', consent: true }); const cidE = r.json.share.id;
await M.approve(q, { id: cidE, actor: 'agent' });
ok((await page(cidE)).status === 200, 'shared again and public');
r = await improve(me, { post_id: mine, body: IDEA });
ok(r.json.ok && r.json.edited === false && !r.json.shareWithdrawn && (await page(cidE)).status === 200, 'saving the same words changes nothing');
const IDEA2 = 'Every school serves a hot breakfast and lunch made with local food.';
r = await improve(me, { post_id: mine, body: IDEA2 });
ok(r.json.ok && r.json.edited === true && r.json.shareWithdrawn === true, 'editing the words reports that the public copy came off');
row = (await q(`SELECT status, withdrawn_at, body FROM comments WHERE id=$1`, [cidE]))[0];
ok(row.status === 'withdrawn' && row.withdrawn_at && row.body === IDEA, 'the old public copy is withdrawn with its time (old words never updated in place)');
ok((await q(`SELECT 1 FROM moderation_events WHERE comment_id=$1 AND op='author_edit_withdraw' AND actor='author'`, [cidE])).length === 1, 'the edit withdrawal is in the audit');
ok((await page(cidE)).status === 404 && !(await list()).ideas.some(i => i.id === cidE), 'gone from the public page and the JSON');
st = await room(me);
ok(!st.shares[mine], 'the share choice is offered again for the new words');
r = await improve(other, { post_id: theirs, body: 'Community kitchens in every neighbourhood, open on weekends.' });
ok(r.json.ok && !r.json.shareWithdrawn, 'editing an idea that was never shared withdraws nothing');
r = await share(me, { post_id: mine, as: 'anonymous', consent: true });
ok(r.json.ok && r.json.share.state === 'pending' && (await q(`SELECT body FROM comments WHERE id=$1`, [r.json.share.id]))[0].body === IDEA2, 'sharing again sends the new words, as a new pending idea for the usual check');
await unshare(me, { post_id: mine });
ok(roomJs0.includes("if(j.shareWithdrawn){shareMsg[id]='You edited this idea, so its public copy was withdrawn. You can share the new words.'") && t(SH.EDIT_WITHDRAWN_MSG, 'fr') !== SH.EDIT_WITHDRAWN_MSG, 'the room says so, in every language');

// ---- organisation from the invitation; works after the bubble fades ----
const inv = (await q(`INSERT INTO cx_invites(token_hash, name, org, status, person_id, claimed_at) VALUES('share-test-hash','Test person','Test University Food Society','claimed',$1,now()) RETURNING id`, [people[0]]))[0].id;
await q(`UPDATE cx_people SET invite_id=$2, invited_guest=TRUE WHERE id=$1`, [people[0], inv]);
await q(`UPDATE cx_circles SET status='faded', fades_at=now() - interval '1 hour' WHERE id=$1`, [W.id]);
st = await room(me);
ok(st.me.inviteOrg === 'Test University Food Society', 'the organisation on the author\u2019s own invitation is offered to them');
ok((await room(other)).me.inviteOrg === null, 'and never to anyone else');
r = await share(me, { post_id: mine, as: 'org', consent: true });
ok(r.json.ok, 'sharing works any time, also after the bubble has faded');
const cid2 = r.json.share.id;
ok(cid2 !== cid && (await q(`SELECT count(*)::int n FROM moderation_events WHERE comment_id=$1 AND op='author_share'`, [cid2]))[0].n === 1, 'a new share is a new consent, checked again');
await M.approve(q, { id: cid2, actor: 'agent' });
const it2 = (await list()).ideas.find(i => i.id === cid2);
ok(it2.name === null && it2.role === 'Test University Food Society' && !JSON.stringify(it2).includes('Test person'), 'shown under the organisation, never the invitation\u2019s personal name');
r = await call({ method: 'POST', path: 'api/post', cookie: me, body: { body: 'late' } });
ok(r.status === 409, 'the faded bubble still refuses new messages (only sharing is open)');

// ---- deleting your details removes what you shared ----
const tok = G.newToken();
await q(`UPDATE cx_people SET manage_hash=$2, status='active' WHERE id=$1`, [people[0], G.hashToken(tok)]);
await call({ method: 'POST', path: 'manage', body: { t: tok, op: 'delete' } });
ok((await q(`SELECT count(*)::int n FROM comments WHERE share_person_id=$1`, [people[0]]))[0].n === 0 && (await page(cid2)).status === 404, 'deleting your details removes your shared ideas too');

// ---- language strings ----
const SJ = JSON.parse(fs.readFileSync(new URL('../lib/circles/i18n-share.json', import.meta.url)));
const WJ = JSON.parse(fs.readFileSync(new URL('../lib/circles/i18n-weekly.json', import.meta.url))); // weekly confirmation and no self-vote (4 Dec 2026)
ok(/machine/i.test(SJ._note || ''), 'share strings carry the machine-written note');
const LANGS = ['fr', 'es', 'ar', 'zh', 'ru', 'pt', 'hi', 'id', 'ja', 'de', 'sw'];
const BAD = { en: /\bcircles?\b|guarantee|everyday person/i, fr: /cercle|garanti/i, es: /c[íi]rculo|garantiz/i, de: /Kreis|garantiert|Bubble/, pt: /c[íi]rculo|garantid/i,
  ru: /круг|гарант/i, id: /lingkaran/i, sw: /duara|bubble/i, ja: /輪|サークル/, zh: /圈|保证/, hi: /मंडल|गारंटी/, ar: /دائرة|مضمون/ };
const { BANNED } = await import('./banned_wording.mjs');
const keys = Object.keys(SJ).filter(k => k !== '_note');
const roomJs = fs.readFileSync(new URL('../public/circles-assets/room.js', import.meta.url), 'utf8');
const shareJs = fs.readFileSync(new URL('../lib/circles/share.js', import.meta.url), 'utf8');
const pagesJs = fs.readFileSync(new URL('../lib/circles/pages.js', import.meta.url), 'utf8');
const engineJs = fs.readFileSync(new URL('../lib/circles/engine.js', import.meta.url), 'utf8');
const RETIRED0 = JSON.parse(fs.readFileSync(new URL('../lib/circles/i18n-retired.json', import.meta.url)));
let strings = 0;
for (const k of keys) {
  ok(!BAD.en.test(k) && !BANNED.test(k), 'english wording rule: ' + k.slice(0, 40));
  ok(RETIRED0.includes(k) || roomJs.includes(k) || shareJs.includes(k) || pagesJs.includes(k) || engineJs.includes(k), 'string is used (or retired): ' + k.slice(0, 40));
  for (const l of LANGS) {
    const v = SJ[k][l];
    assert.ok(typeof v === 'string' && v.length > 0 && v !== k, `${l} present: ${k}`);
    assert.ok(!BAD[l].test(v), `${l} wording rule: ${v}`);
    const ph = s => (s.match(/\{[a-z]+\}/g) || []).sort().join();
    assert.equal(ph(v), ph(k), `${l} placeholders: ${k}`);
    assert.equal(t(k, l), v, `${l} wired into t(): ${k}`);
    if (!RETIRED0.includes(k)) assert.equal(phrases(l)[k], v, `${l} shipped to the room: ${k}`); // retired keys are not shipped
    strings++;
  }
}
ok(strings === keys.length * 11, `all ${keys.length} share strings in 11 languages (${strings} checks)`);
const used = [...roomJs.matchAll(/T\('([^']+)'/g)].map(m => m[1]).filter(k => /share|public|Withdraw|Show it as|organisation|Not now|Copy link|usual check|Link copied|Withdrawn/i.test(k));
ok(used.length >= 12 && used.every(k => SJ[k] || phrases('fr')[k] !== undefined), 'every share string the room shows has translations');
ok(roomJs.includes("shareMsg[id]='Withdrawn. It comes off the public page within a minute.'") && roomJs.includes('T(shareMsg[p.id])') && SJ['Withdrawn. It comes off the public page within a minute.'], 'the withdrawn and copied notices are shown through the translations');
for (const l of ['en', ...LANGS]) ok(P.privacyPage({ lang: l }).includes(P.esc(t('Your own idea stays in your bubble unless you choose to share it publicly. Then its words are shown, with whether it has moved forward, as Anonymous or under the organisation on your invitation, after the same check as every public idea. You can withdraw it at any time.', l))), 'privacy line on the privacy page: ' + l);
ok(!/checked|default|selected/.test(roomJs.match(/function shareBox[\s\S]*?\n  }\n/)[0].replace(/:checked/g, '')), 'nothing in the share choice is pre-ticked');
// ---- truth fix on the privacy page (Kevin's rule: public words must be true) ----
const OLD = 'What you write inside your bubble, and your bubble\u2019s reflection. These stay in the bubble. They are never shown on our public pages.';
const NEW = 'What you write inside your bubble, and your bubble\u2019s reflection. These stay in the bubble and are not shown on our public pages, unless you choose to share your own idea.';
for (const l of ['en', ...LANGS]) {
  const pg = P.privacyPage({ lang: l });
  ok(pg.includes(P.esc(t(NEW, l))) && !pg.includes(P.esc(t(OLD, l))), 'privacy page carries the true wording, not the old one: ' + l);
  ok(!(OLD in phrases(l)), 'old wording is not shipped to the browser: ' + l);
}
// ---- truth pass: once a shared idea shows whether it moved forward, every public line says so (12 languages) ----
const TRUTH = [
  ['privacy', 'The public never sees what a bubble discusses or supports. A public page may note that a bubble of five sat that week, and the countries it drew from, never names.', 'The public never sees what a bubble discusses or how it votes. An author may share their own idea, shown with whether it has moved forward. A public page may note that a bubble of five sat that week, and the countries it drew from, never names.'],
  ['privacy', 'To draw you into bubbles, send you your private link and a few reminders, and keep bubbles safe. What you discuss and support stays in the bubble. We rely on your consent, which you can withdraw at any time.', 'To draw you into bubbles, send you your private link and a few reminders, and keep bubbles safe. What you discuss and support stays in the bubble, unless you share your own idea. We rely on your consent, which you can withdraw at any time.'],
  ['privacy', 'Your own idea stays in your bubble unless you choose to share it publicly. Then only its words are shown, as Anonymous or under the organisation on your invitation, after the same check as every public idea. You can withdraw it at any time.', 'Your own idea stays in your bubble unless you choose to share it publicly. Then its words are shown, with whether it has moved forward, as Anonymous or under the organisation on your invitation, after the same check as every public idea. You can withdraw it at any time.'],
  ['reflections', 'Each week, bubbles sit with the question. Nothing a bubble discusses or votes is ever shown on our public pages.', 'Each week, bubbles sit with the question. How bubbles vote and what they discuss stays with the bubble. Authors may share their own ideas, shown with whether they moved forward.'],
  ['hopes', 'How bubbles vote and what they discuss stays with the bubble.', 'How bubbles vote and what they discuss stays with the bubble. Authors may share their own ideas, shown with whether they moved forward.'],
  ['reflections', 'Each week, bubbles sit with the question. How bubbles vote and what they discuss stays with the bubble. Authors may share their own ideas.', 'Each week, bubbles sit with the question. How bubbles vote and what they discuss stays with the bubble. Authors may share their own ideas, shown with whether they moved forward.'],
];
const PAGE = { privacy: l => P.privacyPage({ lang: l }), hopes: l => P.hopesPage({ lang: l }), reflections: l => P.reflectionsPage({ lang: l, weeks: [], week: null, themes: [], items: [] }) };
const RET = JSON.parse(fs.readFileSync(new URL('../lib/circles/i18n-retired.json', import.meta.url)));
for (const [pg, OLDK, NEWK] of TRUTH) {
  // The short hopes sentence stays live: it is still true and now opens the longer line.
  ok((pg === 'hopes' ? !RET.includes(OLDK) && NEWK.startsWith(OLDK) : RET.includes(OLDK)) && SJ[NEWK], `old wording retired, new wording in the share strings: ${pg} ${NEWK.slice(0, 30)}`);
  for (const l of ['en', ...LANGS]) {
    const h = PAGE[pg](l);
    ok(h.includes(P.esc(t(NEWK, l))) && t(NEWK, l) !== (l === 'en' ? null : NEWK) && !h.includes('>' + P.esc(t(OLDK, l)) + '<') && (OLDK.length > 70 ? !h.includes(P.esc(t(OLDK, l))) : true), `${pg} page carries the true wording (${l}): ${NEWK.slice(0, 30)}`);
    if (pg !== 'hopes') ok(!(OLDK in phrases(l)), `old wording not shipped to the browser (${l}): ${OLDK.slice(0, 30)}`);
  }
}
const OLD_PROMPT = 'Only you can choose this. Its words go on our public ideas page after our usual check. Votes, names and the conversation stay private. You can withdraw it at any time.';
const NEW_PROMPT = 'Only you can choose this. Its words go on our public ideas page, with whether it has moved forward, after our usual check. Votes, people\u2019s names and the conversation stay private. You can withdraw it at any time.';
ok(roomJs.includes(NEW_PROMPT) && !roomJs.includes(OLD_PROMPT) && RET.includes(OLD_PROMPT), 'the share prompt says the status is shown too');
for (const l of LANGS) ok(phrases(l)[NEW_PROMPT] && phrases(l)[NEW_PROMPT] !== NEW_PROMPT && !(OLD_PROMPT in phrases(l)), 'share prompt translated: ' + l);
// ---- truth pass 2: the room line and the bubble emails (12 languages) ----
const TRUTH2 = [
  ['room', 'This page is yours to use, and so is any other way of talking. If your bubble would rather meet on Zoom, WhatsApp, email or anything else, go ahead. Nothing you discuss or support is shown on our public pages.', 'This page is yours to use, and so is any other way of talking. If your bubble would rather meet on Zoom, WhatsApp, email or anything else, go ahead. Nothing you discuss or support is shown on our public pages, unless an author shares their own idea.'],
  ['engine', 'Write in your own language, in your own time. Your bubble is open until the end of {date}. Nothing you discuss or support is shown on our public pages.', 'Write in your own language, in your own time. Your bubble is open until the end of {date}. Nothing you discuss or support is shown on our public pages, unless an author shares their own idea.'],
  ['engine', 'Your bubble has a private page, and you are free to talk however suits you. It fades at the end of {date}. Nothing you discuss or support is shown on our public pages.', 'Your bubble has a private page, and you are free to talk however suits you. It fades at the end of {date}. Nothing you discuss or support is shown on our public pages, unless an author shares their own idea.'],
  ['engine', 'An idea that a majority of you support moves forward. Everything else is kept in your reflection. Nothing you discuss is shown on our public pages.', 'Nobody votes on their own idea. An idea moves forward when most of the others who vote say Yes, and at least three of them vote. Everything else is kept in your reflection. Nothing you discuss is shown on our public pages, unless an author shares their own idea.'], // superseded by no self-vote, 4 Dec 2026
  ['engine', 'Thank you for the week. What your bubble wrote is kept privately, and any idea that a majority of you supported moves forward.', 'Thank you for the week. What your bubble wrote is kept privately, except any idea its author chooses to share, and any idea that most of the others who voted supported moves forward.'], // superseded by no self-vote, 4 Dec 2026
];
for (const [src, OLDK, NEWK] of TRUTH2) {
  const code = src === 'room' ? roomJs : engineJs;
  ok(code.includes(NEWK) && !code.includes(OLDK) && RET.includes(OLDK) && (SJ[NEWK] || WJ[NEWK]), `${src}: true wording in use, old retired: ${NEWK.slice(-60)}`);
  for (const l of LANGS) {
    const v = t(NEWK, l), o = t(OLDK, l);
    ok(v !== NEWK && v !== o && !v.includes(o) && !(OLDK in phrases(l)), `${src} (${l}) translated, old line gone: ${v.slice(-50)}`);
    if (src === 'room') ok(phrases(l)[NEWK] === v, `room line shipped to the browser (${l})`);
  }
}
const I0 = await import('../lib/ideas.js');
ok(I0.BUBBLE_STATUS.forwarded === 'Moved forward by a bubble' && !/its bubble/.test(fs.readFileSync(new URL('../lib/ideas.js', import.meta.url), 'utf8')), 'the status says moved forward by a bubble (true along the carry chain)');
const adminJs = fs.readFileSync(new URL('../public/circles-assets/admin.js', import.meta.url), 'utf8');
ok(adminJs.includes('shown on public pages, unless an author shares their own idea.'), 'the admin note is true too');
const llms = fs.readFileSync(new URL('../public/llms.txt', import.meta.url), 'utf8');
ok(llms.includes('How bubbles vote and what they discuss stays with the bubble. Authors may share their own ideas, shown with whether they moved forward.'), 'llms.txt says authors may share their own ideas');
const late0 = (await q(`INSERT INTO comments(kind, body, status, is_private, share_as, share_post_id) VALUES('bubble','A shared bubble idea for the page check.','approved',FALSE,'anonymous',NULL) RETURNING id`))[0].id;
const listPage = (await page()).text, onePage = (await page(late0)).text;
ok(listPage.includes('Every approved idea from the Circle and shared from bubbles, oldest first'), 'the ideas page intro names shared bubble ideas');
ok(listPage.includes('ideas their authors shared from bubbles') && onePage.split('<article')[1].indexOf('From a bubble') === -1 && onePage.includes('An idea from a bubble') && listPage.includes('From a bubble'), 'meta names bubbles; the single page says "from a bubble" once (list keeps its label)');
ok(onePage.includes('Votes, people\u2019s names and the conversation stay in the bubble.') && !onePage.includes('Votes, names and'), 'the public idea page says people\u2019s names');
// ---- Perth dates: an idea shared at 4 am Perth time on 23 Nov is dated 23 Nov, never a day early ----
const I = await import('../lib/ideas.js');
ok(I.perthDate('2026-11-22T20:00:00Z') === '2026-11-23' && I.perthLabel('2026-11-22T20:00:00Z') === '23 November 2026', 'Perth date and plain label');
ok(I.perthDate('2026-11-23T15:59:00Z') === '2026-11-23' && I.perthDate('2026-11-23T16:00:00Z') === '2026-11-24', 'Perth midnight boundary');
const late = (await q(`INSERT INTO comments(kind, body, status, is_private, created_at) VALUES('open','A Perth-morning idea.','approved',FALSE,'2026-11-22T20:00:00Z') RETURNING id`))[0].id;
ok((await list()).ideas.find(i => i.id === late).date === '2026-11-23', 'public JSON date is the Perth date');
const lp = await page(late);
ok(lp.text.includes('<time datetime="2026-11-23">23 November 2026</time>') && !lp.text.includes('2026-11-22'), 'public page shows the plain Perth date');
console.log(`ALL ${pass} SHARE-IDEA CHECKS PASSED`);
process.exit(0);
