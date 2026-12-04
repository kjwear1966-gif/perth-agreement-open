// Practice round + Founding Participant certificate (22 Nov 2026).
// Run: node scripts/test_practice.mjs   (in-memory database, no email, engine off)
import assert from 'node:assert/strict';
import fs from 'node:fs';
process.env.PGLITE_DIR = 'memory://';
process.env.SESSION_SECRET ||= 'test-secret-for-circles-0123456789';
process.env.ADMIN_PASSWORD ||= 'admin-password-for-tests-0123';
process.env.CIRCLES_TEST_MODE = '1';
for (const k of ['DATABASE_URL', 'POSTGRES_URL', 'TURNSTILE_SECRET_KEY', 'TURNSTILE_SITE_KEY', 'RESEND_API_KEY', 'CIRCLES_ENGINE', 'VERCEL_ENV', 'CIRCLES_EMAIL_ALLOWLIST', 'PRACTICE_ROUND', 'VERCEL']) delete process.env[k];
const { db } = await import('../lib/core.js');
const { circlesSchema } = await import('../lib/circles/schema.js');
const A = await import('../lib/circles/api.js');
const PX = await import('../lib/circles/practice.js');
const C = await import('../lib/circles/practice-cert.js');
const q = await db(); await circlesSchema(q);
let pass = 0; const ok = (c, m) => { assert.ok(c, m); pass++; console.log('PASS ' + m); };

let ipN = 0;
function call(handler, { method = 'GET', url = '/', body, headers = {} } = {}) {
  return new Promise(async resolve => {
    const data = body === undefined ? '' : JSON.stringify(body);
    const req = { method, url, headers: { host: 'preview.test', 'x-forwarded-proto': 'https', 'x-forwarded-for': '10.1.0.' + (++ipN % 250), 'content-type': 'application/json', ...headers }, socket: {},
      async *[Symbol.asyncIterator]() { if (data) yield data; } };
    const h = {}; const res = { statusCode: 200, setHeader: (k, v) => { h[k.toLowerCase()] = v; }, getHeader: k => h[k.toLowerCase()],
      end: s => { let j = null; try { j = JSON.parse(s); } catch {} resolve({ status: res.statusCode, headers: h, text: Buffer.isBuffer(s) ? '' : (s || ''), buf: Buffer.isBuffer(s) ? s : null, json: j }); } };
    await handler(req, res);
  });
}
let NOW = new Date('2026-11-23T02:00:00Z');
const px = (path, o = {}) => call((req, res) => PX.practiceHandle(req, res, { q, path, lang: 'en', base: 'https://preview.test', now: NOW }), { ...o, url: `/api/circles?path=${encodeURIComponent(path)}` });
const route = (p, o = {}) => call(A.handle, { ...o, url: `/api/circles?path=${encodeURIComponent(p)}` });
const cookieOf = r => String(r.headers['set-cookie'] || '').split(';')[0];
const later = s => { NOW = new Date(+NOW + s * 1000); };

// ---------- real data exists first, so we can prove it never changes ----------
const realJoin = await route('api/join', { method: 'POST', body: { name: 'Real Person', email: 'real.person@example.org', country: 'AU', consent: true, kind: 'individual' } });
ok(realJoin.status === 200, 'a real sign-up exists before the practice round runs');
const realTables = async () => (await q(`SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_name NOT LIKE 'px\\_%' AND table_name <> 'hits' ORDER BY 1`)).map(r => r.table_name);
async function fingerprint() {
  const out = {};
  for (const tn of await realTables()) out[tn] = (await q(`SELECT count(*)::int n, md5(coalesce(string_agg(x::text, '|' ORDER BY x::text), '')) h FROM "${tn}" x`))[0];
  return JSON.stringify(out);
}
const before = await fingerprint();
ok((await realTables()).includes('cx_people') && (await realTables()).length > 5, 'real tables found for the isolation check');

// ---------- the code itself never names a real table ----------
for (const f of ['lib/circles/practice.js', 'lib/circles/practice-cert.js', 'public/circles-assets/practice.js']) {
  const src = fs.readFileSync(f, 'utf8').replace(/\/\/.*$/gm, '');
  ok(!/\bcx_[a-z]/.test(src), `${f} never names a real (cx_) table`);
}

