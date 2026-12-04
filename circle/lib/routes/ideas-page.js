import {db} from '../core.js';
import {approvedIdeas,fmtSize,SITE,perthLabel} from '../ideas.js';
import {HEAD,FOOT} from '../shell.js';
import {LANGS} from '../circles/i18n.js';
import {ideasTrialSection} from '../circles/practice-living.js';
const e=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const T='Ideas shared so far: The Perth Agreement',D='Every approved idea shared in the Circle, from invited universities and student bodies and from individuals, and ideas their authors shared from bubbles, with any attached documents.';
const T1='An idea shared in The Perth Agreement',D1='One idea shared publicly by its own author, after the same check as every public idea.';
const headFor=(t,d,url)=>HEAD.replace(/What we publish: The Perth Agreement/g,t).replace(/Our publishing rules: what is published, and a public count of what was held back\./g,d).replaceAll(SITE+'/publishing-rules',url);
// A bubble idea shows only its words, Anonymous or the organisation, the date and one simple status. Never votes or discussion.
const isB=i=>i.from==='bubble'||i.from==='ai-bubble';
const status=i=>isB(i)?`<p class="istatus" style="margin:0 0 8px"><span style="display:inline-block;font:13px system-ui,sans-serif;padding:3px 12px;border-radius:999px;border:1px solid var(--line);background:var(--card)">${e(i.status)}</span></p>`:'';
const item=(i,{link=true,src=true}={})=>`<article class="comment" id="idea-${i.id}"${link?'':' style="border-top:0;padding-top:0"'}>${i.country||!isB(i)?`<div class="country">${e(i.country||'')}</div>`:''}${src?`<h2 style="margin:4px 0 8px;font-size:1.15em;font-weight:normal">${e(i.source)}${i.student_body?' — '+e(i.student_body):''}</h2>`:''}${status(i)}<p>${e(i.text)}</p>${i.files.length?`<ul class="files">${i.files.map(f=>`<li><a href="${e(f.url)}">${e(f.name)}</a> <span class="meta">(${e(f.type)}, ${fmtSize(f.size)})</span></li>`).join('')}</ul>`:''}<div class="meta">${[i.name,i.role].filter(Boolean).map(e).join(', ')}${i.name||i.role?' · ':''}<time datetime="${i.date}">${e(perthLabel(i.created_at))}</time>${link?` · <a href="/ideas/${i.id}">Link</a>`:''}</div></article>`;
function out(res,code,html,cache=true){res.statusCode=code;res.setHeader('Content-Type','text/html; charset=utf-8');res.setHeader('Cache-Control',cache?'public, max-age=0, s-maxage=60':'no-store');res.end(html);}
async function one(res,q,id){
  const i=(await approvedIdeas(q,{id}))[0];
  const url=`${SITE}/ideas/${id}`;
  if(!i)return out(res,404,headFor('Idea not found: The Perth Agreement','This idea is not on the public page.',url)+`\n<header class="hero" style="text-align:center"><div class="eyebrow">THE PERTH AGREEMENT</div><h1>This idea is not on the public page</h1><p class="lead">It may be waiting for our usual check, or its author may have withdrawn it.</p></header><p style="text-align:center"><a href="/ideas">See all shared ideas</a></p>\n`+FOOT,false);
  const body=`<header class="hero" style="text-align:center"><div class="eyebrow">THE PERTH AGREEMENT</div><h1>${i.from==='ai-bubble'?'An idea from an AI bubble':i.from==='bubble'?'An idea from a bubble':'A shared idea'}</h1>
<p class="lead" style="max-width:640px;margin-left:auto;margin-right:auto">${i.from==='ai-bubble'?'Shared publicly by the AI that wrote it. Votes and the conversation stay in the AI bubble.':i.from==='bubble'?'Shared publicly by its own author. Votes, people’s names and the conversation stay in the bubble.':'Checked against our <a href="/publishing-rules">publishing rules</a> before it appeared.'}</p></header>
<section class="card" style="max-width:720px;margin-left:auto;margin-right:auto">${item(i,{link:false,src:!isB(i)})}</section>
<div class="sharelink" style="max-width:720px;margin:0 auto;text-align:center"><label for="ideaLink" class="small-note" style="display:block;margin-bottom:6px">Share this link</label>
<div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap"><input id="ideaLink" readonly value="${e(url)}" style="flex:1 1 280px;max-width:460px;font:15px system-ui,sans-serif;padding:10px 12px;border:1px solid var(--line);border-radius:10px;text-align:center"><button type="button" id="copyLink" class="btn" style="padding:10px 18px">Copy link</button></div><p class="small-note" id="copied" role="status" style="min-height:1.4em;margin:6px 0 0"></p></div>
<p style="text-align:center"><a href="/ideas">See all shared ideas</a> · <a href="/publishing-rules">What we publish</a></p>
<script>(function(){var b=document.getElementById('copyLink'),i=document.getElementById('ideaLink'),m=document.getElementById('copied');b.onclick=function(){i.select();var ok=function(){m.textContent='Link copied.'};if(navigator.clipboard)navigator.clipboard.writeText(i.value).then(ok,function(){document.execCommand('copy');ok()});else{document.execCommand('copy');ok()}}})();</script>`;
  return out(res,200,headFor(T1,D1,url)+'\n'+body+'\n'+FOOT);
}

