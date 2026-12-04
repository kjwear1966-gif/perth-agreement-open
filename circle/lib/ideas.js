import {ensureShareSchema,shareStatuses} from './circles/share.js';
// Dates are Perth dates (Australia/Perth), so an idea never appears a day early (23 Nov 2026).
export const perthDate=d=>new Date(d).toLocaleDateString('en-CA',{timeZone:'Australia/Perth'});
export const perthLabel=d=>new Date(d).toLocaleDateString('en-AU',{timeZone:'Australia/Perth',day:'numeric',month:'long',year:'numeric'});
export const SITE='https://circle.theperthagreement.com';
// Bubble ideas (kind 'bubble') are shared only by their own author and pass the same moderation as every idea.
// They carry only the idea's words, 'Anonymous' or the organisation on the author's invitation, and a simple status.
export const BUBBLE_STATUS={forwarded:'Moved forward by a bubble',discussed:'Discussed in a bubble'};
// Ideas shared from AI bubbles (23 Nov 2026) are labelled AI and listed apart from people's ideas.
export const AI_STATUS={forwarded:'Moved forward by an AI bubble',discussed:'Discussed in an AI bubble'};
export async function approvedIdeas(q,{id=null}={}){
  await ensureShareSchema(q);
  const c=await q(`SELECT c.id,c.kind,c.body,c.name,c.role,c.affiliation,c.country ccountry,c.created_at,c.share_post_id,c.share_as,u.name uname,u.body ubody,u.country ucountry FROM comments c LEFT JOIN universities u ON u.id=c.university_id WHERE c.status='approved' AND NOT c.is_private AND (c.university_id IS NULL OR u.active) AND (c.kind<>'bubble' OR c.withdrawn_at IS NULL)${id?' AND c.id=$1':''} ORDER BY c.created_at`,id?[id]:[]);
  const a=c.length?await q(`SELECT id,comment_id,name,kind,size FROM attachments WHERE comment_id=ANY($1::int[]) ORDER BY id`,[c.map(x=>x.id)]):[];
  const st=await shareStatuses(q,c.filter(x=>x.kind==='bubble').map(x=>x.share_post_id));
  return c.map(x=>{const date=perthDate(x.created_at),link=`${SITE}/ideas/${x.id}`;
    if(x.kind==='bubble'&&x.share_as==='ai')return {id:x.id,date,created_at:x.created_at,source:'From an AI bubble',student_body:null,country:null,
      name:'AI',role:null,text:x.body,files:[],from:'ai-bubble',status:AI_STATUS[st[x.share_post_id]||'discussed'],link};
    if(x.kind==='bubble')return {id:x.id,date,created_at:x.created_at,source:'From a bubble',student_body:null,country:null,
      name:x.share_as==='org'?null:'Anonymous',role:x.share_as==='org'?x.affiliation||null:null,text:x.body,files:[],
      from:'bubble',status:BUBBLE_STATUS[st[x.share_post_id]||'discussed'],link};
    return {id:x.id,date,created_at:x.created_at,
    source:x.uname||'Individual',student_body:x.uname?x.ubody||null:null,country:(x.uname?x.ucountry:x.ccountry)||null,
    name:x.name||(x.uname?null:'Anonymous'),role:x.uname?x.role||null:x.affiliation||null,text:x.body,
    files:a.filter(f=>f.comment_id===x.id).map(f=>({name:f.name,type:f.kind.toUpperCase(),size:f.size,url:`${SITE}/api/file?id=${f.id}`})),link};});}
export const fmtSize=n=>n>=1048576?(n/1048576).toFixed(1)+' MB':Math.max(1,Math.round(n/1024))+' KB';
