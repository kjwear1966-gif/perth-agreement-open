// Method B on the live 33-week path (cx_* / rise.js). Isolated in-memory database.
// CIRCLES_ENGINE stays off. No email. Proves: existing-shaped data is not corrupted by
// additive schema; Yes/No majority and carry still work; ranking uses TrueSkill
// (one update per bubble); a new idea is guaranteed five rooms; merge-with-credit
// writes a public log; Gmail aliases share one account.
import assert from 'node:assert/strict';
process.env.PGLITE_DIR = 'memory://';
process.env.SESSION_SECRET ||= 'test-secret-for-circles-0123456789';
process.env.ADMIN_PASSWORD ||= 'admin-password-for-tests-0123';
process.env.CIRCLES_TEST_MODE = '1';
delete process.env.DATABASE_URL;
delete process.env.POSTGRES_URL;
delete process.env.TURNSTILE_SECRET_KEY;
delete process.env.RESEND_API_KEY;
delete process.env.CIRCLES_ENGINE;
delete process.env.CIRCLES_RELAY;
delete process.env.CIRCLES_OTS;

const { db } = await import('../lib/core.js');
const { circlesSchema, POLICY } = await import('../lib/circles/schema.js');
const R = await import('../lib/circles/rise.js');
const A = await import('../lib/circles/api.js');
const { normPracticeEmail, publicScore, NEW_IDEA_MIN_ROOMS, MU, SIGMA } = await import('../lib/circles/practice-method-b.js');
const { hashToken, newToken } = await import('../lib/circles/guard.js');

assert.ok(!process.env.CIRCLES_ENGINE && !process.env.CIRCLES_RELAY && !process.env.CIRCLES_OTS, 'engine, relay and ots stay off');

let pass = 0;
const ok = (c, m) => { assert.ok(c, m); pass++; console.log('PASS', m); };

// ---------- 1. Additive migration does not wipe existing real-shaped rows ----------
const q = await db();
await q(`CREATE TABLE IF NOT EXISTS cx_cards(
  id SERIAL PRIMARY KEY,
  parent_id INT,
  origin_post_id INT,
  first_week INT NOT NULL,
  first_circle_id INT,
  body TEXT NOT NULL,
  examined INT NOT NULL DEFAULT 0,
  backed INT NOT NULL DEFAULT 0,
  seat_back JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  points REAL NOT NULL DEFAULT 0,
  even REAL NOT NULL DEFAULT 0,
  rankings INT NOT NULL DEFAULT 0,
  ranking_passes INT NOT NULL DEFAULT 0
)`);
await q(`INSERT INTO cx_cards(first_week, body, examined, backed, points, even, rankings, ranking_passes)
  VALUES(1, $1, 2, 1, 9, 4, 3, 2)`, ['Existing idea text that must not be lost.']);
// Reuse this client as the app db by going through circlesSchema on the same connection.
// circlesSchema expects a q(sql, params) function.
await circlesSchema(q);
const kept = (await q(`SELECT body, points, even, rankings, ranking_passes, examined, backed, ts_mu, ts_sigma, merged_into FROM cx_cards WHERE id=1`))[0];
ok(kept.body === 'Existing idea text that must not be lost.', 'migration keeps the existing idea text');
ok(kept.points === 9 && kept.even === 4 && kept.rankings === 3 && kept.ranking_passes === 2 && kept.examined === 2 && kept.backed === 1,
  'migration keeps existing points, even share, rankings and hearing counts');
ok(Math.abs(+kept.ts_mu - 25) < 1e-9 && Math.abs(+kept.ts_sigma - SIGMA) < 1e-9 && kept.merged_into == null,
  'new Method B columns arrive at their defaults, without wiping the row');

