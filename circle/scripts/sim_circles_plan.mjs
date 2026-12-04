// 2–3 week mail-off simulation of the decided Circles plan, in an isolated in-memory database.
// Run from circle-preview: PGLITE_DIR=memory:// SESSION_SECRET=test-secret-xxxxxxxxxxxxxxxx node scripts/sim_circles_plan.mjs
import process from 'node:process';
process.env.PGLITE_DIR = 'memory://';
process.env.SESSION_SECRET ||= 'test-secret-for-circles-0123456789';
process.env.CIRCLES_TEST_MODE = '1';
delete process.env.DATABASE_URL; delete process.env.POSTGRES_URL; delete process.env.TURNSTILE_SECRET_KEY; delete process.env.RESEND_API_KEY; delete process.env.CIRCLES_ENGINE;

const { db } = await import('../lib/core.js');
const { circlesSchema } = await import('../lib/circles/schema.js');
const E = await import('../lib/circles/engine.js');
const S = await import('../lib/circles/simulate.js');
const q = await db();
await circlesSchema(q);

const seedAt = new Date('2026-12-01T00:00:00Z');
await S.seedPeople(q, 65, { now: seedAt, mix: S.MIX_SIM, standing: true });
const kinds = await q(`SELECT kind, count(*)::int n FROM cx_people GROUP BY kind ORDER BY kind`);
console.log('Seeded', kinds.map(k => `${k.kind}:${k.n}`).join(', '));

// Stagger everyday waiting times so the queue order is visible.
const you = await q(`SELECT id FROM cx_people WHERE kind='individual' ORDER BY id`);
for (const [i, p] of you.entries()) {
  const at = new Date(Date.UTC(2026, 5, 1 + i, 0, 0, 0));
  await q(`UPDATE cx_people SET waiting_since=$2 WHERE id=$1`, [p.id, at.toISOString()]);
}

function iso(weekOpen) { return weekOpen; }
const weeks = [
  { n: 1, open: new Date('2027-01-01T01:05:00Z'), mid: new Date('2027-01-04T01:05:00Z'), close: new Date('2027-01-07T01:05:00Z') },
  { n: 2, open: new Date('2027-01-08T01:05:00Z'), mid: new Date('2027-01-11T01:05:00Z'), close: new Date('2027-01-14T01:05:00Z') },
  { n: 3, open: new Date('2027-01-15T01:05:00Z') }
];

const report = [];
for (const [i, w] of weeks.entries()) {
  if (i > 0) {
    // Previous week already faded by this open tick (finalize then draw).
  }
  if (i === 0) {
    const early = await E.tick(q, { now: new Date('2026-12-30T01:00:00Z'), base: 'https://preview.test', mail: false });
    if (early.draw) throw new Error('unexpected early draw');
  }
  const t = await E.tick(q, { now: w.open, base: 'https://preview.test', mail: false });
  const circles = await q(`SELECT c.id, c.code, c.week_no, c.mix,
      (SELECT json_agg(json_build_object('seat', m.seat, 'kind', p.kind, 'name', p.name, 'org', p.org) ORDER BY m.id)
       FROM cx_members m JOIN cx_people p ON p.id=m.person_id WHERE m.circle_id=c.id) members
    FROM cx_circles c WHERE c.week_no=$1 ORDER BY c.id`, [w.n]);
  const waiting = await q(`SELECT kind, count(*)::int n FROM cx_people p
    WHERE p.status='active' AND (p.avail_standing OR p.avail_for_week=$1)
      AND NOT EXISTS (SELECT 1 FROM cx_members m JOIN cx_circles c ON c.id=m.circle_id WHERE m.person_id=p.id AND c.week_no=$1)
    GROUP BY kind ORDER BY kind`, [w.n]);
  const carriesIn = await q(`SELECT i.id, i.body, i.from_week, i.from_circle_id, i.to_circle_id, i.support_count
    FROM cx_ideas i WHERE i.to_week=$1 ORDER BY i.id`, [w.n]);
  const row = {
    week: w.n,
    draw: t.draw,
    finalizePrev: t.finalize,
    circles: circles.map(c => ({
      id: c.id, code: c.code,
      seats: (c.members || []).map(m => `${m.seat}:${m.kind}${m.org ? '(' + m.org + ')' : ''}`),
      everyday: (c.members || []).filter(m => m.kind === 'individual').length
    })),
    waiting,
    carriedIntoThisWeek: carriesIn.map(x => ({ id: x.id, from_week: x.from_week, from: x.from_circle_id, to: x.to_circle_id, support: x.support_count, body: String(x.body).slice(0, 80) }))
  };
  report.push(row);
  if (!w.mid) break;
  await S.simulate(q, { stage: 'converse', now: new Date(+w.open + 864e5) });
  await E.tick(q, { now: w.mid, base: 'https://preview.test', mail: false });
  await S.simulate(q, { stage: 'reflect', now: new Date(+w.close - 864e5) });
  await E.tick(q, { now: w.close, base: 'https://preview.test', mail: false });
}

const ideas = await q(`SELECT from_week, status, count(*)::int n, avg(support_count)::numeric(4,2) avg_support
  FROM cx_ideas GROUP BY from_week, status ORDER BY from_week, status`);
const forwarded = await q(`SELECT from_week, support_count, left(body,100) body FROM cx_ideas WHERE status='forwarded' ORDER BY from_week, id`);
const carried = await q(`SELECT from_week, to_week, support_count, left(body,100) body FROM cx_ideas WHERE status='carried' ORDER BY from_week, id`);
const kept = await q(`SELECT from_week, count(*)::int n FROM cx_ideas WHERE status='kept' GROUP BY from_week ORDER BY from_week`);
const mail = await q(`SELECT count(*)::int n FROM cx_mail`);

const out = { report, ideas, forwarded, carried, kept, mailLogged: mail[0].n };
console.log(JSON.stringify(out, null, 2));
const bad = report.flatMap(w => w.circles.filter(c => c.everyday !== 1 || c.seats.length !== 5));
if (bad.length) {
  console.error('COMPOSITION FAILURE', bad);
  process.exit(1);
}
console.error(`\nSIM OK: ${report.length} weeks, ${report.map(w => `W${w.week}:${w.circles.length} circles`).join(', ')}, forwarded=${forwarded.length}, carried=${carried.length}, mail rows=${mail[0].n} (mail off, none sent)`);
process.exit(0);
