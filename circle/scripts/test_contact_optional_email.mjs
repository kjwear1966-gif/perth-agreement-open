/**
 * Isolated Contact tests. No production database and no outbound mail.
 * Uses a temporary PGlite directory when DATABASE_URL is absent.
 */
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {readFileSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

delete process.env.DATABASE_URL;
delete process.env.POSTGRES_URL;
process.env.SESSION_SECRET = 'optional-email-test-secret-32chars';
process.env.PGLITE_DIR = mkdtempSync(path.join(tmpdir(), 'pa-contact-'));

const {db} = await import('../lib/core.js');
const {handleContact} = await import('../api/contact.js');
const {CONTACT_REPLY_ADDRESS_RETENTION} = await import('../lib/contact_retention.js');

let failed = 0;
function check(name, cond){
  if(!cond){ console.log('FAIL', name); failed++; }
  else console.log('PASS', name);
}
function req(body){
  return {method:'POST', headers:{origin:'https://theperthagreement.com'}, body, socket:{remoteAddress:'127.0.0.1'}};
}
function response(){
  return {statusCode:0, headers:{}, raw:'', setHeader(k,v){this.headers[k]=v}, end(s){this.raw=s==null?'':String(s); try{this.json=JSON.parse(this.raw)}catch{this.json=null}}};
}
async function post(q, body){
  const res = response();
  await handleContact(req(body), res, {q, limited: async()=>false});
  return res;
}

const q = await db();
await q(`INSERT INTO contact_messages(name,email,message) VALUES($1,$2,$3)`, ['Kept','kept@example.com','An older message that must stay.']);
await q(`ALTER TABLE contact_messages ALTER COLUMN email DROP NOT NULL`);
const kept = await q(`SELECT id,email,message FROM contact_messages WHERE email=$1`, ['kept@example.com']);
check('existing address survives the nullable migration', kept.length===1 && kept[0].email==='kept@example.com');

const base = {message:'A short note for the record.', consent:true, intent:'held_until_permission'};
const omitted = await post(q, {...base});
check('omitted email is accepted', omitted.statusCode===200 && omitted.json.received===true && omitted.json.reply_possible===false);
const blank = await post(q, {...base, email:''});
check('empty email is accepted', blank.statusCode===200 && blank.json.received===true && blank.json.reply_possible===false);
const spaces = await post(q, {...base, email:' \n\t '});
check('whitespace email is accepted', spaces.statusCode===200 && spaces.json.received===true && spaces.json.reply_possible===false);
const valid = await post(q, {...base, email:' person@example.com ', name:'Ada', publication_permission:true, consent_publish:true});
check('valid email is accepted without echoing it', valid.statusCode===200 && valid.json.received===true && valid.json.reply_possible===true && !valid.raw.includes('person@example.com'));
const bad = await post(q, {...base, email:'not-an-email'});
check('invalid email is rejected', bad.statusCode===400 && bad.json.field==='email' && bad.json.received!==true);
const noConsent = await post(q, {message:'Hello there', email:'person@example.com'});
check('acknowledgement still required', noConsent.statusCode===400 && noConsent.json.field==='consent');
const honey = await post(q, {...base, website:'http://spam.example', email:'person@example.com'});
check('honeypot does not report a stored receipt flag wait', honey.statusCode===200 && honey.json.received===true);

const rows = await q(`SELECT email, publication_permission, intent, consent_public FROM contact_messages WHERE message=$1 ORDER BY id`, [base.message]);
check('blank addresses are stored as null', rows.filter(r=>r.email==null).length===3);
check('no stand-in address was stored', rows.every(r=>r.email==null || r.email==='person@example.com'));
check('valid address stored once', rows.filter(r=>r.email==='person@example.com').length===1);
check('publication permission stays false', rows.every(r=>r.publication_permission===false && r.intent==='held_until_permission' && r.consent_public===false));
const honeypotRows = await q(`SELECT count(*)::int n FROM contact_messages WHERE message LIKE '%spam%' OR email=$1`, ['person@example.com']);
check('honeypot did not add another row', honeypotRows[0].n===1);
const keptAfter = await q(`SELECT email,message FROM contact_messages WHERE id=$1`, [kept[0].id]);
check('older email row was not rewritten', keptAfter[0].email==='kept@example.com' && keptAfter[0].message==='An older message that must stay.');

const reviewNamed = await post(q, {message:'Please consider publishing this note.', name:'Ada', email:'ada-pub@example.com', publish_choice:'review'});
check('review choice is accepted', reviewNamed.statusCode===200 && reviewNamed.json.received===true);
const reviewAnon = await post(q, {message:'An anonymous note offered for review.', publish_choice:'review'});
check('review without name is accepted', reviewAnon.statusCode===200 && reviewAnon.json.received===true);
const explicitPrivate = await post(q, {message:'A private note after the new form.', publish_choice:'private', publication_permission:true});
check('explicit private is accepted', explicitPrivate.statusCode===200 && explicitPrivate.json.received===true);
const pubRows = await q(`SELECT name,email,message,publication_permission,name_preference,intent FROM contact_messages WHERE message IN ($1,$2,$3) ORDER BY id`, ['Please consider publishing this note.','An anonymous note offered for review.','A private note after the new form.']);
const byMsg = Object.fromEntries(pubRows.map(r=>[r.message,r]));
check('review with name stores permission and include_name', byMsg['Please consider publishing this note.'].publication_permission===true && byMsg['Please consider publishing this note.'].name_preference==='include_name' && byMsg['Please consider publishing this note.'].intent==='public_contribution' && byMsg['Please consider publishing this note.'].name==='Ada');
check('review without name stores anonymous', byMsg['An anonymous note offered for review.'].publication_permission===true && byMsg['An anonymous note offered for review.'].name_preference==='anonymous');
check('explicit private stores no permission', byMsg['A private note after the new form.'].publication_permission===false && byMsg['A private note after the new form.'].name_preference==null && byMsg['A private note after the new form.'].intent==='held_until_permission');
check('older email row still untouched after new choices', (await q(`SELECT email,message,publication_permission FROM contact_messages WHERE id=$1`, [kept[0].id]))[0].email==='kept@example.com');


const list = await q(`SELECT id,name,message,origin,status,created_at,consent_public,intent,publication_permission,name_preference,(email IS NOT NULL AND length(btrim(email))>0) AS has_reply_address FROM contact_messages ORDER BY id`);
check('list query has no email column', list.every(r=>!Object.prototype.hasOwnProperty.call(r,'email')));
check('list shows whether a reply address exists', list.some(r=>r.has_reply_address===true) && list.some(r=>r.has_reply_address===false));

const logs = [];
const orig = console.error;
console.error = (...a)=>logs.push(a.map(x=>String(x)).join(' '));
const broken = async (sql)=>{ if(String(sql).includes('INSERT INTO contact_messages')) throw new Error('insert failed for person@example.com'); return []; };
const down = await post(broken, {...base, email:'person@example.com'});
console.error = orig;
check('database error is not a receipt', down.statusCode===500 && down.json.received!==true && !down.raw.includes('person@example.com'));
check('failure log redacts the address', logs.length>0 && !logs.join('\n').includes('person@example.com') && logs.join('\n').includes('[email]'));

const here = path.dirname(fileURLToPath(import.meta.url));
const admin = readFileSync(path.join(here, '../api/admin.js'), 'utf8');
const contact = readFileSync(path.join(here, '../api/contact.js'), 'utf8');
check('admin list does not select every contact column', !admin.includes('SELECT * FROM contact_messages'));
check('reply address is a separate admin action', admin.includes("case 'msg_reply_address'"));
check('retention is not enforced and makes no public promise', CONTACT_REPLY_ADDRESS_RETENTION.enforced===false && CONTACT_REPLY_ADDRESS_RETENTION.public_promise===false && CONTACT_REPLY_ADDRESS_RETENTION.recommended_days===90);
check('contact save does not delete old rows', !contact.includes('DELETE FROM contact_messages'));
const publicApis = ['open.js','comment.js','interest.js','enter.js'].map(n=>readFileSync(path.join(here,'../api',n),'utf8')).join('\n');
check('other public handlers do not read contact messages', !publicApis.includes('contact_messages'));

process.exit(failed?1:0);
