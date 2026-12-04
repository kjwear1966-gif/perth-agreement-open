// Concurrent cold starts must never fail the schema setup (23 Nov 2026).
// Starts a throwaway local PostgreSQL (initdb in a temp folder, unix socket only, trust auth), migrates once,
// then runs RUNS rounds of N simultaneous circlesSchema() calls, each on its own connection, and counts errors.
// Also runs simultaneous first-time setups on fresh databases. Run: node scripts/test_schema_concurrency.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { spawnSync, spawn } from 'node:child_process';
for (const k of ['DATABASE_URL', 'POSTGRES_URL', 'VERCEL_ENV', 'CIRCLES_PREVIEW_DATABASE_URL']) delete process.env[k];
const RUNS = parseInt(process.env.SCHEMA_RUNS || '30', 10), N = parseInt(process.env.SCHEMA_N || '12', 10);
const bin = ['/usr/lib/postgresql/17/bin', '/usr/lib/postgresql/16/bin', ...(process.env.PG_BIN ? [process.env.PG_BIN] : [])].find(d => fs.existsSync(path.join(d, 'initdb')));
if (!bin) { console.log('SKIP no local PostgreSQL (set PG_BIN)'); process.exit(0); }
const pg = (await import('pg')).default;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cxpg-')), data = path.join(dir, 'data'), port = 20000 + Math.floor(Math.random() * 20000);
assert.equal(spawnSync(path.join(bin, 'initdb'), ['-D', data, '-U', 'postgres', '--auth=trust', '-E', 'UTF8'], { stdio: 'ignore' }).status, 0, 'initdb');
const srv = spawn(path.join(bin, 'postgres'), ['-D', data, '-k', dir, '-p', String(port), '-c', 'listen_addresses=', '-c', 'max_connections=200', '-c', 'fsync=off'], { stdio: 'ignore' });
const cfg = db => ({ host: dir, port, user: 'postgres', database: db });
for (let i = 0; i < 100; i++) { try { const c = new pg.Client(cfg('postgres')); await c.connect(); await c.end(); break; } catch { await new Promise(r => setTimeout(r, 100)); } }
let pass = 0; const ok = (c, m) => { assert.ok(c, m); pass++; console.log('PASS ' + m); };
const { circlesSchema } = await import('../lib/circles/schema.js');
async function clients(db, n) { const cs = []; for (let i = 0; i < n; i++) { const c = new pg.Client(cfg(db)); c.on('error', () => {}); await c.connect(); cs.push(c); } return cs; }
const qOf = c => async (t, p = []) => (await c.query(t, p)).rows;
async function round(db) {
  const cs = await clients(db, N);
  const res = await Promise.allSettled(cs.map(c => circlesSchema(qOf(c))));
  await Promise.all(cs.map(c => c.end()));
  return res.filter(r => r.status === 'rejected').map(r => String(r.reason?.message || r.reason));
}
try {
  const admin = new pg.Client(cfg('postgres')); admin.on('error', () => {}); await admin.connect();
  await admin.query('CREATE DATABASE cx_migrated');
  const one = new pg.Client(cfg('cx_migrated')); await one.connect(); await circlesSchema(qOf(one)); await one.end();
  let errors = [], clean = 0;
  for (let r = 0; r < RUNS; r++) { const e = await round('cx_migrated'); if (!e.length) clean++; errors.push(...e); }
  if (errors.length) console.log('errors:', [...new Set(errors)].slice(0, 5));
  ok(clean === RUNS && errors.length === 0, `migrated database: ${RUNS}/${RUNS} rounds of ${N} simultaneous cold starts, 0 errors`);
  // first-time setup racing on a fresh database
  let freshErrors = [], freshClean = 0; const FR = Math.min(RUNS, 10);
  for (let r = 0; r < FR; r++) { await admin.query(`CREATE DATABASE cx_fresh_${r}`); const e = await round(`cx_fresh_${r}`); if (!e.length) freshClean++; freshErrors.push(...e); }
  if (freshErrors.length) console.log('fresh errors:', [...new Set(freshErrors)].slice(0, 5));
  ok(freshClean === FR, `fresh database: ${FR}/${FR} rounds of ${N} simultaneous first-time setups, 0 errors`);
  const c = new pg.Client(cfg('cx_migrated')); await c.connect();
  const trg = (await c.query(`SELECT count(*)::int n FROM pg_trigger WHERE tgname='cx_posts_idea_no'`)).rows[0].n;
  const ver = (await c.query(`SELECT obj_description('cx_number_idea()'::regprocedure, 'pg_proc') v`)).rows[0].v;
  ok(trg === 1 && /^cx-idea-/.test(ver || ''), 'the numbering trigger exists once, at its recorded version');
  await c.end(); await admin.end();
} finally {
  srv.kill('SIGINT'); await new Promise(r => srv.once('exit', r)); fs.rmSync(dir, { recursive: true, force: true });
}
console.log(`\n${pass} passed`);
