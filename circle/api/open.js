import {db,send,body,clean,ipKey,limited} from '../lib/core.js';
import {POLICY_VERSION, ensureModerationSchema} from '../lib/moderation.js';
const TYPES=['university','college','community group','none'];
export default async function h(req,res){try{if(req.method!=='POST')return send(res,405,{error:'Method not allowed'});
const b=await body(req);if(b.website)return send(res,200,{ok:true});
if(String(b.comment||'').length>2000)return send(res,400,{error:'Please keep your ideas under 2,000 characters.'});
const text=clean(b.comment,2000,true);if(text.length<3)return send(res,400,{error:'Please write your ideas.'});
if(b.consent_publish!==true)return send(res,400,{error:'Please confirm you understand your ideas may appear on the public open record once approved.',field:'consent_publish'});
const email=String(b.email||'').trim().slice(0,160);if(email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return send(res,400,{error:'That email address does not look right. You can leave it blank.'});
const type=TYPES.includes(b.affiliation_type)?b.affiliation_type:null;
const q=await db();await ensureModerationSchema(q);
if(await limited(q,ipKey(req,'comment'),5,60))return send(res,429,{error:'Thank you — you have shared several thoughts already. Please try again in an hour.'});
const aff=clean(b.affiliation,120);
const ins=await q(`INSERT INTO comments(university_id,kind,body,original_body,name,email,country,affiliation_type,affiliation,role,is_private,consent_publish,consent_policy_version,consent_at)
  VALUES(NULL,'open',$1,$1,$2,$3,$4,$5,$6,$7,$8,TRUE,$9,now()) RETURNING id,status`,
 [text,clean(b.name,80)||null,email||null,clean(b.country,80)||null,type,aff||null,aff||null,false,POLICY_VERSION]);
send(res,200,{ok:true,id:ins[0].id,status:ins[0].status||'pending',policy_version:POLICY_VERSION});}catch(e){console.error(e);send(res,500,{error:'Server error'});}}
