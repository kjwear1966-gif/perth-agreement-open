// PA-17: a person flagged is_test, even with Yes and availability, is never drawn or reminded.
// Real people are seated the same way whether test records are present or not.
// Run: node scripts/test_is_test_exclusion.mjs   (in-memory database, no email, CIRCLES_ENGINE stays off)
import assert from 'node:assert/strict';
process.env.PGLITE_DIR = 'memory://';
process.env.SESSION_SECRET ||= 'test-secret-for-circles-0123456789';
process.env.ADMIN_PASSWORD ||= 'admin-password-for-tests-0123';
process.env.CIRCLES_TEST_MODE = '1';
for (const k of ['DATABASE_URL', 'POSTGRES_URL', 'TURNSTILE_SECRET_KEY', 'RESEND_API_KEY', 'CIRCLES_ENGINE', 'VERCEL_ENV', 'CIRCLES_EMAIL_ALLOWLIST']) delete process.env[k];

const { db } = await import('../lib/core.js');
const { circlesSchema, POLICY } = await import('../lib/circles/schema.js');
const E = await import('../lib/circles/engine.js');
const INV = await import('../lib/circles/invites.js');
const R = await import('../lib/circles/reminders.js');
const T = await import('../lib/circles/time.js');
const { seeded } = await import('../lib/circles/relay.js');
const G = await import('../lib/circles/guard.js');

const q = await db();
await circlesSchema(q);
let pass = 0;
const ok = (c, m) => { assert.ok(c, m); pass++; console.log('PASS ' + m); };

async function person({ email, name, kind = 'individual', org = null, isTest = false, guest = false, availWeek = 1 }) {
  const now = new Date().toISOString();
  const r = await q(`INSERT INTO cx_people(email,name,country,kind,org,email_domain,avail_standing,avail_for_week,in_pool,waiting_since,status,confirmed_at,policy_version,is_test,manage_hash)
    VALUES($1,$2,'AU',$3,$4,'example.invalid',FALSE,$5,TRUE,$6,'active',$6,$7,$8,$9) RETURNING *`,
    [email, name, kind, org, availWeek, now, POLICY, isTest, G.hashToken(G.newToken())]);
  const p = r[0];
  // Weekly confirmation (4 Dec 2026): only people who confirmed for the week are drawn.
  if (availWeek) await q(`INSERT INTO cx_confirm(week_no, person_id, role) VALUES($1,$2,'judge') ON CONFLICT DO NOTHING`, [availWeek, p.id]);
  if (guest) {
    const inv = await INV.mintInvite(q, { name, email });
    await INV.claimInvite(q, inv.id, p.id);
    await q(`UPDATE cx_people SET invited_guest=TRUE, invite_id=$2 WHERE id=$1`, [p.id, inv.id]);
  }
  return (await q(`SELECT * FROM cx_people WHERE id=$1`, [p.id]))[0];
}

async function wipeDraw() {
  for (const t of ['cx_ideas', 'cx_records', 'cx_votes', 'cx_posts', 'cx_members', 'cx_circles', 'cx_weeks', 'cx_mail', 'cx_reminders']) {
    try { await q(`DELETE FROM ${t}`); } catch {}
  }
}
async function wipeAll() {
  await wipeDraw();
  await q(`DELETE FROM cx_invites`);
  await q(`DELETE FROM cx_people`);
}

const now = new Date(+T.weekOpens(1) + 5 * 60e3);
const kinds = ['nation', 'student', 'faith', 'company'];

// --- 1. A test person with Yes and availability is never drawn; real people still are.
await wipeAll();
const realYou = await person({ email: 'real-you@example.org', name: 'Real You', guest: true });
const realInst = [];
for (const k of kinds) realInst.push(await person({ email: `real-${k}@example.org`, name: 'Real ' + k, kind: k, org: 'Org ' + k }));
const testYou = await person({ email: 'test-you@example.org', name: 'Test You', guest: true, isTest: true });
const testInst = await person({ email: 'test-nation@example.org', name: 'Test Nation', kind: 'nation', org: 'Test Org', isTest: true });
ok(testYou.is_test && testYou.status === 'active' && testYou.in_pool && testYou.avail_for_week === 1 && testYou.invited_guest && testYou.confirmed_at,
  'test person is active, in the pool, available for week 1, confirmed, and has a claimed invitation (the Yes)');
ok(realYou.is_test === false && realYou.invited_guest && realInst.every(p => !p.is_test), 'real people are not flagged test');

const d1 = await E.drawWeek(q, 1, { now, base: 'https://preview.test', mail: false, rand: seeded(17) });
ok(d1.invited === 1 && d1.people === 5, `one invited bubble of five real people (invited=${d1.invited}, people=${d1.people}, waiting=${d1.waiting})`);
const seated = await q(`SELECT p.id, p.email, p.is_test, m.seat, c.stream FROM cx_members m JOIN cx_circles c ON c.id=m.circle_id JOIN cx_people p ON p.id=m.person_id WHERE c.week_no=1`);
ok(seated.length === 5 && seated.every(s => !s.is_test), 'no seated member is a test person');
ok(seated.some(s => s.id === realYou.id && s.seat === 'you'), 'the real invited guest took the seat kept for anyone');
ok(!seated.some(s => s.id === testYou.id || s.id === testInst.id), 'the test guest and test institution were not seated');
const waiting = await q(`SELECT p.id FROM cx_people p WHERE p.id=ANY($1::int[]) AND p.in_pool`, [[testYou.id, testInst.id]]);
// After a draw, seated people leave the pool; unseated test people were never in the draw, so they must not appear as "left waiting" of the draw either.
ok(d1.waiting === 0, 'the draw did not leave the test people on the waiting list (waiting=' + d1.waiting + ')');
ok(!(await q(`SELECT 1 FROM cx_members m JOIN cx_circles c ON c.id=m.circle_id WHERE c.week_no=1 AND m.person_id=$1`, [testYou.id])).length,
  'test guest id is absent from week-1 members');

