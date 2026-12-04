import crypto from 'node:crypto';
let _q;
export async function db(){
  if(_q) return _q;
  // Preview deployments must never touch the live database. They use the isolated circles-preview-db.
  const isPreview=process.env.VERCEL_ENV==='preview';
  if(isPreview&&!process.env.CIRCLES_PREVIEW_DATABASE_URL) throw new Error('Preview database not configured');
  const url=isPreview?process.env.CIRCLES_PREVIEW_DATABASE_URL:(process.env.DATABASE_URL||process.env.POSTGRES_URL);
  if(url){const {neon}=await import('@neondatabase/serverless');const sql=neon(url);_q=(t,p=[])=>sql.query?sql.query(t,p):sql(t,p);}
  else{const {PGlite}=await import('@electric-sql/pglite');const pg=new PGlite(process.env.PGLITE_DIR||'.pglite');_q=async(t,p=[])=>(await pg.query(t,p)).rows;}
  await schema(_q);return _q;
}
async function schema(q){
  await q(`CREATE TABLE IF NOT EXISTS universities(id SERIAL PRIMARY KEY, slug TEXT UNIQUE NOT NULL, name TEXT NOT NULL, body TEXT, country TEXT NOT NULL, lat REAL NOT NULL, lon REAL NOT NULL, passcode_hash TEXT UNIQUE, active BOOLEAN NOT NULL DEFAULT TRUE, created_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
  await q(`CREATE TABLE IF NOT EXISTS comments(id SERIAL PRIMARY KEY, university_id INT NOT NULL REFERENCES universities(id) ON DELETE CASCADE, body TEXT NOT NULL, name TEXT, role TEXT, status TEXT NOT NULL DEFAULT 'pending', created_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
  await q(`ALTER TABLE comments ADD COLUMN IF NOT EXISTS is_private BOOLEAN NOT NULL DEFAULT FALSE`);
  await q(`ALTER TABLE comments ALTER COLUMN university_id DROP NOT NULL`);
  await q(`ALTER TABLE comments ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'invited'`);
  await q(`ALTER TABLE comments ADD COLUMN IF NOT EXISTS email TEXT`);
  await q(`ALTER TABLE comments ADD COLUMN IF NOT EXISTS country TEXT`);
  await q(`ALTER TABLE comments ADD COLUMN IF NOT EXISTS affiliation_type TEXT`);
  await q(`ALTER TABLE comments ADD COLUMN IF NOT EXISTS affiliation TEXT`);
  await q(`ALTER TABLE universities ADD COLUMN IF NOT EXISTS outreach_status TEXT NOT NULL DEFAULT 'Pilot – invitation pending'`);
  await q(`CREATE TABLE IF NOT EXISTS interest(id SERIAL PRIMARY KEY, org TEXT NOT NULL, country TEXT, email TEXT NOT NULL, message TEXT, status TEXT NOT NULL DEFAULT 'new', created_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
  await q(`CREATE TABLE IF NOT EXISTS contact_messages(id SERIAL PRIMARY KEY, name TEXT, email TEXT, message TEXT NOT NULL, origin TEXT, status TEXT NOT NULL DEFAULT 'new', created_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
  // Existing databases were created with email NOT NULL. Dropping that constraint
  // keeps every stored address. It does not delete or rewrite old rows.
  await q(`ALTER TABLE contact_messages ALTER COLUMN email DROP NOT NULL`);
  await q(`ALTER TABLE contact_messages ADD COLUMN IF NOT EXISTS consent_public BOOLEAN`);
  await q(`ALTER TABLE contact_messages ADD COLUMN IF NOT EXISTS intent TEXT`);
  // publication_permission is a later operator record. The form checkbox does not set it.
  await q(`ALTER TABLE contact_messages ADD COLUMN IF NOT EXISTS publication_permission BOOLEAN NOT NULL DEFAULT FALSE`);
  await q(`ALTER TABLE contact_messages ADD COLUMN IF NOT EXISTS name_preference TEXT`);
  await q(`CREATE TABLE IF NOT EXISTS outreach_log(id SERIAL PRIMARY KEY, ref TEXT UNIQUE NOT NULL, slug TEXT, kind TEXT NOT NULL DEFAULT 'sent', at TIMESTAMPTZ, at_label TEXT, body_name TEXT, address TEXT, outcome TEXT, summary TEXT, published BOOLEAN NOT NULL DEFAULT TRUE, created_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
  await q(`ALTER TABLE comments ADD COLUMN IF NOT EXISTS hold_reason TEXT`);
  await q(`CREATE TABLE IF NOT EXISTS attachments(id SERIAL PRIMARY KEY, comment_id INT REFERENCES comments(id) ON DELETE CASCADE, pathname TEXT UNIQUE NOT NULL, name TEXT NOT NULL, kind TEXT NOT NULL, size INT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
  await q(`CREATE TABLE IF NOT EXISTS hits(k TEXT NOT NULL, ts TIMESTAMPTZ NOT NULL DEFAULT now())`);
  const {ensureModerationSchema}=await import('./moderation.js');
  await ensureModerationSchema(q);
}
const secret=()=>{const s=process.env.SESSION_SECRET;if(!s) throw new Error('SESSION_SECRET missing');return s;};
export const hashPasscode=p=>crypto.createHmac('sha256',secret()+':pc').update(String(p).trim().toUpperCase().replace(/\s+/g,'')).digest('hex');
const WORDS='RIVER OCEAN HARVEST WHEAT RICE BREAD OLIVE CEDAR MAPLE LOTUS SUNRISE HARBOUR GARDEN ORCHARD MEADOW VALLEY SUMMIT LANTERN COMPASS BRIDGE CANDLE SPRING AUTUMN WILLOW BAMBOO SAFFRON MANGO BARLEY MILLET HONEY SALT CLOVER EMBER STAR MOON COMET HORIZON CORAL PEARL AMBER JADE SILVER GOLDEN QUILL ANCHOR SAIL KITE FEATHER ACACIA BANKSIA WATTLE JARRAH KARRI MARRI SWAN PELICAN HERON FALCON DOVE ROBIN WREN KESTREL TIDE DUNE PRAIRIE TUNDRA FOREST GROVE HEARTH TABLE SHARED'.split(' ');
export function newPasscode(word){const w=WORDS[crypto.randomInt(WORDS.length)];return `${String(word).toUpperCase().replace(/[^A-Z]/g,'')}-${w}-${crypto.randomInt(10,100)}`;}
function sign(v){const p=Buffer.from(JSON.stringify(v)).toString('base64url');return p+'.'+crypto.createHmac('sha256',secret()).update(p).digest('base64url');}
function unsign(t){if(!t)return null;const [p,s]=t.split('.');if(!p||!s)return null;const e=crypto.createHmac('sha256',secret()).update(p).digest('base64url');
  if(e.length!==s.length||!crypto.timingSafeEqual(Buffer.from(e),Buffer.from(s)))return null;try{const v=JSON.parse(Buffer.from(p,'base64url'));return v.exp>Date.now()?v:null;}catch{return null;}}
export function cookies(req){return Object.fromEntries((req.headers.cookie||'').split(';').map(c=>c.trim().split('=')).filter(a=>a[0]).map(([k,...v])=>[k,decodeURIComponent(v.join('='))]));}
export function setSession(res,name,val,days){const secure=process.env.VERCEL?'; Secure':'';res.setHeader('Set-Cookie',`${name}=${encodeURIComponent(sign({...val,exp:Date.now()+days*864e5}))}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${days*86400}${secure}`);}
export function clearSession(res,name){res.setHeader('Set-Cookie',`${name}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);}
export const session=(req,name)=>unsign(cookies(req)[name]);
export function send(res,code,obj){res.statusCode=code;res.setHeader('Content-Type','application/json; charset=utf-8');res.setHeader('Cache-Control','no-store');res.end(JSON.stringify(obj));}
export async function body(req){if(req.body&&typeof req.body==='object')return req.body;if(typeof req.body==='string'){try{return JSON.parse(req.body)}catch{return{}}}
  let d='';for await(const c of req){d+=c;if(d.length>120000)break;}try{return JSON.parse(d||'{}')}catch{return{}}}
export function ipKey(req,kind){const ip=String(req.headers['x-forwarded-for']||req.socket?.remoteAddress||'?').split(',')[0].trim();return kind+':'+crypto.createHmac('sha256',secret()).update(ip).digest('hex').slice(0,24);}
export async function limited(q,key,max,minutes){
  await q(`DELETE FROM hits WHERE ts < now() - interval '1 day'`);
  const r=await q(`SELECT count(*)::int n FROM hits WHERE k=$1 AND ts > now() - ($2 || ' minutes')::interval`,[key,String(minutes)]);
  if(r[0].n>=max)return true;await q(`INSERT INTO hits(k) VALUES($1)`,[key]);return false;}
export function clean(s,max,keepLinks=false){s=String(s??'').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g,'');
  if(!keepLinks)s=s.replace(/\b(?:https?:\/\/|ftp:\/\/|www\.)\S+/gi,'[link removed]').replace(/\b[\w-]+(?:\.[\w-]+)*\.(?:com|net|org|info|biz|ru|cn|io|co|xyz|top|ly|me|app|site|online|link|click)(?:\/\S*)?\b/gi,'[link removed]');
  return s.trim().slice(0,max);}
export function isAdmin(req){return !!session(req,'pa_admin')?.admin;}
export function checkAdminPassword(p){const a=Buffer.from(String(process.env.ADMIN_PASSWORD||'')),b=Buffer.from(String(p||''));return a.length>=16&&a.length===b.length&&crypto.timingSafeEqual(a,b);}
