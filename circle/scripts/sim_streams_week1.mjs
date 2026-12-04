// Simulated week-1 draw with invited guests and open bubbles, on TEST data only.
//   node scripts/sim_streams_week1.mjs --target local|preview [--base URL] [--scale K] [--seed-only]
// --scale multiplies the 634-person mix (e.g. --scale 5 = 3,170 people). --seed-only leaves the draw to the
// deployed preview (admin test-tick), so it can be timed inside Vercel.
// preview uses CIRCLES_PREVIEW_DATABASE_URL (the isolated preview database) and refuses to run if any
// non-test person is present. Never production. Sends no email (mail:false; fake .invalid addresses).
import fs from 'node:fs';
import path from 'node:path';
const args = process.argv.slice(2);
const opt = k => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : undefined; };
const target = opt('target');
if (!['local', 'preview'].includes(target)) { console.error('--target local|preview'); process.exit(2); }
delete process.env.RESEND_API_KEY; delete process.env.CIRCLES_ENGINE;
if (target === 'preview') { if (!process.env.CIRCLES_PREVIEW_DATABASE_URL) { console.error('CIRCLES_PREVIEW_DATABASE_URL missing'); process.exit(2); } process.env.VERCEL_ENV = 'preview'; delete process.env.DATABASE_URL; }
else { process.env.PGLITE_DIR ||= 'memory://'; delete process.env.DATABASE_URL; delete process.env.POSTGRES_URL; }
if (!process.env.SESSION_SECRET) { console.error('SESSION_SECRET missing'); process.exit(2); }
const { db } = await import('../lib/core.js');
const { circlesSchema, POLICY } = await import('../lib/circles/schema.js');
const E = await import('../lib/circles/engine.js');
const INV = await import('../lib/circles/invites.js');
const T = await import('../lib/circles/time.js');
const { seeded } = await import('../lib/circles/relay.js');
const q = await db(); await circlesSchema(q);

const real = (await q(`SELECT count(*)::int n FROM cx_people WHERE NOT is_test`))[0].n;
if (real) { console.error(`refusing: ${real} non-test people in this database`); process.exit(3); }
for (const t of ['cx_hearings', 'cx_cards', 'cx_ideas', 'cx_records', 'cx_stamps', 'cx_votes', 'cx_reports', 'cx_posts', 'cx_members', 'cx_themes', 'cx_circles', 'cx_weeks', 'cx_mail', 'cx_events', 'cx_invites', 'cx_people']) {
  try { await q(`DELETE FROM ${t}`); } catch {}
}
const COUNTRIES = ['AU', 'BR', 'IN', 'KE', 'NG', 'DE', 'JP', 'MX', 'ID', 'EG', 'GB', 'CA', 'PH', 'ZA', 'FR', 'TZ', 'PK', 'CO', 'GH', 'NZ', 'US', 'CN', 'AR', 'VN', 'BD'];
const SCALE = Math.max(1, parseFloat(opt('scale') || '1'));
const MIX = [['student', 50], ['university', 45], ['company', 40], ['faith', 25], ['nation', 20], ['other', 3]].map(([k, n]) => [k, Math.round(n * SCALE)]); // 183 institutions at scale 1
const N_GUESTS = Math.round(30 * SCALE), N_OTHERS = Math.round(420 * SCALE);
let k = 0; const rows = [];
for (const [kind, n] of MIX) for (let i = 0; i < n; i++) rows.push({ kind, org: `${kind[0].toUpperCase()}${kind.slice(1)} body ${i + 1}` });
for (let i = 0; i < N_GUESTS + 1 + N_OTHERS; i++) rows.push({ kind: 'individual', org: null });
const ids = [];
for (let s = 0; s < rows.length; s += 100) {
  const chunk = rows.slice(s, s + 100), vals = [], params = [];
  chunk.forEach((r, j) => {
    k++;
    const b = params.length;
    params.push(`sim-${k}@example.invalid`, `Sim ${k}`, COUNTRIES[(k * 7) % COUNTRIES.length], r.kind, r.org, POLICY);
    vals.push(`($${b + 1},$${b + 2},$${b + 3},$${b + 4},$${b + 5},'example.invalid',TRUE,TRUE,now(),'active',now(),$${b + 6},FALSE)`);
  });
  const got = await q(`INSERT INTO cx_people(email,name,country,kind,org,email_domain,avail_standing,in_pool,waiting_since,status,confirmed_at,policy_version,is_test) VALUES ${vals.join(',')} RETURNING id, kind`, params);
  ids.push(...got);
}
const indiv = ids.filter(r => r.kind === 'individual').map(r => r.id);
const guests = indiv.slice(0, N_GUESTS), revoked = indiv[N_GUESTS];
for (const pid of [...guests, revoked]) {
  const m = await INV.mintInvite(q, { name: 'Sim guest ' + pid, note: 'simulation' });
  await q(`UPDATE cx_people SET invite_id=$2 WHERE id=$1`, [pid, m.id]);
  await INV.claimInvite(q, m.id, pid);
  if (pid === revoked) await INV.revokeInvite(q, m.id);
}
// One unclaimed demo invitation, so the invitation page can be seen on the preview.
const base = opt('base') || 'https://preview.local';
const demo = await INV.mintInvite(q, { name: 'Demo Guest', note: 'preview demo link' });
const outDir = path.resolve('../private/invites'); fs.mkdirSync(outDir, { recursive: true, mode: 0o700 });
const out = path.join(outDir, `demo-invite-${target}.txt`);
fs.writeFileSync(out, INV.inviteLink(base, demo.token) + '\n', { mode: 0o600 });

if (args.includes('--seed-only')) { console.log(JSON.stringify({ target, seeded: rows.length, institutions: rows.length - N_GUESTS - 1 - N_OTHERS, guests: N_GUESTS, others: N_OTHERS, demo_invite_file: out })); process.exit(0); }
const now = new Date(+T.weekOpens(1) + 5 * 60e3);
const t0 = Date.now();
const d = await E.drawWeek(q, 1, { now, base, mail: false, rand: seeded(2027) });
await q(`UPDATE cx_people SET is_test=TRUE WHERE email LIKE 'sim-%@example.invalid'`);
const youSeats = await q(`SELECT count(*)::int n, count(*) FILTER (WHERE p.invited_guest)::int g FROM cx_members m JOIN cx_circles c ON c.id=m.circle_id JOIN cx_people p ON p.id=m.person_id WHERE c.week_no=1 AND m.seat='you'`);
const dup = (await q(`SELECT count(*)::int n FROM (SELECT m.person_id FROM cx_members m JOIN cx_circles c ON c.id=m.circle_id WHERE c.week_no=1 GROUP BY m.person_id HAVING count(*)>1) x`))[0].n;
const sent = (await q(`SELECT count(*)::int n FROM cx_mail WHERE status='sent'`))[0].n;
const fades = await q(`SELECT stream, min(fades_at) f FROM cx_circles WHERE week_no=1 GROUP BY stream`);
console.log(JSON.stringify({
  target, pool: { institutions: rows.length - (N_GUESTS + 1 + N_OTHERS), guests: N_GUESTS, revoked_guest: 1, other_individuals: N_OTHERS },
  draw: { invited_bubbles: d.invited, open_bubbles: d.open, people_seated: d.people, waiting: d.waiting, stats: d.stats },
  seats_kept_for_anyone: youSeats[0], people_in_two_bubbles: dup, emails_sent: sent,
  fades: Object.fromEntries(fades.map(f => [f.stream, T.awst(f.f)])), demo_invite_file: out, ms: Date.now() - t0
}, null, 1));
process.exit(0);
