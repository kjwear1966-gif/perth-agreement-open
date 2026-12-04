// One-click yes for personal invitations + Day-1 reminders (22 Nov 2026).
// Run: node scripts/test_one_click_yes.mjs   (in-memory database, fake mail transport, engine stays off)
import assert from 'node:assert/strict';
process.env.PGLITE_DIR = 'memory://';
process.env.SESSION_SECRET ||= 'test-secret-for-circles-0123456789';
process.env.ADMIN_PASSWORD ||= 'admin-password-for-tests-0123';
process.env.CIRCLES_TEST_MODE = '1';
for (const k of ['DATABASE_URL', 'POSTGRES_URL', 'TURNSTILE_SECRET_KEY', 'RESEND_API_KEY', 'CIRCLES_ENGINE', 'VERCEL_ENV', 'CIRCLES_EMAIL_ALLOWLIST']) delete process.env[k];
const { db } = await import('../lib/core.js');
const { circlesSchema } = await import('../lib/circles/schema.js');
const A = await import('../lib/circles/api.js');
const INV = await import('../lib/circles/invites.js');
const R = await import('../lib/circles/reminders.js');
const { t } = await import('../lib/circles/i18n.js');
const q = await db(); await circlesSchema(q);
let pass = 0; const ok = (c, m) => { assert.ok(c, m); pass++; console.log('PASS ' + m); };

let ipN = 0;
function call({ method = 'GET', url = '/', body, headers = {} } = {}) {
  return new Promise(async resolve => {
    const data = body === undefined ? '' : typeof body === 'string' ? body : JSON.stringify(body);
    const req = { method, url, headers: { host: 'preview.test', 'x-forwarded-proto': 'https', 'x-forwarded-for': '10.1.0.' + (++ipN % 250), 'content-type': typeof body === 'string' ? 'application/x-www-form-urlencoded' : 'application/json', ...headers }, socket: { remoteAddress: '127.0.0.1' },
      async *[Symbol.asyncIterator]() { if (data) yield data; } };
    const h = {}; const res = { statusCode: 200, setHeader: (k, v) => { h[k.toLowerCase()] = v; }, getHeader: k => h[k.toLowerCase()], end: s => resolve({ status: res.statusCode, headers: h, text: s || '' }) };
    await A.handle(req, res);
  });
}
const form = o => new URLSearchParams(o).toString();
const route = (p, o = {}) => call({ ...o, url: `/api/circles?path=${encodeURIComponent(p)}${o.qs ? '&' + o.qs : ''}` });
const mails = async () => (await q(`SELECT kind FROM cx_mail ORDER BY id`)).map(r => r.kind);

// ---------- minted email: GET never claims, POST claims once ----------
const a = await INV.mintInvite(q, { name: 'Amira', email: 'amira@example.org', note: 'test' });
{ const r = await route('join', { qs: 'invite=' + a.token });
  ok(r.status === 200 && r.text.includes('Yes, I&#39;m available') && r.text.includes('method="post"'), 'GET shows the yes page with one POST button');
  ok(!r.text.includes('name="email"'), 'minted email: no email field on the yes page');
  ok(r.headers['x-robots-tag'] === 'noindex' && r.headers['referrer-policy'] === 'no-referrer', 'yes page is noindex and sends no referrer');
  for (let i = 0; i < 3; i++) await route('join', { qs: 'invite=' + a.token }); // scanners open links, several times
  const inv = (await q(`SELECT status, opened_at FROM cx_invites WHERE id=$1`, [a.id]))[0];
  ok(inv.status === 'active' && inv.opened_at, 'GET (x4) never claims: invite still active, only marked opened');
  ok((await q(`SELECT count(*)::int n FROM cx_people`))[0].n === 0, 'GET creates nobody'); }
{ const r = await route('join', { method: 'POST', body: form({ invite: a.token, lang: 'en', website: 'spam' }) });
  ok((await q(`SELECT status FROM cx_invites WHERE id=$1`, [a.id]))[0].status === 'active', 'honeypot POST claims nothing'); }
{ const r = await route('join', { method: 'POST', body: form({ invite: a.token, lang: 'en' }), headers: { 'x-vercel-ip-country': 'NZ' } });
  ok(r.status === 200 && r.text.includes('You’re in.') && r.text.includes('31 December') && r.text.includes('/practice'), 'POST: thank-you page, reminder dates, practice link');
  const p = (await q(`SELECT * FROM cx_people WHERE email='amira@example.org'`))[0];
  ok(p && p.status === 'active' && p.confirmed_at && p.in_pool && p.invited_guest && p.avail_for_week >= 1, 'POST: confirmed yes at once, in the pool, invited guest, with a draw week');
  ok(p.country === 'NZ' && p.consent_at && p.policy_version, 'POST: country from location, consent and policy recorded');
  const inv = (await q(`SELECT status, person_id FROM cx_invites WHERE id=$1`, [a.id]))[0];
  ok(inv.status === 'claimed' && inv.person_id === p.id, 'POST: invite claimed by that person');
  ok((await mails()).filter(k => k === 'posterity').length === 1 && !(await mails()).includes('confirm'), 'POST: one welcome email with the record, no confirmation email');
  const mt = r.text.match(/name="t" value="([^"]+)"/)[1];
  const m = await route('manage', { method: 'POST', body: form({ t: mt, op: 'details', name: 'Amira K', country: 'FR' }) });
  const p2 = (await q(`SELECT name, country, status FROM cx_people WHERE id=$1`, [p.id]))[0];
  ok(p2.name === 'Amira K' && p2.country === 'FR' && p2.status === 'active', 'More choices: name and country saved, still in'); }
{ const before = await mails();
  const r = await route('join', { method: 'POST', body: form({ invite: a.token, lang: 'en' }) });
  ok(r.status === 303 && r.headers.location === '/circles/join?invite=' + a.token, 'second press (or another device): back to their place');
  ok((await q(`SELECT count(*)::int n FROM cx_people WHERE email='amira@example.org'`))[0].n === 1 && (await mails()).length === before.length, 'second press: no duplicate person, no second email'); }
