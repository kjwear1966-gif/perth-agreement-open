// Local look at the one record (in-memory database, nothing sent): node scripts/records-demo.mjs
// Makes three people: one who stepped forward in the founding period (and later wrote in weeks 1 and 3),
// one in Week 7 and one in Week 30, so the light (dawn to gold) and the 33 marks can be seen.
import http from 'http'; import fs from 'fs'; import path from 'path';
process.env.PGLITE_DIR = 'memory://'; process.env.SESSION_SECRET ||= 'local-demo-secret-0123456789abcdef';
delete process.env.DATABASE_URL; delete process.env.POSTGRES_URL; delete process.env.RESEND_API_KEY; delete process.env.CIRCLES_EMBLEM_URL;
const { db } = await import('../lib/core.js'); const { circlesSchema } = await import('../lib/circles/schema.js');
const { handle } = await import('../lib/circles/api.js'); const REC = await import('../lib/circles/records.js'); const T = await import('../lib/circles/time.js');
const q = await db(); await circlesSchema(q);
const person = async (email, name, at) => (await q(`INSERT INTO cx_people(email,name,country,policy_version,status,confirmed_at) VALUES($1,$2,'AU','demo','active',$3) RETURNING *`, [email, name, at]))[0];
const p = await person('demo@example.invalid', process.env.DEMO_NAME || 'Demo Person', '2026-11-18T06:30:00Z');
const f = await REC.ensureFounding(q, p);
for (const wk of [1, 3]) {
  const c = (await q(`INSERT INTO cx_circles(week_no,code,status,opens_at,fades_at,faded_at) VALUES($1,$2,'faded',$3,$4,$4) RETURNING *`, [wk, 'DEMO0' + wk, T.weekOpens(wk).toISOString(), T.weekFades(wk).toISOString()]))[0];
  const m = (await q(`INSERT INTO cx_members(circle_id,person_id,token_hash,posts) VALUES($1,$2,$3,1) RETURNING *`, [c.id, p.id, 'demo-' + wk]))[0];
  await q(`INSERT INTO cx_posts(circle_id,member_id,body) VALUES($1,$2,'A first thought.')`, [c.id, m.id]);
}
const w7 = await REC.ensureFounding(q, await person('w7@example.invalid', process.env.DEMO_NAME7 || 'Amara Okafor', '2027-02-12T03:15:00Z'));
const w30 = await REC.ensureFounding(q, await person('w30@example.invalid', process.env.DEMO_NAME30 || 'Lucía Fernández', '2027-07-23T10:40:00Z'));
await REC.bundleWeek(q, 1, { now: new Date('2027-01-08T01:05:00Z') });
// The founding email as it would arrive (the inline swan is shown from the local file).
const fe = REC.foundingEmail(f.rec, { recordLink: `https://tpa-circles-preview.vercel.app/circles/record/${f.token}`, manageLink: 'https://tpa-circles-preview.vercel.app/circles/manage?t=demo', nextDraw: T.weekOpens(1) });
const port = process.env.PORT || 3200;
http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname === '/email.html') { res.setHeader('Content-Type', 'text/html; charset=utf-8'); return res.end(fe.html.replace('cid:tpa-swan', '/circles-assets/swan-emblem-mail.png')); }
  if (u.pathname === '/circles' || u.pathname.startsWith('/circles/')) { u.searchParams.set('path', u.pathname.replace(/^\/circles\/?/, '')); req.url = '/api/circles?' + u.searchParams.toString(); return handle(req, res); }
  const fp = path.join('public', u.pathname);
  if (!fs.existsSync(fp) || fs.statSync(fp).isDirectory()) { res.statusCode = 404; return res.end('nf'); }
  res.setHeader('Content-Type', { '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2', '.js': 'text/javascript' }[path.extname(fp)] || 'application/octet-stream'); res.end(fs.readFileSync(fp));
}).listen(port, () => console.log(JSON.stringify({ port, founding: `/circles/record/${f.token}`, week7: `/circles/record/${w7.token}`, week30: `/circles/record/${w30.token}`, verify: `/circles/verify/${f.rec.no}`, email: '/email.html' })));