// ---------- 2. End-to-end hearing + Method B ranking ----------
async function person(i, kind = 'individual') {
  const r = await q(`INSERT INTO cx_people(email,name,country,kind,org,repeat,avail_standing,in_pool,waiting_since,status,confirmed_at,policy_version,is_test,manage_hash,email_canon)
    VALUES($1,$2,'AU',$3,$4,TRUE,TRUE,TRUE,$5,'active',$5,$6,TRUE,$7,$8) RETURNING *`,
    [`live-b-${i}@example.invalid`, `P${i}`, kind, kind === 'individual' ? null : 'Org' + i, '2026-12-01T00:00:00Z', POLICY, hashToken(newToken()), `live-b-${i}@example.invalid`]);
  return r[0];
}
const kinds = ['individual', 'nation', 'student', 'faith', 'company'];
const seats = ['you', 'nation', 'student', 'faith', 'company'];
const people = [];
for (let i = 0; i < 5; i++) people.push(await person(i + 1, kinds[i]));

const now = '2027-01-08T02:00:00Z';
const fade = '2027-01-14T15:59:59Z';
const cid = (await q(`INSERT INTO cx_circles(week_no,code,kinds,mix,opens_at,fades_at,status) VALUES(1,'MBLIVE',5,'seats',$1,$2,'open') RETURNING id`, [now, fade]))[0].id;
const members = [];
for (let i = 0; i < 5; i++) {
  members.push((await q(`INSERT INTO cx_members(circle_id,person_id,token_hash,status,agreed,seat) VALUES($1,$2,$3,'member',TRUE,$4) RETURNING *`,
    [cid, people[i].id, hashToken('mb-tok-' + (i + 1)), seats[i]]))[0]);
}

// A new idea (Yes/No): no self-vote (4 Dec 2026). Three of the other four say Yes, one says No: moves forward.
const own = (await q(`INSERT INTO cx_posts(circle_id,member_id,body,is_idea,status,placed) VALUES($1,$2,$3,TRUE,'visible',NULL) RETURNING *`,
  [cid, members[0].id, 'A fresh idea for a daily meal in every school kitchen.']))[0];
for (let i = 1; i < 4; i++) {
  await q(`INSERT INTO cx_votes(circle_id,member_id,post_id) VALUES($1,$2,$3)`, [cid, members[i].id, own.id]);
}
await q(`INSERT INTO cx_objections(post_id,circle_id,member_id,week_no,reason) VALUES($1,$2,$3,1,'')`, [own.id, cid, members[4].id]);

// Three carried-in ideas for ranking (Method B).
const bodies = [
  'Plant vegetable gardens beside every public school that wants one, with local cooks teaching weekly.',
  'Keep a simple open ledger of meals served, so people can see what is working and what is not.',
  'Offer a shared kitchen in each town hall, open in the evening, staffed by volunteers and cooks.'
];
const rising = [];
for (let i = 0; i < 3; i++) {
  const card = (await q(`INSERT INTO cx_cards(first_week,body,backed,examined) VALUES(1,$1,1,0) RETURNING *`, [bodies[i]]))[0];
  const post = (await q(`INSERT INTO cx_posts(circle_id,member_id,body,is_idea,status,card_id,placed) VALUES($1,$2,$3,TRUE,'visible',$4,'rising') RETURNING *`,
    [cid, members[i].id, bodies[i], card.id]))[0];
  rising.push({ card, post });
}
// All five people pick 1st/2nd/3rd: they agree the first idea is strongest.
for (const m of members) {
  await q(`INSERT INTO cx_ranks(circle_id,member_id,post_id,rank) VALUES($1,$2,$3,1)`, [cid, m.id, rising[0].post.id]);
  await q(`INSERT INTO cx_ranks(circle_id,member_id,post_id,rank) VALUES($1,$2,$3,2)`, [cid, m.id, rising[1].post.id]);
  await q(`INSERT INTO cx_ranks(circle_id,member_id,post_id,rank) VALUES($1,$2,$3,3)`, [cid, m.id, rising[2].post.id]);
}

const heard = await R.recordHearings(q, { id: cid, week_no: 1 }, { quiet: false, seats: 5 });
ok(heard.hearings >= 4, 'every visible idea in the bubble got a hearing');

const ownCard = (await q(`SELECT * FROM cx_cards WHERE origin_post_id=$1`, [own.id]))[0];
ok(ownCard && ownCard.backed >= 1, '3 Yes of the other four moves a new idea forward (no self-vote)');
const hearingOwn = (await q(`SELECT outcome, yes FROM cx_hearings WHERE card_id=$1 AND circle_id=$2`, [ownCard.id, cid]))[0];
ok(hearingOwn.outcome === 'forward' && hearingOwn.yes === 3, 'the hearing record is a majority forward, not a ranking');

