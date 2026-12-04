import {INVITES,META} from './uni_invites.js';
// Markers: database status, upgraded from the logged-send record (lib/uni_invites.js, built from tracker.csv by scripts/build_uni_invites.py).
// invited = full invitation delivered (24 Nov 2026: label plain 'invited'). notice = an early-notice invitation was emailed and did not bounce -> shown as invited. bounced = every email bounced -> stays 'coming'.
export function mergeInvites(r){for(const u of r){const k=INVITES[u.name];if(k==='invited'){if(u.status==='Upcoming')u.status='Invited';u.invite='full';continue;}if(k==='notice'||u.notified){if(u.status==='Upcoming')u.status='Invited';u.invite=u.invite||'notice';}if(k==='bounced'&&u.status==='Upcoming'&&!u.notified)u.bounced=true;}
 const inv=r.filter(u=>u.status!=='Upcoming').length,b=r.filter(u=>u.bounced).length;
 return {invited:inv,bounced:b,coming:r.length-inv,list:r.length,as_of:META.as_of};}
