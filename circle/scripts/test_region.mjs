// Optional "Show my region" (23 Nov 2026): off by default; switch on or off while the bubble is open;
// a broad region (never a country, city or name) is shown to the bubble only after it closes.
// Run: node scripts/test_region.mjs   (isolated in-memory database, no email, engine stays off)
import assert from 'node:assert/strict';
import fs from 'node:fs';
process.env.PGLITE_DIR = 'memory://';
process.env.SESSION_SECRET ||= 'test-secret-for-circles-0123456789';
process.env.ADMIN_PASSWORD ||= 'admin-password-for-tests-0123';
process.env.CIRCLES_TEST_MODE = '1';
delete process.env.DATABASE_URL; delete process.env.POSTGRES_URL; delete process.env.TURNSTILE_SECRET_KEY; delete process.env.RESEND_API_KEY; delete process.env.CIRCLES_ENGINE;
const { db } = await import('../lib/core.js');
const { circlesSchema, POLICY } = await import('../lib/circles/schema.js');
const A = await import('../lib/circles/api.js');
const G = await import('../lib/circles/guard.js');
const { regionOf, REGIONS } = await import('../lib/circles/regions.js');
const { t } = await import('../lib/circles/i18n.js');
const P = await import('../lib/circles/pages.js');
const { BANNED } = await import('./banned_wording.mjs');
const q = await db(); await circlesSchema(q);
let pass = 0; const ok = (c, m) => { assert.ok(c, m); pass++; console.log('PASS', m); };
function call(handler, { method = 'GET', url = '/', body, cookie = '' } = {}) {
  return new Promise(async resolve => {
    const data = body === undefined ? '' : JSON.stringify(body);
    const req = { method, url, headers: { host: 'preview.test', 'x-forwarded-proto': 'https', 'content-type': 'application/json', cookie }, socket: { remoteAddress: '127.0.0.1' }, async *[Symbol.asyncIterator]() { if (data) yield data; } };
    const h = {}; const res = { statusCode: 200, setHeader: (k, v) => { h[k.toLowerCase()] = v; }, getHeader: k => h[k.toLowerCase()], end: s => { let j = null; try { j = JSON.parse(s); } catch {} resolve({ status: res.statusCode, headers: h, text: s || '', json: j }); } };
    await handler(req, res);
  });
}
const route = (p, o = {}) => call(A.handle, { ...o, url: `/api/circles?path=${encodeURIComponent(p)}` });

// ---------- the region list ----------
const RJ = JSON.parse(fs.readFileSync(new URL('../lib/circles/i18n-region.json', import.meta.url)));
const COUNTRIES = JSON.parse(fs.readFileSync(new URL('../lib/circles/countries.json', import.meta.url)));
ok(Object.keys(COUNTRIES).filter(k => !regionOf(k)).join() === 'AQ', 'every country on the form has a broad region (only Antarctica has none)');
ok(regionOf('NG') === 'West Africa' && regionOf('VN') === 'Southeast Asia' && regionOf('FR') === 'Western Europe' && regionOf('AU') === 'Oceania' && regionOf('NZ') === 'Oceania' && regionOf('FJ') === 'Oceania' && regionOf('FM') === 'Oceania' && regionOf('ng') === 'West Africa', 'UN M49 subregions: Nigeria → West Africa, Viet Nam → Southeast Asia, France → Western Europe, Australia, New Zealand and the Pacific → Oceania');
ok(regionOf('') === null && regionOf(undefined) === null && regionOf('ZZ') === null, 'an unknown or empty country gives no region');
const names = new Set(Object.values(COUNTRIES).map(c => c[2].toLowerCase()));
ok(REGIONS.length === 19 && REGIONS.every(r => !names.has(r.toLowerCase())), 'there are 19 broad regions and no region shares a name with a country');
const LS = ['fr', 'es', 'ar', 'zh', 'ru', 'pt', 'hi', 'id', 'ja', 'de', 'sw'];
ok(REGIONS.every(r => [...names].every(n => !r.toLowerCase().includes(n))), 'no region name contains any country name (English)');
const clash = LS.flatMap(l => { const cs = P.countryOptions(l).map(([, n]) => n.toLowerCase()); const w = x => ' ' + x.replace(/[()（）,،]/g, ' ').replace(/\s+/g, ' ').trim() + ' '; return REGIONS.filter(r => cs.some(n => (['zh', 'ja'].includes(l) ? t(r, l).toLowerCase().includes(n) : w(t(r, l).toLowerCase()).includes(w(n))))).map(r => l + ':' + t(r, l)); });
ok(clash.length === 0, 'no translated region name contains a country name in that language (as whole words; Chinese and Japanese by characters)' + (clash.length ? ' ' + clash.join(', ') : ''));
ok(['fr', 'es', 'ar', 'zh', 'ru', 'pt', 'hi', 'id', 'ja', 'de', 'sw'].every(l => REGIONS.every(r => RJ[r] && RJ[r][l]) && t('Show my region ({region}) to my bubble when the vote closes.', l).includes('{region}')), 'every region name and the toggle line are in all 11 other languages');
const privacy = P.privacyPage({ lang: 'en' });
ok(privacy.includes('If you choose, your bubble can see your broad region (such as West Africa) once the vote closes.</li>') && !privacy.includes('Never your country, city or name'), 'the privacy page carries exactly the one plain line');
ok(privacy.includes('Your name, email, country and organisation are never shown to them.'), 'the existing anonymity sentence is kept as is');
ok(!BANNED.test(privacy) && !/most good|popularity|three of five|leading ideas/i.test(privacy), 'the privacy page has no banned wording');
ok(P.privacyPage({ lang: 'fr' }).includes('une fois le vote clos.</li>') && LS.every(l => !/Jamais|Nunca|никогда|Never/i.test(t('If you choose, your bubble can see your broad region (such as West Africa) once the vote closes.', l))), 'the privacy line is translated (French)');

