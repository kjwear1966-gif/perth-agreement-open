import {db,send} from '../core.js';import {mergeInvites} from '../map_merge.js';
export default async function h(req,res){try{const q=await db();
const r=await q(`SELECT u.id,u.name,u.country,u.lat,u.lon,u.outreach_status status,u.body,(u.notified_at IS NOT NULL) notified,EXISTS(SELECT 1 FROM comments c WHERE c.university_id=u.id AND c.status='approved') lit FROM universities u WHERE u.active ORDER BY u.country,u.name`);
const counts=mergeInvites(r);send(res,200,{universities:r,counts});}catch(e){console.error(e);send(res,500,{error:'Server error'});}}