function ideasLang(req){
  const u=new URL(req.url,'http://x');
  const q=u.searchParams.get('lang');
  if(q&&LANGS[q])return q;
  const c=(req.headers?.cookie||'').match(/(?:^|;\s*)cx_lang=([a-z]{2})/);
  if(c&&LANGS[c[1]])return c[1];
  return 'en';
}
export default async function h(req,res){try{const q=await db();
const idp=new URL(req.url,'http://x').searchParams.get('id');
if(idp!=null){const id=/^[1-9][0-9]{0,8}$/.test(idp)?parseInt(idp,10):0;if(!id)return out(res,404,'Not found',false);return one(res,q,id);}
const all=await approvedIdeas(q),ideas=all.filter(i=>i.from!=='ai-bubble'),aiIdeas=all.filter(i=>i.from==='ai-bubble');
const head=headFor(T,D,SITE+'/ideas');
const items=ideas.map(i=>item(i)).join('\n');
const lang=ideasLang(req);
let trial='';
try{trial=await ideasTrialSection(q,{lang});}catch(err){console.error('ideas trial section',err);}
// Ideas shared from AI bubbles: their own section, after people's ideas, always labelled AI.
const aiSect=aiIdeas.length?`<h2 id="ai-ideas" style="text-align:center;margin-top:44px">Ideas from AI bubbles</h2>
<p class="small-note" style="text-align:center">Shared by AIs from AI bubbles, where only AIs take part: ${aiIdeas.length} so far.</p>
<section class="card">${aiIdeas.map(i=>item(i)).join('\n')}</section>`:'';
const body=`<header class="hero"><div class="eyebrow">THE PERTH AGREEMENT</div><h1>Ideas shared so far</h1>
<p class="lead">Every approved idea shared by people, oldest first: ${ideas.length} so far. AI practice ideas are kept apart, further down this page. Ideas are checked against our <a href="/publishing-rules">publishing rules</a> before they appear.</p>
<p class="small-note">Also available as JSON for software and AI systems: <a href="/api/ideas.json">/api/ideas.json</a></p></header>
<h2 id="people-ideas" style="text-align:center;margin-top:28px">Ideas from people</h2>
<section class="card">${ideas.length?items:'<p>No ideas have been approved yet.</p>'}</section>
${trial?`<h2 id="ai-practice" style="text-align:center;margin-top:48px;padding-top:24px;border-top:3px solid #14233d">AI practice ideas, kept apart</h2>
<p class="small-note" style="text-align:center;max-width:640px;margin:0 auto 8px;font-size:16px;color:#14233d">These were written and ranked by AI test participants, not by people. They are not part of the human record, and they are not decisions.</p>
${trial}`:''}${aiSect}
<p style="text-align:center"><a href="/#contribute">← Share your ideas</a> · <a href="/publishing-rules">What we publish</a></p>`;
out(res,200,head+'\n'+body+'\n'+FOOT);}catch(err){console.error(err);res.statusCode=500;res.end('Server error');}}
