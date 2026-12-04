import {db,send} from '../core.js';
import {daySummary, ensureModerationSchema} from '../moderation.js';
export default async function h(req,res){try{
const q=await db();await ensureModerationSchema(q);
const u=new URL(req.url,'http://x');
const day=u.searchParams.get('day')||new Date().toLocaleString('en-CA',{timeZone:'Australia/Perth'}).slice(0,10);
const d=await daySummary(q, day);
res.setHeader('Cache-Control','no-store');
send(res, d.ok?200:400, d);
}catch(e){console.error(e);send(res,500,{error:'Server error'});}}