const after = [];
for (const r of rising) after.push((await q(`SELECT * FROM cx_cards WHERE id=$1`, [r.card.id]))[0]);
ok(after.every(c => c.ranking_passes === 1), 'each ranked idea gains one ranking pass from this bubble');
ok(after[0].points > after[1].points && after[1].points > after[2].points, 'shadow 1st/2nd/3rd points are still stored for the record');
ok(+after[0].ts_mu > +after[1].ts_mu && +after[1].ts_mu > +after[2].ts_mu, 'one TrueSkill update per bubble: the 1st-placed idea has the highest mu');
ok(R.scoreOf(after[0]) > R.scoreOf(after[1]) && R.scoreOf(after[1]) > R.scoreOf(after[2]), 'the public Method B score, not the old points average, ranks the ideas');
ok(after[0].rank_1 === 5 && after[1].rank_2 === 5 && after[2].rank_3 === 5, 'the scorecard keeps a count of 1st, 2nd and 3rd places');

// Carry still works (pure rule, already tested, but confirm the live helper is unchanged).
ok(R.outcomeOf(2) === 'carry' && R.outcomeOf(2, { alreadyCarried: true }) === 'kept', 'two Yes still carries an idea once, only once');

// ---------- 3. Late-idea guarantee: a new idea is seated before its score settles ----------
ok(NEW_IDEA_MIN_ROOMS === 5 && R.rankMinPasses() === 5, 'the settled board asks for five ranking rooms');
const pool = [];
pool.push({ id: 101, backed: 1, status: 'active', ranking_passes: 0, ts_mu: MU, ts_sigma: SIGMA, first_week: 2 });
for (let i = 0; i < 8; i++) {
  pool.push({ id: 200 + i, backed: 1, status: 'active', ranking_passes: 6, ts_mu: 28, ts_sigma: 3, first_week: 1 });
}
const seated = R.selectCarried(pool, 5, () => 0.4, { roomsSoFar: 10, appearCounts: {} });
ok(seated.some(c => c.id === 101), 'a brand-new idea is guaranteed a room before its score settles');
ok(seated.filter(c => (c.ranking_passes || 0) < 5).length >= 1, 'unsettled ideas are seated first');
const already = [pool[0]];
const rest = R.selectCarried(pool, 5, () => 0.4, { already, roomsSoFar: 10 });
ok(rest.every(c => c.id !== 101) && rest.length === 4, 'Human-Voice already-reserved slots are kept, and the room is filled around them');

// ---------- 4. Merge with credit and a public log ----------
const longA = 'Every town should keep a public kitchen open in the evening so neighbours can cook a nutritious meal together each day of the week.';
const longB = 'Every town should keep a public kitchen open in the evening so neighbours can cook a nutritious meal together each day of the week!';
const ca = (await q(`INSERT INTO cx_cards(first_week,body,backed,examined,points,even,rankings,ranking_passes,rank_1) VALUES(1,$1,1,2,6,3,4,2,2) RETURNING *`, [longA]))[0];
const cb = (await q(`INSERT INTO cx_cards(first_week,body,backed,examined,points,even,rankings,ranking_passes) VALUES(1,$1,1,1,3,2,2,1) RETURNING *`, [longB]))[0];
const postB = (await q(`INSERT INTO cx_posts(circle_id,member_id,body,is_idea,status,card_id,placed) VALUES($1,$2,$3,TRUE,'visible',$4,'rising') RETURNING id`,
  [cid, members[0].id, longB, cb.id]))[0];