// ---------- page + join ----------
const page = await px('practice');
ok(page.status === 200 && /Practice round · real bubbles open 1 January 2027/.test(page.text), 'practice page shows the short practice label');
ok(/Founding Participant/.test(page.text) && /This is a sample/.test(page.text) && /class="fpc"/.test(page.text), 'practice page shows a sample certificate, marked as a sample');
ok(/Awarded on completing a practice bubble, before Day 1/.test(page.text), 'sample says it is awarded on completion, before Day 1');
const visible = page.text.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, '').replace(/<[^>]+>/g, ' ').replace(/https?:\/\/\S+|circle\.theperthagreement\.com\S*|\/circles\S*/g, '');
ok(!/everyday person|ordinary people/i.test(visible) && !/\bcircles?\b/i.test(visible), 'no "everyday person", "ordinary people" or "circle" in the visible practice page');
ok(!/it isn.t|we are not saying|this is not a/i.test(visible), 'no negative disclaimers');

async function join(name, ip) {
  const r = await px('practice/api/join', { method: 'POST', body: { name, consent: true }, headers: ip ? { 'x-forwarded-for': ip } : {} });
  assert.equal(r.status, 200, JSON.stringify(r.json)); return cookieOf(r);
}
ok((await px('practice/api/join', { method: 'POST', body: { name: 'X', consent: false } })).status === 400, '18+ confirmation required');
{ const r0 = await px('practice/api/join', { method: 'POST', body: { name: '', consent: false } });
  ok(r0.status === 400 && !/name/i.test(r0.json.error), 'a name is optional (only the 18+ confirmation is required)'); }
ok((await px('practice/api/join', { method: 'POST', body: { name: 'fuck you', consent: true } })).status === 400, 'abusive names are refused');
const hp = await px('practice/api/join', { method: 'POST', body: { name: 'Bot', consent: true, website: 'x' } });
ok(hp.status === 200 && !hp.headers['set-cookie'], 'honeypot quietly drops bots');

const st = async ck => (await px('practice/api/state', { headers: { cookie: ck } })).json;
const a = await join('Amara'), b = await join('Ben');
ok((await st(a)).phase === 'waiting' && /Gathering your bubble/.test((await st(a)).html), 'one or two people wait, with a short waiting message');
const c = await join('Chen');
ok((await st(a)).phase === 'waiting', 'three people: still gathering until the first has waited a moment');
later(61);
ok((await st(a)).phase === 'bubble', 'three people form a bubble once the first has waited a minute');
const s0 = await st(c);
ok(/3 members\. A majority is 2\./.test(s0.html), 'bubble of 3: a majority is 2');

// Five at once form immediately.
const five = []; for (const n of ['D1', 'D2', 'D3', 'D4', 'D5']) five.push(await join(n));
ok((await st(five[0])).phase === 'bubble' && /5 members\. A majority is 3\./.test((await st(five[0])).html), 'five waiting form a bubble of five straight away (majority 3)');

// Turnstile is enforced when configured.
process.env.TURNSTILE_SECRET_KEY = 'x';
ok((await px('practice/api/join', { method: 'POST', body: { name: 'T', consent: true } })).status === 400, 'Turnstile is required when configured');
delete process.env.TURNSTILE_SECRET_KEY;