// --- 2. Real people are unaffected: the same real set, same seed, with and without extra test people, seats the same real ids.
await wipeAll();
const realA = [];
realA.push(await person({ email: 'a-you@example.org', name: 'A You', guest: true }));
for (const k of kinds) realA.push(await person({ email: `a-${k}@example.org`, name: 'A ' + k, kind: k, org: 'A ' + k }));
// second everyday person so we can see waiting behaviour is stable
realA.push(await person({ email: 'a-you2@example.org', name: 'A You 2', guest: true }));
const snap = await q(`SELECT id, waiting_since, in_pool, status, avail_standing, avail_for_week FROM cx_people WHERE NOT is_test ORDER BY id`);
const dAlone = await E.drawWeek(q, 1, { now, base: 'https://preview.test', mail: false, rand: seeded(99) });
const aloneIds = (await q(`SELECT m.person_id id FROM cx_members m JOIN cx_circles c ON c.id=m.circle_id WHERE c.week_no=1 ORDER BY m.person_id`)).map(r => r.id);

await wipeDraw();
// Restore real people to their pre-draw eligibility, then add test records and draw again with the same seed.
for (const r of snap) {
  await q(`UPDATE cx_people SET waiting_since=$2, in_pool=$3, status=$4, avail_standing=$5, avail_for_week=$6 WHERE id=$1`,
    [r.id, r.waiting_since, r.in_pool, r.status, r.avail_standing, r.avail_for_week]);
}
for (let i = 0; i < 8; i++) {
  await person({ email: `extra-test-${i}@example.org`, name: 'Extra Test ' + i, kind: i < 4 ? kinds[i] : 'individual', org: i < 4 ? 'T' + i : null, isTest: true, guest: i >= 4 });
}
const dMixed = await E.drawWeek(q, 1, { now, base: 'https://preview.test', mail: false, rand: seeded(99) });
const mixedIds = (await q(`SELECT m.person_id id FROM cx_members m JOIN cx_circles c ON c.id=m.circle_id WHERE c.week_no=1 ORDER BY m.person_id`)).map(r => r.id);
ok(dMixed.invited === dAlone.invited && dMixed.open === dAlone.open && dMixed.people === dAlone.people && dMixed.waiting === dAlone.waiting,
  `real-only and mixed draws have the same counts (alone ${dAlone.invited}/${dAlone.people}/${dAlone.waiting}, mixed ${dMixed.invited}/${dMixed.people}/${dMixed.waiting})`);
ok(JSON.stringify(mixedIds) === JSON.stringify(aloneIds), 'the same real people are seated when test records are added');
ok((await q(`SELECT count(*)::int n FROM cx_members m JOIN cx_people p ON p.id=m.person_id WHERE p.is_test`))[0].n === 0,
  'still no test person seated after the mixed draw');

// --- 3. A population of only test people produces no bubbles.
await wipeAll();
await person({ email: 'only-test@example.org', name: 'Only Test', guest: true, isTest: true });
for (const k of kinds) await person({ email: `only-${k}@example.org`, name: 'Only ' + k, kind: k, org: k, isTest: true });
const dNone = await E.drawWeek(q, 1, { now, base: 'https://preview.test', mail: false, rand: seeded(1) });
ok((dNone.invited || 0) === 0 && (dNone.open || 0) === 0 && (dNone.people || 0) === 0,
  'only test people: no bubbles and nobody seated (invited=' + dNone.invited + ', people=' + dNone.people + ')');
ok((await q(`SELECT count(*)::int n FROM cx_members`))[0].n === 0, 'no member rows when the pool is all test people');

// --- 4. Reminders skip is_test in every mode (including non-production / dry-run).
await wipeAll();
const remReal = await person({ email: 'remind-real@example.org', name: 'Remind Real' });
const remTest = await person({ email: 'remind-test@example.org', name: 'Remind Test', isTest: true, guest: true });
delete process.env.VERCEL_ENV; // not production
const dry = await R.runReminders(q, { kind: 'dec31', base: 'https://x.test', dryRun: true, production: false });
ok(dry.would_send === 1 && dry.sample.every(s => s.includes('re') && s.includes('…')),
  'reminder dry-run (production:false) lists only the real confirmed person, not the test person (would_send=' + dry.would_send + ')');
const dryProd = await R.runReminders(q, { kind: 'dec31', base: 'https://x.test', dryRun: true, production: true });
ok(dryProd.would_send === 1, 'reminder dry-run (production:true) also skips the test person');
const send = [];
const fake = async (url, o) => {
  const b = JSON.parse(o.body);
  b.forEach(m => send.push(m));
  return { ok: true, json: async () => ({ data: b.map((_, i) => ({ id: 'rs_' + i })) }) };
};
process.env.RESEND_API_KEY = 'test-key';
process.env.CIRCLES_EMAIL_ALLOWLIST = 'remind-real@example.org,remind-test@example.org';
const sent = await R.runReminders(q, { kind: 'dec31', base: 'https://x.test', dryRun: false, production: false, fetchImpl: fake });
const toOf = m => String(Array.isArray(m.to) ? m.to[0] : m.to);
ok(sent.sent === 1 && send.length === 1 && toOf(send[0]) === 'remind-real@example.org',
  'a real send skips the test person even when production is false (sent=' + sent.sent + ' queued=' + send.length + ' to=' + (send[0] ? toOf(send[0]) : 'none') + ')');
ok(!send.some(m => toOf(m).includes('remind-test@')), 'the test address was not mailed');

console.log(`\n${pass} checks passed`);
process.exit(0);
