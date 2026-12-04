import {db,send,session,body,clean,ipKey,limited} from '../lib/core.js';
import {checkUpload,MAXFILES} from '../lib/files.js';
import {POLICY_VERSION, ensureModerationSchema} from '../lib/moderation.js';
const LIM=20000;
export default async function h(req,res){try{if(req.method!=='POST')return send(res,405,{error:'Method not allowed'});
const s=session(req,'pa_uni');if(!s)return send(res,401,{error:'Please enter your passcode.'});
const b=await body(req);if(b.website)return send(res,200,{ok:true});
if(String(b.comment||'').length>LIM)return send(res,400,{error:'Please keep your ideas under 20,000 characters.'});
const text=clean(b.comment,LIM,true);if(text.length<3)return send(res,400,{error:'Please write your ideas.'});
if(b.consent_publish!==true)return send(res,400,{error:'Please confirm you understand your ideas may appear on the public open record once approved.',field:'consent_publish'});
const files=Array.isArray(b.files)?b.files:[];if(files.length>MAXFILES)return send(res,400,{error:'You can attach up to 3 files.'});
const q=await db();await ensureModerationSchema(q);
if(await limited(q,ipKey(req,'comment'),5,60))return send(res,429,{error:'Thank you — you have shared several thoughts already. Please try again in an hour.'});
const u=await q(`SELECT id FROM universities WHERE id=$1 AND active`,[s.u]);if(!u.length)return send(res,401,{error:'This passcode is no longer active.'});
const ok=[];for(const f of files){try{ok.push(await checkUpload(f&&f.pathname,f&&f.name));}catch(e){return send(res,400,{error:e.message});}}
const r=await q(`INSERT INTO comments(university_id,body,original_body,name,role,is_private,consent_publish,consent_policy_version,consent_at)
  VALUES($1,$2,$2,$3,$4,$5,TRUE,$6,now()) RETURNING id,status`,
  [s.u,text,clean(b.name,80)||null,clean(b.role,80)||null,false,POLICY_VERSION]);
for(const f of ok)await q(`INSERT INTO attachments(comment_id,pathname,name,kind,size) VALUES($1,$2,$3,$4,$5)`,[r[0].id,f.pathname,f.name,f.kind,f.size]);
send(res,200,{ok:true,id:r[0].id,status:r[0].status||'pending',files:ok.length,policy_version:POLICY_VERSION});}catch(e){console.error(e);send(res,500,{error:'Server error'});}}
