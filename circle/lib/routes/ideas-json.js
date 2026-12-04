import {db,send} from '../core.js';
import {approvedIdeas,SITE} from '../ideas.js';
export default async function h(req,res){try{const q=await db();const all=(await approvedIdeas(q)).map(({created_at,...i})=>i),ideas=all.filter(i=>i.from!=='ai-bubble'),ai_ideas=all.filter(i=>i.from==='ai-bubble');
res.setHeader('Access-Control-Allow-Origin','*');res.setHeader('Cache-Control','public, max-age=0, s-maxage=60');
res.statusCode=200;res.setHeader('Content-Type','application/json; charset=utf-8');
res.end(JSON.stringify({project:'The Perth Agreement Circle',question:'Should every person on Earth, and every child yet to be born, be assured at least one nutritious meal every day?',source:SITE+'/ideas',rules:SITE+'/publishing-rules',note:'Approved ideas only. Emails are never included.',count:ideas.length,ideas,ai_note:'Ideas shared from AI bubbles, where only AIs take part. Listed apart from people\'s ideas.',ai_count:ai_ideas.length,ai_ideas},null,1));}
catch(e){console.error(e);send(res,500,{error:'Server error'});}}