// concurrent presses on a fresh invite
{ const b = await INV.mintInvite(q, { name: 'Bo', email: 'bo@example.org' });
  const rs = await Promise.all([1, 2, 3, 4].map(() => route('join', { method: 'POST', body: form({ invite: b.token, lang: 'en' }) })));
  ok(rs.filter(r => r.status === 200).length === 1 && rs.filter(r => r.status === 303).length === 3, 'four presses at once: one thank-you page, three sent to their place');
  ok((await q(`SELECT count(*)::int n FROM cx_people WHERE email='bo@example.org'`))[0].n === 1, 'four presses at once: one person');
  ok((await q(`SELECT count(*)::int n FROM cx_events WHERE op='invite-yes'`))[0].n === 2, 'four presses at once: the seat is claimed once'); }
// an existing pending sign-up who then presses an invite with the same address
{ await route('api/join', { method: 'POST', body: { name: '', email: 'cy@example.org', country: 'AU', consent: true } });
  ok((await q(`SELECT status FROM cx_people WHERE email='cy@example.org'`))[0].status === 'pending', 'public sign-up is pending until confirmed');
  const c = await INV.mintInvite(q, { name: 'Cy', email: 'cy@example.org' });
  await route('join', { method: 'POST', body: form({ invite: c.token, lang: 'en' }) });
  const p = (await q(`SELECT status, invited_guest FROM cx_people WHERE email='cy@example.org'`))[0];
  ok(p.status === 'active' && p.invited_guest, 'pending person who presses Yes on their invite is confirmed and invited'); }
// revoked
{ const d = await INV.mintInvite(q, { name: 'Di', email: 'di@example.org' }); await INV.revokeInvite(q, d.id);
  const g = await route('join', { qs: 'invite=' + d.token });
  ok(!g.text.includes('Yes, I&#39;m available') && g.text.includes(t('Count me in', 'en')), 'revoked link: the ordinary form with "Count me in"');
  await route('join', { method: 'POST', body: form({ invite: d.token, lang: 'en' }) });
  ok(!(await q(`SELECT 1 FROM cx_people WHERE email='di@example.org'`)).length, 'revoked link: POST creates nobody'); }

// ---------- no minted email: one email field, then the usual confirmation ----------
{ const h = await INV.mintInvite(q, { name: 'Haddad', email: '' });
  const g = await route('join', { qs: 'invite=' + h.token, headers: { 'x-vercel-ip-country': 'JO' } });
  ok(g.text.includes('name="email"') && !g.text.includes('name="country"'), 'no minted email: one email field (country from location)');
  const r = await route('join', { method: 'POST', body: form({ invite: h.token, lang: 'en', email: 'haddad@example.org' }), headers: { 'x-vercel-ip-country': 'JO' } });
  ok(r.status === 200 && r.text.includes('check your email'), 'no minted email: check-your-email page');
  const p = (await q(`SELECT status, invite_id FROM cx_people WHERE email='haddad@example.org'`))[0];
  ok(p.status === 'pending' && p.invite_id === h.id, 'no minted email: pending, linked to the invite');
  ok((await q(`SELECT status FROM cx_invites WHERE id=$1`, [h.id]))[0].status === 'active', 'no minted email: claimed only on confirmation');
  const tok = r.headers['x-test-confirm'];
  ok(tok, 'test mode exposes the confirm token');
  await route('confirm', { method: 'POST', body: form({ t: tok }) });
  ok((await q(`SELECT status FROM cx_invites WHERE id=$1`, [h.id]))[0].status === 'claimed', 'no minted email: confirmation claims the seat'); }
{ const g = await route('');
  ok(/<button class="btn" type="submit">Count me in<\/button>/.test(g.text), 'public form button says "Count me in"'); }

