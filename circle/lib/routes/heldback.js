import {db,send} from '../core.js';
import {ensureModerationSchema} from '../moderation.js';
// Public table categories only. Admin also has consent, safety and uncertain;
// those, plus any unknown or missing reason, are counted under 'other' so the
// public total always equals the sum of the visible rows. Do not invent labels.
const PUBLIC_RS=['scope','no-idea','spam','private details','threats','abuse','other'];
const ALIAS={'off-topic':'scope','consent':'other','safety':'other','uncertain':'other'};
export const PUBLIC_HOLD_REASONS=PUBLIC_RS;
export function foldHeldReasons(rows){
  const by=Object.fromEntries(PUBLIC_RS.map(k=>[k,0]));
  for(const x of rows){
    const raw=ALIAS[x.r]||x.r;
    const k=PUBLIC_RS.includes(raw)?raw:'other';
    by[k]+=x.n;
  }
  const total=Object.values(by).reduce((a,b)=>a+b,0);
  return {total,by,other_count:by.other||0};
}
export default async function h(req,res){try{const q=await db();await ensureModerationSchema(q);
const r=await q(`SELECT hold_reason r,count(*)::int n FROM comments WHERE status IN ('held','hidden','needs_human') GROUP BY hold_reason`);
const {total,by,other_count}=foldHeldReasons(r);
// Never expose hold_note text publicly (may contain private detail). Counts only.
res.setHeader('Cache-Control','no-store');
send(res,200,{total,by,other_count,note:'Reason counts only; hold notes are not public.'});}catch(e){console.error(e);send(res,500,{error:'Server error'});}}
