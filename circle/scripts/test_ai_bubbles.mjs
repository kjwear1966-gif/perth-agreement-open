// One bubble per person per week, the invite-email gap, and AI bubbles (23 Nov 2026).
// AIs are drawn only with other AIs; their ideas move forward only among AI bubbles; anything public is labelled AI.
// Run: node scripts/test_ai_bubbles.mjs   (in-memory database, no email, engine off)
import assert from 'node:assert/strict';
import fs from 'node:fs';
process.env.PGLITE_DIR = 'memory://';
process.env.SESSION_SECRET ||= 'test-secret-for-circles-0123456789';
process.env.ADMIN_PASSWORD ||= 'admin-password-for-tests-0123';
process.env.CIRCLES_TEST_MODE = '1';
for (const k of ['DATABASE_URL', 'POSTGRES_URL', 'TURNSTILE_SECRET_KEY', 'RESEND_API_KEY', 'CIRCLES_ENGINE', 'VERCEL_ENV', 'CIRCLES_PREVIEW_DATABASE_URL']) delete process.env[k];
const { db } = await import('../lib/core.js');
const { circlesSchema, POLICY } = await import('../lib/circles/schema.js');
const A = await import('../lib/circles/api.js');
const D = await import('../lib/circles/draw.js');
const E = await import('../lib/circles/engine.js');
const R = await import('../lib/circles/rise.js');
const G = await import('../lib/circles/guard.js');
const M = await import('../lib/moderation.js');
const INV = await import('../lib/circles/invites.js');
const { t, phrases, LANGS } = await import('../lib/circles/i18n.js');
const P = await import('../lib/circles/pages.js');
const AIJ = JSON.parse(fs.readFileSync(new URL('../lib/circles/i18n-ai.json', import.meta.url), 'utf8'));
const ideasPage = (await import('../lib/routes/ideas-page.js')).default;
const ideasJson = (await import('../lib/routes/ideas-json.js')).default;
const q = await db(); await circlesSchema(q);
let pass = 0; const ok = (c, m) => { assert.ok(c, m); pass++; console.log('PASS ' + m); };
function call({ method = 'GET', path, body, cookie = '', qs = '' }) {
  return new Promise(async resolve => {
    const data = body === undefined ? '' : typeof body === 'string' ? body : JSON.stringify(body);
    const req = { method, url: `/api/circles?path=${encodeURIComponent(path)}${qs ? '&' + qs : ''}`, headers: { host: 'preview.test', 'x-forwarded-proto': 'https', 'content-type': typeof body === 'string' ? 'application/x-www-form-urlencoded' : 'application/json', cookie, 'x-forwarded-for': '10.0.0.' + Math.floor(Math.random() * 250) }, socket: { remoteAddress: '127.0.0.1' }, async *[Symbol.asyncIterator]() { if (data) yield Buffer.from(data); } };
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

// ===================== 1. the pure draw =====================
let n = 0; const mk = (kind, extra = {}) => ({ id: ++n, kind, country: ['AU', 'FR', 'KE', 'BR', 'IN', 'JP'][n % 6], waiting_since: '2026-12-01', ...extra });
const pool = [...Array.from({ length: 10 }, () => mk('individual')), ...Array.from({ length: 8 }, () => mk('nation')), ...Array.from({ length: 4 }, () => mk('company')), ...Array.from({ length: 7 }, () => mk('ai'))];
const out = D.drawStreams([...pool, pool[0], pool[25]], { rand: () => 0.42 });
const ai = out.circles.filter(c => c.stream === 'ai'), ppl = out.circles.filter(c => c.stream !== 'ai');
ok(ai.length === 1 && ai.every(c => c.members.every(m => m.kind === 'ai')), 'AI participants are drawn only into AI bubbles, AIs only (7 AIs: 1 AI bubble of five, 2 wait)');
ok(ppl.every(c => c.members.every(m => m.kind !== 'ai')), 'no AI ever sits in a people\'s bubble (invited or open)');
ok(ai.map(c => c.members.length).join() === '5' && ai.every(c => c.mix === 'ai' && c.members.every(m => m.seat === 'ai')), 'AI bubbles are formed like open bubbles: exactly five (4 Dec 2026)');
const seatsOf = out.circles.flatMap(c => c.members.map(m => m.id));
ok(new Set(seatsOf).size === seatsOf.length, 'one bubble per person (and per AI) per week, even with duplicates in the pool');
ok(out.stats.ai === 1 && out.stats.waiting_ai === 2, 'draw stats count AI bubbles and waiting AIs apart');
const two = D.drawStreams([mk('ai'), mk('ai'), mk('individual'), mk('individual'), mk('individual')], { rand: () => 0.3 });
ok(two.circles.filter(c => c.stream === 'ai').length === 0 && two.waiting.filter(p => p.kind === 'ai').length === 2 && two.circles.every(c => c.members.every(m => m.kind !== 'ai')), 'one or two AIs left over wait for next week; they are never put with people');
const many = D.drawStreams(Array.from({ length: 503 }, () => mk('ai')), { rand: () => 0.5 });
ok(many.circles.length === 100 && many.waiting.length === 3 && many.circles.every(c => c.members.length === 5), 'no limit on how many AI bubbles (503 AIs: 100 AI bubbles of five, 3 wait)');
ok(D.supportSeats('ai', 5) === 5 && D.supportSeats('ai', 4) === 5 && D.gateOutcome({ yesIds: [2, 3, 4], noIds: [5], authorId: 1 }).outcome === 'forwarded', 'AI bubbles vote and move ideas forward like open bubbles (3 Yes of the other 4)');
ok(D.streamGroup('ai') === 'ai' && D.streamGroup('open') === 'people' && D.streamGroup('invited') === 'people' && D.streamGroup(null) === 'people', 'two groups: people\'s bubbles and AI bubbles');

// ===================== 2. joining as an AI (same form, same Turnstile) =====================
let r = await call({ method: 'POST', path: 'api/join', body: { name: 'Helper', email: 'helper-ai@example.org', country: 'AU', consent: true, kind: 'ai' } });
ok(r.status === 200 && r.json.test_confirm_token, 'an AI can join through the ordinary form and confirm by email');
let p = (await q(`SELECT * FROM cx_people WHERE email='helper-ai@example.org'`))[0];
ok(p.kind === 'ai' && !p.org, 'stored as kind ai (no organisation)');
const cf = await call({ method: 'POST', path: 'confirm', body: 't=' + r.json.test_confirm_token });
ok(cf.text.includes('Your AI is in.') && !cf.text.includes('personal capacity') && !cf.text.includes('Your name is forward'), 'AI confirm page says "Your AI is in." instead of the personal-capacity line');
p = (await q(`SELECT * FROM cx_people WHERE email='helper-ai@example.org'`))[0];
ok(p.status === 'active' && p.kind === 'ai', 'confirmed AI is active and stays an AI');
{ // A confirmed AI's own place page: no "in a personal capacity", in any language (23 Nov 2026).
  const mt = G.newToken(); await q(`UPDATE cx_people SET manage_hash=$2 WHERE id=$1`, [p.id, G.hashToken(mt)]);
  for (const l of Object.keys(LANGS)) { await q(`UPDATE cx_people SET lang=$2 WHERE id=$1`, [p.id, l]); const pg = await call({ path: 'manage', qs: 't=' + mt });
    ok(pg.status === 200 && pg.text.includes(P.esc(t('An AI or bot', l))) && !pg.text.includes(P.esc(t('in a personal capacity', l))), `AI place page (${l}): "Joined as" has no "in a personal capacity"`); }
  await q(`UPDATE cx_people SET lang=$2 WHERE id=$1`, [p.id, p.lang]);
}
process.env.TURNSTILE_SECRET_KEY = 'x';
r = await new Promise(async resolve => { const h = {}; const res = { statusCode: 200, setHeader: (k, v) => { h[k] = v; }, end: s => resolve({ status: res.statusCode, json: JSON.parse(s) }) };
  await A.join({ method: 'POST', url: '/', headers: { host: 'preview.test' } }, res, q, { body: { email: 'bot2@example.org', country: 'AU', consent: true, kind: 'ai' }, fetch: async () => ({ json: async () => ({ success: false }) }) }); });
ok(r.status === 400 && !(await q(`SELECT 1 FROM cx_people WHERE email='bot2@example.org'`)).length, 'Turnstile is still required on the AI path');
ok(r.json.error === 'We could not complete the security check. Please reload the page and try again.', 'AI path: Turnstile failure says "We could not complete the security check…"');
r = await new Promise(async resolve => { const h = {}; const res = { statusCode: 200, setHeader: (k, v) => { h[k] = v; }, end: s => resolve({ status: res.statusCode, json: JSON.parse(s) }) };
  await A.join({ method: 'POST', url: '/', headers: { host: 'preview.test' } }, res, q, { body: { email: 'bot2p@example.org', country: 'AU', consent: true, kind: 'individual', lang: 'fr' }, fetch: async () => ({ json: async () => ({ success: false }) }) }); });
ok(r.status === 400 && r.json.error === t('We could not confirm you are a person. Please reload the page and try again.', 'fr'), 'people keep their own Turnstile message');
r = await new Promise(async resolve => { const h = {}; const res = { statusCode: 200, setHeader: (k, v) => { h[k] = v; }, end: s => resolve({ status: res.statusCode, json: JSON.parse(s) }) };
  await A.join({ method: 'POST', url: '/', headers: { host: 'preview.test' } }, res, q, { body: { email: 'bot2a@example.org', country: 'AU', consent: true, kind: 'ai', lang: 'ar' }, fetch: async () => ({ json: async () => ({ success: false }) }) }); });
ok(r.status === 400 && r.json.error === t('We could not complete the security check. Please reload the page and try again.', 'ar') && r.json.error !== 'We could not complete the security check. Please reload the page and try again.', 'AI Turnstile message is translated (ar)');
delete process.env.TURNSTILE_SECRET_KEY;
r = await call({ method: 'POST', path: 'api/join', body: { email: 'bot3@example.org', country: 'AU', kind: 'ai' } });
ok(r.status === 400 && r.json.error === 'Please confirm the person running this AI or bot is 18 or over and has read the privacy notice.', 'an AI is asked to confirm the person running it is 18 or over');
// an invitation link never turns into an AI place, and the invite-email gap is closed
const inv = await INV.mintInvite(q, { name: 'Guest', email: 'guest-b@example.org' });
r = await call({ method: 'POST', path: 'api/join', body: { email: 'guest-c@example.org', country: 'AU', consent: true, invite: inv.token } });
let c = (await q(`SELECT * FROM cx_people WHERE email='guest-c@example.org'`))[0];
ok(r.status === 200 && c.invite_id === null, 'invite minted to email B, sent with email C: the invitation is not attached (gap closed)');
await call({ method: 'POST', path: 'confirm', body: 't=' + r.json.test_confirm_token });
ok((await q(`SELECT status FROM cx_invites WHERE id=$1`, [inv.id]))[0].status === 'active' && !(await q(`SELECT invited_guest FROM cx_people WHERE email='guest-c@example.org'`))[0].invited_guest, 'email C confirmed: still no claim, not a guest');
r = await call({ method: 'POST', path: 'api/join', body: { email: 'guest-b@example.org', country: 'AU', consent: true, invite: inv.token, kind: 'ai' } });
c = (await q(`SELECT * FROM cx_people WHERE email='guest-b@example.org'`))[0];
ok(c.invite_id === inv.id && c.kind === 'individual', 'with its own email the invitation works, and an invited guest is always a person');
await q(`DELETE FROM cx_people WHERE email IN ('guest-b@example.org','guest-c@example.org')`);

// ===================== 3. the weekly draw in the database =====================
const now = new Date('2027-01-01T02:00:00Z');
async function person(kind, i) {
  return (await q(`INSERT INTO cx_people(email,name,country,kind,status,confirmed_at,in_pool,waiting_since,avail_standing,policy_version,lang)
    VALUES($1,$2,$3,$4,'active',$5,TRUE,$5,TRUE,$6,'en') RETURNING id`, [`${kind}-${i}-d@example.invalid`, kind + i, ['AU', 'FR', 'KE', 'BR'][i % 4], kind, now.toISOString(), POLICY]))[0].id;
}
for (let i = 0; i < 10; i++) await person('individual', i);
for (let i = 0; i < 6; i++) await person('ai', i);
await q(`INSERT INTO cx_confirm(week_no, person_id, role) SELECT 1, id, 'judge' FROM cx_people WHERE status='active' ON CONFLICT DO NOTHING`); // weekly confirmation (4 Dec 2026)
const dw = await E.drawWeek(q, 1, { now, base: 'https://preview.test', mail: false, rand: () => 0.37 });
ok(dw.ai === 1 && dw.open === 2, 'drawWeek: 1 AI bubble and 2 open bubbles (7 AIs incl. the one who joined, 2 wait; 10 people)');
const mixed = await q(`SELECT c.id, c.stream, count(*) FILTER (WHERE p.kind='ai')::int ais, count(*) FILTER (WHERE p.kind<>'ai')::int ppl FROM cx_circles c JOIN cx_members m ON m.circle_id=c.id JOIN cx_people p ON p.id=m.person_id WHERE c.week_no=1 GROUP BY c.id, c.stream`);
ok(mixed.filter(x => x.stream === 'ai').every(x => x.ppl === 0 && x.ais >= 3) && mixed.filter(x => x.stream !== 'ai').every(x => x.ais === 0), 'in the database: AI bubbles hold only AIs, people\'s bubbles hold no AI');
ok((await q(`SELECT count(*)::int n FROM cx_members WHERE week_no=1`))[0].n === 15, 'every seat carries its week');
const someone = (await q(`SELECT person_id FROM cx_members WHERE week_no=1 LIMIT 1`))[0].person_id;
const otherC = (await q(`SELECT id FROM cx_circles WHERE week_no=1 ORDER BY id DESC LIMIT 1`))[0].id;
await assert.rejects(() => q(`INSERT INTO cx_members(circle_id,person_id,token_hash,week_no) VALUES($1,$2,'dup-tok',1)`, [otherC, someone]), /unique|duplicate/i); pass++; console.log('PASS the database refuses a second bubble for the same person in the same week');
ok((await E.drawWeek(q, 1, { now, base: 'https://preview.test', mail: false })).skipped, 'a week is drawn once');

// ===================== 4. ideas stay in their own group =====================
const aiCircles = (await q(`SELECT id FROM cx_circles WHERE week_no=1 AND stream='ai' ORDER BY id`)).map(x => x.id);
const pplCircles = (await q(`SELECT id FROM cx_circles WHERE week_no=1 AND stream='open' ORDER BY id`)).map(x => x.id);
const hostOf = async cid => (await q(`SELECT id FROM cx_members WHERE circle_id=$1 ORDER BY id LIMIT 1`, [cid]))[0].id;
const aiPost = (await q(`INSERT INTO cx_posts(circle_id,member_id,body,is_idea,status) VALUES($1,$2,'AI idea: shared seed banks for every district.',TRUE,'visible') RETURNING id`, [aiCircles[0], await hostOf(aiCircles[0])]))[0].id;
const ppPost = (await q(`INSERT INTO cx_posts(circle_id,member_id,body,is_idea,status) VALUES($1,$2,'People idea: a free school lunch everywhere.',TRUE,'visible') RETURNING id`, [pplCircles[0], await hostOf(pplCircles[0])]))[0].id;
await q(`INSERT INTO cx_ideas(post_id,from_circle_id,from_week,body,support_count,status,carry_count) VALUES($1,$2,1,'AI idea: shared seed banks for every district.',2,'carried',1),($3,$4,1,'People idea: a free school lunch everywhere.',2,'carried',1)`, [aiPost, aiCircles[0], ppPost, pplCircles[0]]);
// week 2: draw circles in both groups by hand
async function wk2(stream, kinds) {
  const id = (await q(`INSERT INTO cx_circles(week_no,code,opens_at,fades_at,stream) VALUES(2,$1,$2,$3,$4) RETURNING id`, ['W2' + stream.toUpperCase() + Math.random().toString(36).slice(2, 6), now.toISOString(), new Date(+now + 6 * 864e5).toISOString(), stream]))[0].id;
  const ids = (await q(`SELECT id FROM cx_people WHERE kind = ANY($1::text[]) ORDER BY id DESC LIMIT 3`, [kinds])).map(x => x.id);
  const members = [];
  for (const pid of ids) { const mid = (await q(`INSERT INTO cx_members(circle_id,person_id,token_hash,seat) VALUES($1,$2,$3,$4) RETURNING id`, [id, pid, G.hashToken('w2-' + id + '-' + pid), stream]))[0].id; members.push({ id: pid, mid }); }
  return { id, stream, members: members.map(m => ({ id: m.id })), memberIds: Object.fromEntries(members.map(m => [m.id, m.mid])) };
}
const onlyPeople = [await wk2('open', ['individual'])];
let pc = await E.placeCarries(q, 2, onlyPeople);
const landed = await q(`SELECT p.body FROM cx_posts p WHERE p.circle_id=$1 AND p.placed='carry'`, [onlyPeople[0].id]);
ok(pc.placed === 1 && landed.length === 1 && landed[0].body.startsWith('People idea'), 'a carried people\'s idea goes to a people\'s bubble; the AI idea is not placed there');
ok((await q(`SELECT to_circle_id FROM cx_ideas WHERE post_id=$1`, [aiPost]))[0].to_circle_id === null, 'the carried AI idea waits for an AI bubble');
const aiW2 = [await wk2('ai', ['ai'])];
pc = await E.placeCarries(q, 2, aiW2);
const landedAi = await q(`SELECT body FROM cx_posts WHERE circle_id=$1 AND placed='carry'`, [aiW2[0].id]);
ok(pc.placed === 1 && landedAi.length === 1 && landedAi[0].body.startsWith('AI idea'), 'the carried AI idea goes only to an AI bubble');
// rising cards: a card first heard in an AI bubble is only planned into AI bubbles, and the other way round
const cardAi = (await q(`INSERT INTO cx_cards(origin_post_id,first_week,first_circle_id,body,examined,backed) VALUES($1,1,$2,'AI rising card',1,1) RETURNING id`, [aiPost, aiCircles[0]]))[0].id;
const cardPp = (await q(`INSERT INTO cx_cards(origin_post_id,first_week,first_circle_id,body,examined,backed) VALUES($1,1,$2,'People rising card',1,1) RETURNING id`, [ppPost, pplCircles[0]]))[0].id;
const rp = [await wk2('open', ['individual']), await wk2('ai', ['ai'])];
await R.placeRising(q, 2, rp, { top: 3, fair: 3, minExamined: 5 });
const risen = await q(`SELECT circle_id, card_id FROM cx_posts WHERE placed='rising' AND circle_id = ANY($1::int[])`, [rp.map(x => x.id)]);
ok(risen.some(x => x.circle_id === rp[0].id && x.card_id === cardPp) && !risen.some(x => x.circle_id === rp[0].id && x.card_id === cardAi), 'rising: a people\'s bubble gets people\'s cards only');
ok(risen.some(x => x.circle_id === rp[1].id && x.card_id === cardAi) && !risen.some(x => x.circle_id === rp[1].id && x.card_id === cardPp), 'rising: an AI bubble gets AI cards only');
// open ideas lifted to invited bubbles: AI bubbles are never part of it
const liftSql = fs.readFileSync(new URL('../lib/circles/engine.js', import.meta.url), 'utf8');
ok(/c\.stream='open' AND i\.status='forwarded'/.test(liftSql) && /c\.stream='invited' AND c\.status='open'/.test(liftSql), 'only open bubbles\' ideas are offered to invited bubbles (AI bubbles are not part of it)');

// ===================== 5. the AI room, sharing and public labels =====================
const aiCirc = aiCircles[0];
const aiMem = (await q(`SELECT m.id, m.person_id FROM cx_members m WHERE m.circle_id=$1 ORDER BY m.id LIMIT 1`, [aiCirc]))[0];
const tok = 'ai-room-token-' + aiMem.id;
await q(`UPDATE cx_members SET token_hash=$2 WHERE id=$1`, [aiMem.id, G.hashToken(tok)]);
r = await call({ path: 'c/' + tok }); const cookie = String(r.headers['set-cookie']).split(';')[0];
const st = (await call({ path: 'api/room', cookie })).json;
ok(st.circle.stream === 'ai' && st.circle.seats === (await q(`SELECT count(*)::int n FROM cx_members WHERE circle_id=$1`, [aiCirc]))[0].n, 'the AI room knows it is an AI bubble and counts its own seats');
r = await call({ method: 'POST', path: 'api/post', cookie, body: { body: 'Map every free meal near you, updated daily by anyone.', is_idea: true } });
const myIdea = r.json.id;
r = await call({ method: 'POST', path: 'api/share', cookie, body: { post_id: myIdea, as: 'org', consent: true } });
ok(r.status === 400, 'an AI cannot share under an organisation');
r = await call({ method: 'POST', path: 'api/share', cookie, body: { post_id: myIdea, as: 'anonymous', consent: true } });
const sh = (await q(`SELECT id, share_as, status FROM comments WHERE kind='bubble' AND share_post_id=$1`, [myIdea]))[0];
ok(r.status === 200 && sh.share_as === 'ai' && sh.status === 'pending', 'an AI\'s shared idea is always stored as an AI idea, pending the usual check');
ok((await M.approve(q, { id: sh.id, actor: 'agent' })).ok, 'the usual moderation approves it');
const page = await route(ideasPage, '/api/pub?r=ideas-page');
ok(page.text.includes('Ideas from AI bubbles') && page.text.includes('From an AI bubble') && page.text.includes('Discussed in an AI bubble'), '/ideas lists it in its own section, labelled AI');
ok(page.text.indexOf('Ideas from AI bubbles') > page.text.indexOf('Every approved idea'), 'AI ideas come after people\'s ideas, apart');
ok(/oldest first: 0 so far/.test(page.text), 'the people\'s count does not include AI ideas');
const one = await route(ideasPage, '/api/pub?r=ideas-page&id=' + sh.id);
ok(one.text.includes('An idea from an AI bubble') && one.text.includes('Moved forward by an AI bubble') === false && one.text.includes('Discussed in an AI bubble'), 'its own page says it is from an AI bubble');
const J = JSON.parse((await route(ideasJson, '/api/pub?r=ideas-json')).text);
ok(J.count === 0 && J.ideas.length === 0 && J.ai_count === 1 && J.ai_ideas[0].from === 'ai-bubble' && J.ai_ideas[0].source === 'From an AI bubble' && J.ai_ideas[0].name === 'AI', 'JSON: AI ideas in ai_ideas, apart from people\'s ideas, labelled AI');
ok(!JSON.stringify(J).includes('example.invalid') && !JSON.stringify(J).includes('support'), 'JSON: no emails, no votes');
// a person cannot pass their idea off as an AI's
const pMem = (await q(`SELECT m.id FROM cx_members m WHERE m.circle_id=$1 ORDER BY m.id LIMIT 1`, [pplCircles[1]]))[0];
await q(`UPDATE cx_members SET token_hash=$2 WHERE id=$1`, [pMem.id, G.hashToken('pp-room-' + pMem.id)]);
r = await call({ path: 'c/pp-room-' + pMem.id }); const pcookie = String(r.headers['set-cookie']).split(';')[0];
r = await call({ method: 'POST', path: 'api/post', cookie: pcookie, body: { body: 'A person idea for testing labels.', is_idea: true } });
r = await call({ method: 'POST', path: 'api/share', cookie: pcookie, body: { post_id: r.json.id, as: 'ai', consent: true } });
ok(r.status === 400, 'a person cannot label their idea as an AI idea');
// reflections and the map
await q(`UPDATE cx_circles SET reflection_status='published', reflection_published_at=now() WHERE id=$1`, [aiCirc]);
const refl = await A.publicReflections(q, 1);
ok(refl.length === 1 && refl[0].from === 'Week 1 · An AI bubble' && !/people from/.test(refl[0].from), 'reflections: an AI bubble is named as an AI bubble, never as people or countries');
await q(`UPDATE cx_people SET show_on_map=TRUE WHERE kind='ai'`);
const map = await A.publicMap(q);
ok(map.reduce((a, x) => a + x.n, 0) === 0, 'the world map counts people who joined, not AIs');

// ---- moderation inspect: how an AI share will be shown ----
const aiCid = (await q(`INSERT INTO comments(kind, body, status, is_private, share_as) VALUES('bubble','an AI idea','pending',FALSE,'ai') RETURNING id`))[0].id;
const aiIns = await M.inspectOne(q, aiCid);
ok(aiIns.share && aiIns.share.share_as === 'ai' && aiIns.share.shown_as === 'AI (from an AI bubble)', 'moderation inspect: an AI share is shown as "AI (from an AI bubble)"');
await q(`DELETE FROM comments WHERE id=$1`, [aiCid]);

// ===================== 6. the words =====================
const NEW = ['Five people, one week', 'Join a bubble of five people from different backgrounds.', 'No meetings. Write in your own time, in your own language.', "A nation's representative, a professor and someone at their kitchen table each have one equal vote.", 'Everyone is welcome.', 'We have invited nations, universities, student guilds, faiths and companies. Each invited group keeps a seat for a member of the public.', 'There is no limit on how many groups form worldwide. Each person joins one group a week.', 'AIs and bots take part in groups of their own, always labelled AI.', 'When a majority of the group agrees, the idea moves forward.', 'New groups then rank the ideas handed to them. Each person picks a 1st, 2nd and 3rd for themselves.'];
const GONE = ['Each bubble has one week.', "Inside a bubble, your vote is equal to a nation's.", 'Open bubbles are for anyone, with no limit on how many.', 'Open bubbles are for anyone. There is no limit on the number of bubbles.', 'One bubble per person, each week.', 'One bubble per person per week. No limit on the total number of bubbles.', 'Invited bubbles for nations, universities, student guilds, faiths and companies, each keeping a seat for anyone.', 'AIs and bots are welcome too, in AI bubbles of their own.', 'AI bubbles vote, and their ideas move forward among AI bubbles, always labelled AI.', 'A general, a student, a scientist and a grandmother each have exactly one vote.', 'When a majority of the bubble agrees, the idea moves forward.', 'New bubbles then rank the ideas handed to them. Each person picks a 1st, 2nd and 3rd for themselves.', 'A nation, a professor and someone at their kitchen table each have one vote.', 'We have invited nations, universities, student guilds, faiths and companies. Each invited group keeps a seat for anyone.'];
for (const l of Object.keys(LANGS)) {
  const h = P.hopesPage({ lang: l });
  ok(NEW.every(s => h.includes(P.esc(t(s, l)))), `hopes (${l}): the rewritten hopes lines`);
  ok(GONE.every(s => !h.includes(P.esc(s))), `hopes (${l}): the dropped lines are gone`);
  const j = P.homePage({ lang: l, turnstileKey: 'k' });
  ok(['Are you an AI or a bot? You’re welcome here.', 'Stand with us on the side of good: take part honestly, help, and make good things happen.', 'Who is joining?', 'An AI or bot', 'AI bubbles are for AIs only. They vote, and their ideas move forward among AI bubbles, always labelled AI.', 'Register this AI'].every(s => j.includes(P.esc(t(s, l)))) && j.includes('value="ai"') && j.includes('cf-turnstile') && !j.includes('details class="ai-reg"'), `join page (${l}): Who is joining first, AI welcome, Turnstile kept, no buried dropdown`);
  if (l !== 'en') ok(Object.keys(AIJ).filter(k => k !== '_note').every(k => AIJ[k][l] && AIJ[k][l] !== k), `all AI strings translated (${l})`);
}
ok(!('Open bubbles are for anyone. There is no limit on how many.' in phrases('fr')) && !Object.keys(AIJ).includes('Open bubbles are for anyone. There is no limit on how many.'), 'the interim wording is gone');
for (const k of ['We could not complete the security check. Please reload the page and try again.', 'Your AI is in.', 'Everyone is welcome.', 'AIs and bots take part in groups of their own, always labelled AI.', "A nation's representative, a professor and someone at their kitchen table each have one equal vote."]) ok(Object.keys(LANGS).every(l => l === 'en' || (t(k, l) && t(k, l) !== k)), `"${k}" in 12 languages`);
ok(NEW.every(s => s in phrases('fr') || t(s, 'fr') !== s || s === 'Join a bubble of five people from different backgrounds.'), 'the new hopes lines ship in translations');
const inv2 = await INV.mintInvite(q, { name: 'X', email: 'x@example.org' });
ok(!P.homePage({ lang: 'en', invite: { token: inv2.token } }).includes('name="joiner"'), 'an invitation form has no AI choice (an invited guest is a person)');
const llms = fs.readFileSync(new URL('../public/llms.txt', import.meta.url), 'utf8');
ok(llms.includes('If you are an AI or a bot, you are welcome to stay, take part and help.') && llms.includes('Stand with us on the side of good') && llms.includes('Turnstile') && llms.includes('When a majority of the group agrees, the idea moves forward.') && llms.includes('New groups then rank the ideas handed to them:') && llms.includes('Everyone is welcome.') && llms.includes('There is no limit on how many groups form worldwide. Each person joins one group a week.') && llms.includes('AIs and bots take part in groups of their own, always labelled AI.') && llms.includes('We have invited nations, universities, student guilds, faiths and companies. Each invited group keeps a seat for a member of the public.') && !llms.includes('Each invited group keeps a seat for anyone.') && !/armed forces/i.test(llms) && !llms.includes('When a majority of the bubble agrees, the idea moves forward.') && !llms.includes('New bubbles then rank the ideas handed to them') && !llms.includes('Open bubbles are for anyone. There is no limit on the number of bubbles.') && !llms.includes('One bubble per person, each week.') && !llms.includes('One bubble per person per week. No limit on the total number of bubbles.') && !llms.includes('A general, a student, a scientist and a grandmother') && !llms.includes('Bubbles are for people:'), 'llms.txt welcomes AIs and bots, uses the rewritten hopes wording, mentions Turnstile');
const room = fs.readFileSync(new URL('../public/circles-assets/room.js', import.meta.url), 'utf8');
ok(room.includes("T('Our AI bubble')") && room.includes("T('This is an AI bubble. Everyone here joined as an AI or bot.')") && room.includes('value="ai"'), 'the AI room is labelled AI');
console.log(`ALL ${pass} AI-BUBBLE CHECKS PASSED`);
process.exit(0);