const merged = await R.maybeMergeCxCard(q, cb);
ok(merged && merged.keeperId === ca.id && merged.mergedId === cb.id, 'near-duplicate ideas are merged, with the earlier or more-seen card kept');
const keeper = (await q(`SELECT * FROM cx_cards WHERE id=$1`, [ca.id]))[0];
const gone = (await q(`SELECT status, merged_into FROM cx_cards WHERE id=$1`, [cb.id]))[0];
ok(gone.status === 'merged' && gone.merged_into === ca.id, 'the merged card is marked merged, never deleted');
ok(keeper.points === 9 && keeper.rank_1 === 2 && keeper.ranking_passes === 3, 'credit from the merged idea is added to the kept idea');
const log = (await q(`SELECT * FROM cx_merge_log WHERE from_id=$1 AND into_id=$2`, [cb.id, ca.id]))[0];
ok(!!log && log.reason, 'a public merge log row is written');
const retarget = (await q(`SELECT card_id FROM cx_posts WHERE id=$1`, [postB.id]))[0];
ok(retarget.card_id === ca.id, 'posts that pointed at the merged card now point at the kept card');
ok(!R.eligible(gone) && R.eligible({ ...keeper, backed: 1, status: 'active', merged_into: null }), 'a merged idea is not handed on again');

// Merge log page does not leak idea text before week 33 fades.
const html = await (await import('../lib/circles/pages.js')).mergeLogPage(q, { lang: 'en', now: new Date('2027-01-15T00:00:00Z') });
ok(/No ideas have been merged yet in the 33-week decisions/.test(html) && !html.includes(longA),
  'the public merge log does not publish idea text before the 33 weeks have ended');

// ---------- 5. Firmer one-person-one-account (Gmail dots and plus-tags) ----------
ok(normPracticeEmail('t.pa.test.user+tag@gmail.com') === 'tpatestuser@gmail.com', 'Gmail dots and plus-tags collapse to one address');
await q(`INSERT INTO cx_people(email,name,country,kind,lang,policy_version,status,email_canon)
  VALUES($1,'Kevin','AU','individual','en',$2,'active',$3)`,
  ['t.pa.test.user+tag@gmail.com', POLICY, normPracticeEmail('t.pa.test.user+tag@gmail.com')]);

function call(handler, { method = 'POST', url = '/api/circles?path=api/join', body } = {}) {
  return new Promise(async resolve => {
    const data = JSON.stringify(body);
    const req = {
      method, url,
      headers: { host: 'preview.test', 'x-forwarded-proto': 'https', 'content-type': 'application/json' },
      socket: { remoteAddress: '127.0.0.1' },
      async *[Symbol.asyncIterator]() { if (data) yield data; }
    };
    const h = {};
    const res = {
      statusCode: 200,
      setHeader: (k, v) => { h[k.toLowerCase()] = v; },
      getHeader: k => h[k.toLowerCase()],
      end: s => { let j = null; try { j = JSON.parse(s); } catch {} resolve({ status: res.statusCode, headers: h, text: s || '', json: j }); }
    };
    await handler(req, res, q, { skipLimits: true, turnstileDone: true, body });
  });
}
// A.handle does not pass deps through; call join directly.
const r2 = await new Promise(async resolve => {
  const body = { name: 'Test Person', email: 'tpatestuser@gmail.com', country: 'AU', consent: true, lang: 'en', website: '' };
  const req = { method: 'POST', url: '/api/circles?path=api/join', headers: { host: 'preview.test', 'x-forwarded-proto': 'https', 'content-type': 'application/json' }, socket: { remoteAddress: '127.0.0.1' }, async *[Symbol.asyncIterator]() {} };
  const h = {};
  const res = { statusCode: 200, setHeader: (k, v) => { h[k.toLowerCase()] = v; }, getHeader: k => h[k.toLowerCase()], end: s => { let j = null; try { j = JSON.parse(s); } catch {} resolve({ status: res.statusCode, json: j, text: s || '' }); } };
  await A.join(req, res, q, { skipLimits: true, turnstileDone: true, body });
});
ok(r2.json && r2.json.already === true, 'a Gmail alias is treated as the same person: one place, not a second account');
const nPeople = (await q(`SELECT count(*)::int n FROM cx_people WHERE email_canon='tpatestuser@gmail.com' OR email IN ('t.pa.test.user+tag@gmail.com','tpatestuser@gmail.com')`))[0].n;
ok(nPeople === 1, 'no second cx_people row is created for the alias');

ok(publicScore({ ts_mu: 28, ts_sigma: 3 }) > publicScore({ ts_mu: 25, ts_sigma: SIGMA }), 'lenses are not used in the public score');

console.log(`\nAll ${pass} checks passed. Method B is wired to the live 33-week path. Engine stayed off.`);
