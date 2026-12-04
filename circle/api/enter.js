import {db,send,body,hashPasscode,setSession,clearSession,ipKey,limited} from '../lib/core.js';
export default async function h(req,res){try{
if(req.method==='DELETE'){clearSession(res,'pa_uni');return send(res,200,{ok:true});}
if(req.method!=='POST')return send(res,405,{error:'Method not allowed'});
const q=await db();if(await limited(q,ipKey(req,'enter'),10,15))return send(res,429,{error:'Too many attempts. Please wait 15 minutes and try again.'});
const {passcode}=await body(req);const r=await q(`SELECT id,name FROM universities WHERE passcode_hash=$1 AND active`,[hashPasscode(passcode||'')]);
if(!r.length)return send(res,401,{error:'That passcode was not recognised. Please check it against your invitation.'});
setSession(res,'pa_uni',{u:r[0].id},30);send(res,200,{ok:true,university:r[0].name});}catch(e){console.error(e);send(res,500,{error:'Server error'});}}