// ---------- write, hold, support, finish ----------
const post = (ck, body) => px('practice/api/post', { method: 'POST', body: { body }, headers: { cookie: ck } });
ok((await px('practice/api/support', { method: 'POST', body: { post_id: 1 }, headers: { cookie: a } })).status === 409, 'no supporting before writing');
ok((await post(a, 'Every school gives one nutritious meal a day.')).json.ok, 'member writes an idea');
ok((await post(b, 'Buy viagra now at the casino')).json.held === true, 'spam is held for a human look');
ok((await post(c, 'Start where hunger is worst.')).json.ok, 'third member writes');
const sa = await st(a);
ok(!/viagra/.test(sa.html), 'a held idea is not shown to the others');
ok(/waiting for a quick look/.test((await st(b)).html), 'the author sees their held idea with a gentle note');
const s5 = await st(five[0]);
ok(!/Every school gives/.test(s5.html), 'another bubble never sees this bubble’s ideas');
const ids = (await q(`SELECT id, body FROM px_posts ORDER BY id`));
const idA = ids.find(x => /school/.test(x.body)).id, idC = ids.find(x => /hunger/.test(x.body)).id;
const sup = (ck, id) => px('practice/api/support', { method: 'POST', body: { post_id: id }, headers: { cookie: ck } });
ok((await sup(a, idA)).json.supported === true, 'support toggles on');
ok((await sup(a, idA)).json.supported === false && (await sup(a, idA)).json.supported === true, 'support toggles off and on');
ok((await sup(c, idA)).json.supported === true, 'second supporter');
// 👍 Yes / 👎 No (22 Nov 2026): one's own choice only, changeable until "I have finished"; only Yes counts.
const choose = (ck, id, choice) => px('practice/api/choose', { method: 'POST', body: { post_id: id, choice }, headers: { cookie: ck } });
ok((await choose(c, idC, 'no')).json.choice === 'no' && (await q(`SELECT yes FROM px_votes v JOIN px_members m ON m.id=v.member_id WHERE v.post_id=$1`, [idC]))[0].yes === false, '👎 No is stored as a No');
{ const h = (await st(c)).html;
  ok(h.includes(`data-choose="${idC}" data-choice="no" aria-pressed="true"`) && h.includes(`data-choose="${idA}" data-choice="yes" aria-pressed="true"`), 'the card shows my own Yes / No');
  ok(/👍/.test(h) && /👎/.test(h) && !/\b\d+ (?:yes|no|votes?)\b/i.test(h), 'big thumbs buttons, never a count'); }
ok((await choose(c, idC, 'yes')).json.choice === 'yes' && (await choose(c, idC, '')).json.choice === null && !(await q(`SELECT 1 FROM px_votes WHERE post_id=$1`, [idC])).length, 'a vote can be changed and cleared');
const held = ids.find(x => /viagra/.test(x.body)).id;
ok((await sup(a, held)).status === 404, 'a held idea cannot be supported');
ok((await px('practice/api/finish', { method: 'POST', headers: { cookie: a } })).json.ok, 'member finishes');
ok((await sup(a, idC)).status === 409, 'no changes after finishing');
await px('practice/api/finish', { method: 'POST', headers: { cookie: c } });
ok((await st(a)).phase === 'bubble', 'bubble stays open while a member has not finished');
// Ben's idea was held; an admin hides it. Ben never finishes. Time runs out.
later(46 * 60);
const fa = await st(a);
ok(fa.phase === 'faded' && /Your bubble has faded/.test(fa.html), 'the bubble fades when time is up');
ok(/Moved forward by a majority/.test(fa.html) && (await q(`SELECT forward FROM px_posts WHERE id=$1`, [idA]))[0].forward === true, '2 of 3 moved the idea forward');
ok((await q(`SELECT forward FROM px_posts WHERE id=$1`, [idC]))[0].forward === false, 'an idea without a majority does not move forward');
const certs = await q(`SELECT * FROM px_certs ORDER BY id`);
ok(certs.length === 2 && certs.map(x => x.name).sort().join() === 'Amara,Chen', 'certificates go to members who wrote and finished (not to Ben)');
ok(certs.every(x => C.CODE_RE.test(x.code)), 'certificate numbers look like FP-XXXX-XXXX');
ok(/You have been awarded the Founding Participant certificate/.test(fa.html) && /practice\/certificate\/FP-/.test(fa.html), 'the faded page links to the certificate');
ok(/certificate is awarded to members who share an idea and finish/.test((await st(b)).html), 'someone who did not finish is warmly invited to try again');
ok(!/\b\d+ of \d+ supporters?\b|supported by \d/i.test(fa.html), 'support counts are not shown');

