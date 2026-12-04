import {dropFiles} from '../lib/files.js';
import {approve, hold, escalate, softHide, releaseToPending, ensureModerationSchema, POLICY_VERSION, daySummary} from '../lib/moderation.js';
import {db,send,body,isAdmin,checkAdminPassword,setSession,clearSession,ipKey,limited,hashPasscode,newPasscode,clean} from '../lib/core.js';
import {contactPublicationAllowed, recordContactPermission} from '../lib/contact_publication.js';
export default async function h(req,res){try{const q=await db();const b=req.method==='POST'?await body(req):{};
if(b.op==='login'){if(await limited(q,ipKey(req,'admin'),8,15))return send(res,429,{error:'Too many attempts. Wait 15 minutes.'});
  if(!checkAdminPassword(b.password))return send(res,401,{error:'Wrong password.'});setSession(res,'pa_admin',{admin:1},7);return send(res,200,{ok:true});}
if(b.op==='logout'){clearSession(res,'pa_admin');return send(res,200,{ok:true});}
if(!isAdmin(req))return send(res,401,{error:'Login required.'});
if(b.op==='sweep'){const {list,del}=await import('@vercel/blob');const hrs=b.hours===undefined?24:Math.max(0,Number(b.hours)||0),cut=Date.now()-hrs*3600e3;
  const known=new Set((await q(`SELECT pathname FROM attachments`)).map(x=>x.pathname));let cursor,seen=0;const orphan=[];
  do{const r=await list({prefix:'p/',cursor,limit:1000});seen+=r.blobs.length;for(const x of r.blobs)if(!known.has(x.pathname)&&new Date(x.uploadedAt).getTime()<cut)orphan.push(x.pathname);cursor=r.hasMore?r.cursor:undefined;}while(cursor);
  if(!b.dry&&orphan.length)await del(orphan);return send(res,200,{ok:true,blobs:seen,linked:known.size,orphans:orphan.length,deleted:b.dry?0:orphan.length,older_than_hours:hrs});}
if(req.method==='GET'){const u=await q(`SELECT u.id,u.slug,u.name,u.body,u.country,u.lat,u.lon,u.active,u.outreach_status,(u.passcode_hash IS NOT NULL) has_passcode,(SELECT count(*)::int FROM comments c WHERE c.university_id=u.id AND c.status='approved') approved FROM universities u ORDER BY u.country,u.name`);
  const c=await q(`SELECT c.*,u.name uname FROM comments c LEFT JOIN universities u ON u.id=c.university_id ORDER BY (c.status='pending') DESC,c.created_at DESC`);const fa=await q(`SELECT id,comment_id,name,kind,size,pathname FROM attachments ORDER BY id`);for(const x of c)x.files=fa.filter(f=>f.comment_id===x.id).map(({pathname,...f})=>f);const i=await q(`SELECT * FROM interest ORDER BY created_at DESC`);const m=await q(`SELECT id,name,message,origin,status,created_at,consent_public,intent,publication_permission,name_preference,(email IS NOT NULL AND length(btrim(email))>0) AS has_reply_address FROM contact_messages ORDER BY created_at DESC`);return send(res,200,{universities:u,comments:c,interest:i,messages:m});}
const id=parseInt(b.id,10);
switch(b.op){
case 'approve':case 'hide':case 'hold':case 'escalate':case 'pending':case 'release':{
  await ensureModerationSchema(q);
  const actor='admin';
  const request_id=b.request_id?String(b.request_id).slice(0,80):null;
  let r;
  if(b.op==='approve') r=await approve(q,{id,actor,request_id,meta:{via:'admin'}});
  else if(b.op==='hold') r=await hold(q,{id,actor,reason:b.reason,note:b.note,request_id,meta:{via:'admin'}});
  else if(b.op==='escalate') r=await escalate(q,{id,actor,reason:b.reason||'uncertain',note:b.note,request_id,meta:{via:'admin'}});
  else if(b.op==='release'||b.op==='pending') r=await releaseToPending(q,{id,actor,request_id,meta:{via:'admin',op:b.op}});
  else if(b.op==='hide') r=await softHide(q,{id,actor,reason:b.reason,note:b.note,request_id,meta:{via:'admin',legacy_hide:true}});
  if(!r.ok) return send(res, r.code==='not_found'?404:409, {error:r.error,code:r.code,from:r.from,to:r.to});
  return send(res,200,{ok:true,noop:!!r.noop,id:r.id,from:r.from,to:r.to,event_id:r.event_id,duplicate_event:!!r.duplicate_event,files_deleted:0,policy_version:POLICY_VERSION});
}
case 'day_summary':{
  await ensureModerationSchema(q);
  const d=await daySummary(q, b.day||new Date().toLocaleString('en-CA',{timeZone:'Australia/Perth'}).slice(0,10));
  return send(res, d.ok?200:400, d);
}
case 'delete':await dropFiles(q,id);await q(`DELETE FROM comments WHERE id=$1`,[id]);return send(res,200,{ok:true});
case 'disable':case 'enable':await q(`UPDATE universities SET active=$1 WHERE id=$2`,[b.op==='enable',id]);return send(res,200,{ok:true});
case 'reissue':{const u=await q(`SELECT slug,name FROM universities WHERE id=$1`,[id]);if(!u.length)return send(res,404,{error:'Not found'});
  const pc=newPasscode(b.word||u[0].slug);await q(`UPDATE universities SET passcode_hash=$1 WHERE id=$2`,[hashPasscode(pc),id]);return send(res,200,{ok:true,passcode:pc});}
case 'add':{const name=clean(b.name,120),country=clean(b.country,80),lat=Number(b.lat),lon=Number(b.lon);
  if(!name||!country||!isFinite(lat)||!isFinite(lon)||Math.abs(lat)>90||Math.abs(lon)>180)return send(res,400,{error:'Name, country, latitude and longitude are required.'});
  const slug=(clean(b.slug,40)||name).toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');const pc=newPasscode(b.word||slug.split('-')[0]);
  await q(`INSERT INTO universities(slug,name,body,country,lat,lon,passcode_hash) VALUES($1,$2,$3,$4,$5,$6,$7)`,[slug,name,clean(b.body,120)||null,country,lat,lon,hashPasscode(pc)]);return send(res,200,{ok:true,passcode:pc});}
case 'msg_delete':await q(`DELETE FROM contact_messages WHERE id=$1`,[id]);return send(res,200,{ok:true});
case 'msg_reply_address':{
  const rows=await q(`SELECT email FROM contact_messages WHERE id=$1`,[id]);
  if(!rows.length) return send(res,404,{error:'Not found'});
  return send(res,200,{ok:true,email:rows[0].email||null});
}
case 'msg_record_permission':{
  const decision=recordContactPermission({publication_permission:true, name_preference:b.name_preference});
  if(!decision.ok) return send(res,400,{error:decision.error});
  const saved=await q(`UPDATE contact_messages SET publication_permission=$1, name_preference=$2 WHERE id=$3 RETURNING id, publication_permission, name_preference`,[true,decision.name_preference,id]);
  if(!saved.length) return send(res,404,{error:'Not found'});
  return send(res,200,{ok:true, published:false, publication_permission:true, name_preference:decision.name_preference});
}
case 'msg_status':{
  const status=clean(b.status,20)||'new';
  if(status==='published'||status==='public'){
    const rows=await q(`SELECT publication_permission, name_preference FROM contact_messages WHERE id=$1`,[id]);
    if(!rows.length) return send(res,404,{error:'Not found'});
    if(!contactPublicationAllowed(rows[0])) return send(res,409,{error:'Record affirmative permission and whether the name may appear before publication.', code:'permission_required'});
  }
  await q(`UPDATE contact_messages SET status=$1 WHERE id=$2`,[status,id]);
  return send(res,200,{ok:true});
}
case 'interest_delete':await q(`DELETE FROM interest WHERE id=$1`,[id]);return send(res,200,{ok:true});
case 'interest_status':await q(`UPDATE interest SET status=$1 WHERE id=$2`,[clean(b.status,20)||'new',id]);return send(res,200,{ok:true});
case 'outreach':{const st=['Not yet invited','Pilot – invitation pending','Invited','Responded','Participating'];if(!st.includes(b.status))return send(res,400,{error:'Bad status'});await q(`UPDATE universities SET outreach_status=$1 WHERE id=$2`,[b.status,id]);return send(res,200,{ok:true});}
case 'set_body':{const v=clean(b.body,160);if(!v)return send(res,400,{error:'Body required'});await q(`UPDATE universities SET body=$1 WHERE id=$2`,[v,id]);return send(res,200,{ok:true});}
case 'log_upsert':{const rows=Array.isArray(b.rows)?b.rows:[b];const K=['sent','reply','bounce','note','notice'];let n=0;
  for(const r of rows.slice(0,200)){const ref=clean(r.ref,120);if(!ref||!K.includes(r.kind))return send(res,400,{error:'Each row needs ref and a kind of sent, reply, bounce, note or notice.'});
   const at=r.at&&!isNaN(Date.parse(r.at))?new Date(r.at).toISOString():null;
   await q(`INSERT INTO outreach_log(ref,slug,kind,at,at_label,body_name,address,outcome,summary,published) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT(ref) DO UPDATE SET slug=EXCLUDED.slug,kind=EXCLUDED.kind,at=EXCLUDED.at,at_label=EXCLUDED.at_label,body_name=EXCLUDED.body_name,address=EXCLUDED.address,outcome=EXCLUDED.outcome,summary=EXCLUDED.summary,published=EXCLUDED.published`,
    [ref,String(r.slug||'').slice(0,120)||null,r.kind,at,String(r.at_label||'').slice(0,80)||null,String(r.body_name||'').slice(0,160)||null,String(r.address||'').slice(0,300)||null,String(r.outcome||'').slice(0,80)||null,String(r.summary||'').slice(0,2000)||null,r.published!==false]);if(r.kind==='notice'&&r.slug)await q(`UPDATE universities SET notified_at=CASE WHEN $3 THEN NULL ELSE COALESCE(notified_at,$2::timestamptz,now()) END WHERE slug=$1`,[String(r.slug).slice(0,120),at,/not delivered/i.test(String(r.outcome||''))]);n++;}
  return send(res,200,{ok:true,upserted:n});}
case 'log_delete':await q(`DELETE FROM outreach_log WHERE ref=$1`,[String(b.ref||'')]);return send(res,200,{ok:true});
case 'log_list':return send(res,200,{log:await q(`SELECT * FROM outreach_log ORDER BY at NULLS LAST,id`)});
case 'remove_university':await q(`DELETE FROM universities WHERE id=$1`,[id]);return send(res,200,{ok:true});
}
send(res,400,{error:'Unknown action'});}catch(e){console.error(e);send(res,500,{error:String(e.message).includes('unique')?'That university already exists.':'Server error'});}}
