// Put the count line under the 'Universities invited' map on all 12 home pages (static no-JS text + data-tpl for the live
// update in mapdots.js / app.js) and refresh the English static text list. Rows come from the live /api/map (database),
// merged with lib/uni_invites.js exactly as lib/routes/map.js does. Sends nothing. Usage: node scripts/build_map_counts.mjs
import fs from 'fs';import {mergeInvites} from '../lib/map_merge.js';
const T=JSON.parse(fs.readFileSync('scripts/map_counts_i18n.json','utf8'));
const r=(await (await fetch('https://circle.theperthagreement.com/api/map')).json()).universities;
const c=mergeInvites(r);console.log(c);
const esc=s=>String(s??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#x27;');
const fmt=(l,tpl)=>{const d=new Intl.DateTimeFormat((l==='en'?'en-AU':l)+'-u-nu-latn',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(c.as_of+'T00:00:00Z'));
 return tpl.replace('{inv}',c.invited).replace('{b}',c.bounced).replace('{list}',c.list).replace('{date}',d);};
for(const l of Object.keys(T)){const f=l==='en'?'public/index.html':`public/${l}/index.html`;let t=fs.readFileSync(f,'utf8');
 const line=`<p class="small-note st-counts" id="mapCountsP" data-tpl="${esc(T[l])}"><span id="mapCounts">${esc(fmt(l,T[l]))}</span></p>`;
 const re=/<p class="small-note st-counts"[^>]*>.*?<\/p>/s;
 if(re.test(t))t=t.replace(re,line);else{const a=t.indexOf('</p>',t.indexOf('<p class="maplegend">'));if(a<0)throw f;t=t.slice(0,a+4)+line+t.slice(a+4);}
 if(l==='en'){
  const st=u=>u.lit?'lit':['Responded','Participating'].includes(u.status)?'joined':u.status==='Invited'?'inv':'soon';
  const lab={lit:'has shared ideas',joined:'responded',inv:'invited',soon:'invitation coming'};
  const ML=r.map(u=>`<li>${esc(u.name)}, ${esc(u.country)}: ${lab[st(u)]}${u.invite==='notice'&&st(u)==='inv'?' (early notice sent)':''}${u.bounced?' (earlier email bounced)':''}</li>`).join('');
  t=t.replace(/(<ul id="mapList">).*?(<\/ul>)/s,(m,a,b)=>a+ML+b);
  t=t.replace(/(<span class="respCounts">)[^<]*(<\/span>)/,(m,a,b)=>a+esc(fmt('en',T.en).replace('Invitations are going out in stages. ',''))+b);
  t=t.replace(/<p class="small-note">237 universities contacted \(as of 22 November 2026\) · 287 on the list · <a href="\/outreach">full public record<\/a><\/p>/,
   `<p class="small-note"><span class="respCounts">${esc(fmt('en',T.en).replace('Invitations are going out in stages. ',''))}</span> · <a href="/outreach">full public record</a></p>`);
 }
 fs.writeFileSync(f,t);console.log(f,fmt(l,T[l]));}