// ---------- certificate, PDF, verify ----------
const code = certs[0].code;
const cp = await px(`practice/certificate/${code}`);
ok(cp.status === 200 && /Amara/.test(cp.text) && cp.text.includes(code) && /The Custodian/.test(cp.text) && /Download image \(PNG\)/.test(cp.text), 'certificate page shows name, number, signature and PNG download');
ok(!/Kevin|Wear/.test(cp.text), 'the certificate never names the Custodian personally');
const pdf = await px(`practice/certificate/${code}/pdf`);
ok(pdf.buf && pdf.buf.slice(0, 4).toString() === '%PDF' && pdf.headers['content-type'] === 'application/pdf', 'PDF download works');
const v = await px(`practice/verify/${code.toLowerCase()}`);
ok(v.status === 200 && /Valid certificate/.test(v.text) && /Amara/.test(v.text), 'verify page confirms a real number (any case)');
const vt = v.text.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, '');
ok(!/Ben|Chen|school/.test(vt), 'verify shows only that certificate’s name, date and number');
ok((await px('practice/verify/FP-2222-2222')).status === 404, 'an unknown number is not valid');
ok((await px('practice/verify/<script>')).status === 404, 'junk numbers are refused safely');
const arabic = await join('أمل');
await q(`INSERT INTO px_certs(code, person_id, name) SELECT 'FP-AAAA-BBBB', id, name FROM px_people WHERE name='أمل'`);
const ap = await px('practice/certificate/FP-AAAA-BBBB/pdf');
ok(ap.buf && ap.buf.slice(0, 4).toString() === '%PDF', 'an Arabic name now gets a real PDF (Noto Sans Arabic, shaped right to left)');
await join('김민수');
await q(`INSERT INTO px_certs(code, person_id, name) SELECT 'FP-AAAA-CCCC', id, name FROM px_people WHERE name='김민수'`);
const kp = await px('practice/certificate/FP-AAAA-CCCC/pdf');
ok(kp.status === 200 && /Download image \(PNG\)/.test(kp.text), 'names our PDF fonts cannot draw (Korean) get a friendly pointer to the PNG');

// ---------- again, feedback, admin, test tools ----------
ok((await px('practice/api/again', { method: 'POST', headers: { cookie: a } })).json.ok && (await st(a)).phase === 'waiting', 'a member can join another practice bubble');
await join('Amara again'); // same browser? no: new person
const fb = await px('practice/api/feedback', { method: 'POST', body: { body: 'Loved it, clear and quick.' } });
ok(fb.json.ok && (await q(`SELECT count(*)::int n FROM px_feedback`))[0].n === 1, 'feedback is stored');
ok((await px('practice/api/admin')).status === 401, 'moderation list needs the admin');
ok((await px('practice/api/sim', { method: 'POST', body: { op: 'fill', n: 3 } })).status === 403, 'test tools need the admin');
const login = await call((await import('../api/admin.js')).default, { method: 'POST', url: '/api/admin', body: { op: 'login', password: process.env.ADMIN_PASSWORD } });
const adm = cookieOf(login);
const al = await px('practice/api/admin', { headers: { cookie: adm } });
ok(al.status === 200 && al.json.held.length === 1 && al.json.feedback.length === 1, 'admin sees held ideas and feedback');
ok((await px('practice/api/sim', { method: 'POST', body: { op: 'fill', n: 4 }, headers: { cookie: adm } })).json.ok, 'admin test tools work in test mode');
process.env.VERCEL_ENV = 'production';
ok((await px('practice/api/sim', { method: 'POST', body: { op: 'fill', n: 4 }, headers: { cookie: adm } })).status === 404, 'production: practice is off unless PRACTICE_ROUND=on');
process.env.PRACTICE_ROUND = 'on';
ok((await px('practice/api/sim', { method: 'POST', body: { op: 'fill', n: 4 }, headers: { cookie: adm } })).status === 403, 'production with practice on: test tools stay off');
ok((await px('practice')).status === 200, 'production with PRACTICE_ROUND=on serves the page');
delete process.env.PRACTICE_ROUND; delete process.env.VERCEL_ENV;