// ---------- one bubble ----------
const countries = ['NG', 'VN', 'FR', 'AU', 'BR'];
const mids = [], cookies = [];
const cid = (await q(`INSERT INTO cx_circles(week_no,code,kinds,mix,opens_at,fades_at,status) VALUES(1,'REGION1',5,'seats',now()-interval '1 day',now()+interval '5 days','open') RETURNING id`))[0].id;
for (const [i, cc] of countries.entries()) {
  const p = (await q(`INSERT INTO cx_people(email,name,country,kind,status,confirmed_at,policy_version,is_test,manage_hash) VALUES($1,$2,$3,'individual','active',now(),$4,FALSE,$5) RETURNING id`, [`region-${i}@example.invalid`, 'Secret Name ' + i, cc, POLICY, G.hashToken(G.newToken())]))[0];
  mids.push((await q(`INSERT INTO cx_members(circle_id,person_id,token_hash,seat,posts) VALUES($1,$2,$3,'you',1) RETURNING id`, [cid, p.id, G.hashToken('region-tok-' + i)]))[0].id);
  cookies.push(String((await route('c/region-tok-' + i)).headers['set-cookie']).split(';')[0]);
}
let r = await route('api/room', { cookie: cookies[0] });
ok(r.json.me.region && r.json.me.region.offered === true && r.json.me.region.on === false && r.json.me.region.area === 'West Africa', 'off by default; the toggle is offered and names only my own broad region');
ok((await q(`SELECT count(*)::int n FROM cx_members WHERE circle_id=$1 AND show_region`, [cid]))[0].n === 0, 'nobody is switched on unless they choose');

// Member 1 (Nigeria) and Member 3 (France) switch on; Member 2 (Viet Nam) switches on, then off again.
for (const i of [0, 2, 1]) { r = await route('api/region', { method: 'POST', cookie: cookies[i], body: { on: true } }); ok(r.json.ok && r.json.on === true, `Member ${i + 1} switches on`); }
r = await route('api/region', { method: 'POST', cookie: cookies[1], body: { on: false } });
ok(r.json.ok && r.json.on === false, 'Member 2 switches off again before the close');
r = await route('api/room', { cookie: cookies[0] });
ok(r.json.me.region.on === true, 'my own switch shows as on');

// Before the close: no region of anyone else, no count, anywhere in the room response.
for (const [i, ck] of cookies.entries()) {
  const x = await route('api/room', { cookie: ck });
  const others = countries.filter((_, j) => j !== i).map(regionOf);
  ok(x.json.members.every(m => !('region' in m)) && others.every(g => !x.text.includes(g)) && !/show_region|country|Secret Name|"NG"|"FR"|Nigeria|France/.test(x.text), `before the close, Member ${i + 1} sees no one else's region, country, name or a count`);
}

// The close.
await q(`UPDATE cx_circles SET fades_at=now()-interval '1 minute', status='faded' WHERE id=$1`, [cid]);
r = await route('api/region', { method: 'POST', cookie: cookies[3], body: { on: true } });
ok(r.status === 409, 'after the close the choice is fixed (no late switching on)');
for (const [i, ck] of cookies.entries()) {
  const x = await route('api/room', { cookie: ck });
  const m = x.json.members;
  ok(m[0].region === 'West Africa' && m[2].region === 'Western Europe' && !('region' in m[1]) && !('region' in m[3]) && !('region' in m[4]), `after the close Member ${i + 1} sees Member 1 · West Africa and Member 3 · Western Europe; the others show only their number`);
  ok(!/Nigeria|France|Viet|Australia|Brazil|"NG"|"FR"|"VN"|"AU"|"BR"|Secret Name|country|show_region/.test(x.text), `after the close Member ${i + 1} sees no country, city, name or who chose it off`);
  ok(x.json.me.region.canOn === false && x.json.me.region.offered === (i === 0 || i === 2), 'after the close nobody can switch on; only those who switched on still see the switch, to switch it off');
}
const keys = Object.keys((await route('api/room', { cookie: cookies[4] })).json.members[1]).sort().join();
ok(keys === 'active,agreed,me,n,posts', 'a member who left it off looks exactly like everyone else (no hidden badge)');

