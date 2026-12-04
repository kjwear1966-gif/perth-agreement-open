import {db,send,body,clean,ipKey,limited} from '../lib/core.js';import {mergeInvites} from '../lib/map_merge.js';
export default async function h(req,res){try{const q=await db();
if(req.method==='GET'){const r=await q(`SELECT name,country,body,outreach_status status,(notified_at IS NOT NULL) notified FROM universities WHERE active ORDER BY (slug='curtin') DESC,country,name`);
// PA88 (28 Nov 2026): the database column still says 'Upcoming' for most rows, so upgrade it from the logged-send record (lib/uni_invites.js, same basis as the map): Invited / Bounced / Not yet invited.
mergeInvites(r);return send(res,200,{outreach:r.map(u=>({name:u.name,country:u.country,body:u.body,status:u.status==='Upcoming'?(u.bounced?'Bounced':'Not yet invited'):u.status}))});}
if(req.method!=='POST')return send(res,405,{error:'Method not allowed'});
const b=await body(req);if(b.website)return send(res,200,{ok:true});
const org=clean(b.org,160),email=String(b.email||'').trim().slice(0,160);
if(!org)return send(res,400,{error:'Please give the name of your organisation.'});
if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return send(res,400,{error:'Please give a contact email so we can reply.'});
if(await limited(q,ipKey(req,'interest'),5,60))return send(res,429,{error:'Thank you — please try again in an hour.'});
await q(`INSERT INTO interest(org,country,email,message) VALUES($1,$2,$3,$4)`,[org,clean(b.country,80)||null,email,clean(b.message,2000,true)||null]);
send(res,200,{ok:true});}catch(e){console.error(e);send(res,500,{error:'Server error'});}}
