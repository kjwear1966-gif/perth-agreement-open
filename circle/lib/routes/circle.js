import {db,send,session} from '../core.js';
import {SITE} from '../ideas.js';
export default async function h(req,res){try{const s=session(req,'pa_uni');if(!s)return send(res,401,{error:'Please enter your passcode.'});
const q=await db();const me=await q(`SELECT id,name,body,country FROM universities WHERE id=$1 AND active`,[s.u]);if(!me.length)return send(res,401,{error:'This passcode is no longer active.'});
const c=await q(`SELECT c.id,c.body,c.name,c.role,c.created_at,u.id uid,u.name uname,u.country FROM comments c JOIN universities u ON u.id=c.university_id WHERE c.status='approved' AND NOT c.is_private AND u.active ORDER BY u.country,u.name,c.created_at`);
const open=await q(`SELECT id,body,name,affiliation role,country,created_at FROM comments WHERE kind='open' AND status='approved' AND NOT is_private ORDER BY created_at`);
const mine=await q(`SELECT count(*)::int n FROM comments WHERE university_id=$1 AND status='pending'`,[s.u]);
const fa=c.length?await q(`SELECT id,comment_id,name,kind,size FROM attachments WHERE comment_id=ANY($1::int[]) ORDER BY id`,[c.map(x=>x.id)]):[];
const groups=[];for(const x of c){let g=groups.find(g=>g.id===x.uid);if(!g)groups.push(g={id:x.uid,name:x.uname,country:x.country,comments:[]});g.comments.push({id:x.id,body:x.body,name:x.name,role:x.role,created_at:x.created_at,files:fa.filter(f=>f.comment_id===x.id).map(f=>({name:f.name,type:f.kind.toUpperCase(),size:f.size,url:'/api/file?id='+f.id}))});}
if(open.length)groups.push({id:0,name:'Ideas from individuals',country:'From anyone, anywhere',comments:open.map(o=>({...o,name:o.name||'Anonymous',role:[o.role,o.country].filter(Boolean).join(', ')}))});
send(res,200,{me:me[0],pending:mine[0].n,groups});}catch(e){console.error(e);send(res,500,{error:'Server error'});}}