// Switching OFF works after the close; switching ON again does not.
r = await route('api/region', { method: 'POST', cookie: cookies[2], body: { on: false } });
ok(r.status === 200 && r.json.on === false, 'after the close Member 3 can still switch off');
r = await route('api/room', { cookie: cookies[4] });
ok(r.json.members[0].region === 'West Africa' && !('region' in r.json.members[2]), 'after switching off, Member 3 shows only their number to the bubble');
r = await route('api/region', { method: 'POST', cookie: cookies[2], body: { on: true } });
ok(r.status === 409 && (await route('api/room', { cookie: cookies[4] })).json.members.every(m => m.n === 1 || !('region' in m)), 'after the close switching on again is blocked');
await q(`UPDATE cx_members SET show_region=TRUE WHERE id=$1`, [mids[2]]);
// A member who was removed never shows a region.
await q(`UPDATE cx_members SET status='removed' WHERE id=$1`, [mids[2]]);
r = await route('api/room', { cookie: cookies[0] });
ok(!('region' in r.json.members[2]), 'a removed member never shows a region');

// Votes and ranking are untouched: switching on writes nothing else.
ok((await q(`SELECT count(*)::int n FROM cx_votes WHERE circle_id=$1`, [cid]))[0].n === 0 && (await q(`SELECT count(*)::int n FROM cx_ranks WHERE circle_id=$1`, [cid]))[0].n === 0, 'the region choice writes no votes and no picks');

// ---------- a member who stepped away (open bubble) ----------
{
  const lid = (await q(`INSERT INTO cx_circles(week_no,code,kinds,mix,opens_at,fades_at,status) VALUES(1,'REGIONLEFT',5,'seats',now()-interval '1 day',now()+interval '5 days','open') RETURNING id`))[0].id;
  const lp = (await q(`INSERT INTO cx_people(email,name,country,kind,status,confirmed_at,policy_version,is_test,manage_hash) VALUES('region-left@example.invalid','L','KE','individual','active',now(),$1,FALSE,$2) RETURNING id`, [POLICY, G.hashToken(G.newToken())]))[0];
  const lm = (await q(`INSERT INTO cx_members(circle_id,person_id,token_hash,seat,posts) VALUES($1,$2,$3,'you',1) RETURNING id`, [lid, lp.id, G.hashToken('region-left-tok')]))[0].id;
  const lc = String((await route('c/region-left-tok')).headers['set-cookie']).split(';')[0];
  ok((await route('api/region', { method: 'POST', cookie: lc, body: { on: true } })).json.on === true, 'an active member switches on');
  await route('api/leave', { method: 'POST', cookie: lc, body: {} });
  ok((await q(`SELECT status FROM cx_members WHERE id=$1`, [lm]))[0].status === 'left', 'the member steps away');
  r = await route('api/room', { cookie: lc });
  ok(r.json.me.region.offered === true && r.json.me.region.canOn === false && r.json.me.region.on === true, 'after stepping away the switch is still there, to switch off');
  r = await route('api/region', { method: 'POST', cookie: lc, body: { on: false } });
  ok(r.status === 200 && (await q(`SELECT show_region FROM cx_members WHERE id=$1`, [lm]))[0].show_region === false, 'a member who stepped away can switch off');
  r = await route('api/region', { method: 'POST', cookie: lc, body: { on: true } });
  ok(r.status === 409 && (await q(`SELECT show_region FROM cx_members WHERE id=$1`, [lm]))[0].show_region === false, 'a member who stepped away cannot switch on');
  ok((await route('api/room', { cookie: lc })).json.me.region.offered === false, 'once off, a member who stepped away no longer sees the switch');
}

// ---------- AI bubbles: not offered ----------
const aid = (await q(`INSERT INTO cx_circles(week_no,code,kinds,mix,opens_at,fades_at,status,stream) VALUES(1,'REGIONAI',5,'kinds',now()-interval '1 day',now()+interval '5 days','open','ai') RETURNING id`))[0].id;
const ap = (await q(`INSERT INTO cx_people(email,name,country,kind,status,confirmed_at,policy_version,is_test,manage_hash) VALUES('region-ai@example.invalid','Bot','NG','ai','active',now(),$1,FALSE,$2) RETURNING id`, [POLICY, G.hashToken(G.newToken())]))[0];
await q(`INSERT INTO cx_members(circle_id,person_id,token_hash,seat,posts) VALUES($1,$2,$3,'you',1)`, [aid, ap.id, G.hashToken('region-ai-tok')]);
const ac = String((await route('c/region-ai-tok')).headers['set-cookie']).split(';')[0];
r = await route('api/room', { cookie: ac });
ok(r.json.me.region === null && !r.text.includes('West Africa'), 'AI bubbles: the toggle is not offered and no region is shown');
r = await route('api/region', { method: 'POST', cookie: ac, body: { on: true } });
ok(r.status === 400, 'AI bubbles: switching on is refused');

// ---------- the room page script ----------
const js = fs.readFileSync(new URL('../public/circles-assets/room.js', import.meta.url), 'utf8');
ok(js.includes("S.me.region&&S.me.region.offered") && js.includes("m.region?") && js.includes("api('region'"), 'the room shows the toggle only when offered and a region only when the server sends one');
console.log(`\nAll ${pass} region checks passed.`);