// ---------- full cycle through the real router, with simulated helpers ----------
const me = await call(A.handle, { method: 'POST', url: '/api/circles?path=practice%2Fapi%2Fsim', body: { op: 'me', name: 'Router Tester' }, headers: { cookie: adm } });
const mc = cookieOf(me);
await call(A.handle, { method: 'POST', url: '/api/circles?path=practice%2Fapi%2Fsim', body: { op: 'fill', n: 4 }, headers: { cookie: adm } });
const rs = (await call(A.handle, { url: '/api/circles?path=practice%2Fapi%2Fstate', headers: { cookie: mc } })).json;
ok(rs.phase === 'bubble', 'router: tester is seated with helpers');
await call(A.handle, { method: 'POST', url: '/api/circles?path=practice%2Fapi%2Fsim', body: { op: 'act' }, headers: { cookie: adm } });
await call(A.handle, { method: 'POST', url: '/api/circles?path=practice%2Fapi%2Fpost', body: { body: 'A shared global fund for school meals.' }, headers: { cookie: mc } });
await call(A.handle, { method: 'POST', url: '/api/circles?path=practice%2Fapi%2Fsim', body: { op: 'act', vote: true }, headers: { cookie: adm } });
const mine = (await q(`SELECT id FROM px_posts WHERE body LIKE 'A shared global%'`))[0].id;
await call(A.handle, { method: 'POST', url: '/api/circles?path=practice%2Fapi%2Fsupport', body: { post_id: mine }, headers: { cookie: mc } });
await call(A.handle, { method: 'POST', url: '/api/circles?path=practice%2Fapi%2Ffinish', headers: { cookie: mc } });
const end = (await call(A.handle, { url: '/api/circles?path=practice%2Fapi%2Fstate', headers: { cookie: mc } })).json;
ok(end.phase === 'faded' && /Founding Participant certificate/.test(end.html), 'router: the bubble fades as soon as everyone has finished, and the certificate is awarded');

// ---------- anonymous practice: no name needed; the certificate check shows a name only if one was given ----------
{ const r1 = await px('practice/api/join', { method: 'POST', body: { name: '  ', consent: true }, headers: { 'x-forwarded-for': '10.77.0.1' } });
  ok(r1.status === 200, 'joining a practice bubble without a name works');
  ok(/Welcome\./.test((await st(cookieOf(r1))).html) && !/Welcome, \./.test((await st(cookieOf(r1))).html), 'a nameless member is simply welcomed');
  await q(`INSERT INTO px_certs(code, name, awarded_at) VALUES('FP-ANNA-2345', '', now())`);
  const v0 = await px('practice/verify/FP-ANNA-2345');
  ok(v0.status === 200 && /Valid certificate/.test(v0.text) && !/font-family:var\(--serif\);font-size:30px/.test(v0.text), 'a nameless certificate verifies, showing validity only'); }

// ---------- the real data never changed ----------
const after = await fingerprint();
ok(before === after, 'every real (non-practice) table is byte-for-byte unchanged after the practice round');
ok(!(await realTables()).some(t => t.startsWith('px_')), 'practice tables are separate (px_*)');
ok((await q(`SELECT count(*)::int n FROM cx_people`))[0].n === 1, 'no practice person ever became a real sign-up');
// ---------- translations (machine-written) ----------
{ const tr = JSON.parse(fs.readFileSync('lib/circles/i18n-practice.json', 'utf8')); delete tr._note;
  const BAD = { fr: /cercle/i, es: /c[ií]rculo/i, pt: /c[ií]rculo/i, de: /Kreis|Bubble/, ru: /круг/i, id: /lingkaran/i, sw: /mduara/i, ar: /دائرة/, zh: /圈/, ja: /サークル/, hi: /मंडल|वृत्त/ };
  let n = 0;
  for (const [k, v] of Object.entries(tr)) for (const [l, x] of Object.entries(v)) {
    assert.ok(!BAD[l].test(x), `${l}: no circle word in ${k}`);
    assert.deepEqual((x.match(/\{[a-z]+\}/g) || []).sort(), (k.match(/\{[a-z]+\}/g) || []).sort(), `${l}: placeholders kept in ${k}`); n++; }
  ok(n >= 11 * 90, `practice strings translated into 11 languages (${n}), no circle words, placeholders intact`);
  const fr = await call((req, res) => PX.practiceHandle(req, res, { q, path: 'practice', lang: 'fr', base: 'https://preview.test', now: NOW }), { url: '/x' });
  ok(/Essayez une bulle maintenant/.test(fr.text), 'French page renders in French'); }
console.log(`\n${pass} checks passed`);