// ---------- reminders ----------
const send = []; let failNext = false;
const fake = async (url, o) => { const b = JSON.parse(o.body); if (failNext) { failNext = false; return { ok: false, status: 500, json: async () => ({ message: 'boom' }) }; } b.forEach(m => send.push(m)); return { ok: true, json: async () => ({ data: b.map((_, i) => ({ id: 'rs_' + send.length + '_' + i })) }) }; };
process.env.RESEND_API_KEY = 'test-key'; process.env.VERCEL_ENV = 'preview';
process.env.CIRCLES_EMAIL_ALLOWLIST = 'amira@example.org,bo@example.org,cy@example.org,haddad@example.org';
const active = (await q(`SELECT count(*)::int n FROM cx_people WHERE status='active' AND confirmed_at IS NOT NULL`))[0].n;
ok(R.dueKind(new Date('2026-12-30T22:30:00Z')) === 'dec31' && R.dueKind(new Date('2026-12-30T21:00:00Z')) === null && R.dueKind(new Date('2026-12-31T23:00:00Z')) === 'jan1' && R.dueKind(new Date('2026-12-29T23:00:00Z')) === null, 'due only on 31 Dec / 1 Jan from 6 am Perth');
{ const r = await R.runReminders(q, { now: new Date('2026-12-01T01:00:00Z'), base: 'https://x.test', dryRun: false, fetchImpl: fake });
  ok(!r.kind && send.length === 0, 'not due: nothing sent'); }
{ const r = await R.runReminders(q, { kind: 'dec31', base: 'https://x.test', dryRun: true, fetchImpl: fake });
  ok(r.dryRun && r.would_send === active && send.length === 0 && r.sample.every(s => s.includes('…') && !/^(amira|haddad)@/.test(s)), 'dry run: counts only, sends nothing, masked'); }
await q(`INSERT INTO cx_people(email,name,country,kind,status,confirm_hash,policy_version) VALUES('pend@example.org','P','AU','individual','pending','x','t')`);
{ failNext = true;
  const r1 = await R.runReminders(q, { now: new Date('2026-12-30T23:00:00Z'), base: 'https://x.test', dryRun: false, fetchImpl: fake });
  ok(r1.kind === 'dec31' && r1.failed === active && send.length === 0, 'a failed batch is recorded as failed');
  const r2 = await R.runReminders(q, { now: new Date('2026-12-30T23:30:00Z'), base: 'https://x.test', dryRun: false, fetchImpl: fake });
  ok(r2.sent === active && send.length === active, 'failed rows are retried: each confirmed person gets the 31 Dec reminder');
  ok(!send.some(m => m.to[0] === 'pend@example.org'), 'pending (unconfirmed) people get no reminder');
  ok(send.every(m => m.from.includes('invitations@mail.theperthagreement.com') && m.reply_to.includes('contact@') && /Tomorrow/.test(m.subject)), 'from invitations@, reply-to contact@, 31 Dec subject');
  const r3 = await R.runReminders(q, { now: new Date('2026-12-31T02:00:00Z'), base: 'https://x.test', dryRun: false, fetchImpl: fake });
  ok(r3.sent === 0 && send.length === active, 'running again the same day sends nothing (idempotent)');
  const [x, y] = await Promise.all([1, 2].map(() => R.runReminders(q, { kind: 'jan1', base: 'https://x.test', dryRun: false, fetchImpl: fake })));
  ok((x.sent || 0) + (y.sent || 0) === active && send.length === 2 * active, 'two runs at once on 1 Jan: each person once, no double send');
  ok(new Set(send.map(m => m.to[0] + m.subject)).size === send.length, 'no address got the same reminder twice');
  const ids = await q(`SELECT count(*)::int n FROM cx_reminders WHERE status='sent' AND provider_id IS NOT NULL`);
  ok(ids[0].n === 2 * active, 'provider ids recorded for every sent reminder'); }
{ const e = R.reminderEmail('jan1', { base: 'https://x.test', lang: 'fr' });
  ok(e.html.includes('https://x.test/circles/hopes') && e.text.length > 50, 'reminder email renders (with link) in another language'); }
console.log(`\n${pass} checks passed`);
process.exit(0);
