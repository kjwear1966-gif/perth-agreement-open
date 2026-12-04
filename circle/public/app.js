const _T=s=>window.paT?window.paT(s):s;
const $=s=>document.querySelector(s);const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt=d=>new Date(d).toLocaleDateString(document.documentElement.lang||undefined,{day:'numeric',month:'long',year:'numeric'});
async function api(p,o={}){const r=await fetch(p,{credentials:'same-origin',headers:{'Content-Type':'application/json'},...o});let j={};try{j=await r.json()}catch{}return{ok:r.ok,status:r.status,...j};}

function showRecv(panelSel, statusSel, refSel, status, id){
  const panel=$(panelSel); if(!panel) return;
  const st=$(statusSel); if(st) st.textContent=status==='approved'?_T('published on the open record'):_T('pending moderation');
  const rf=$(refSel); if(rf){ if(id!=null){ rf.textContent=' · '+_T('Reference')+' #'+id; rf.hidden=false;} else { rf.textContent=''; } }
  // hide write/review for open or code flows
  const oW=$('#oWrite'), oR=$('#oReview'), wS=$('#writeStep'), rS=$('#reviewStep');
  if(panelSel==='#oDone'){ if(oW) oW.hidden=true; if(oR) oR.hidden=true; }
  if(panelSel==='#cDone'){ if(wS) wS.hidden=true; if(rS) rS.hidden=true; }
  panel.hidden=false;
  try{ panel.focus({preventScroll:false}); }catch(e){ panel.focus(); }
  panel.scrollIntoView({block:'nearest', behavior:'smooth'});
}
function hideRecv(panelSel){ const panel=$(panelSel); if(panel) panel.hidden=true; }
function netFailHint(){ return _T('We could not confirm receipt. Your text is still in the form — please wait a moment and try once more. If you already saw a success message, do not submit again.'); }

async function loadMap(){const r=await api('/api/map');if(!r.universities)return;const m=$('#map');m.querySelectorAll('.dot').forEach(d=>d.remove());
 const st=u=>u.lit?'lit':['Responded','Participating'].includes(u.status)?'joined':u.status==='Invited'?'inv':'soon';
 const lab={lit:_T('has shared ideas'),joined:_T('responded'),inv:_T('invited'),soon:_T('invitation coming')};
 const us=[...r.universities].sort((a,b)=>(st(a)==='soon')-(st(b)==='soon')).reverse();
 for(const u of us){const k=st(u);const d=document.createElement('span');d.className='dot'+(k==='inv'?'':' '+k);d.style.left=((u.lon+180)/360*100)+'%';d.style.top=((84-u.lat)/142*100)+'%';d.title=u.name+', '+u.country+': '+lab[k];d.setAttribute('aria-hidden','true');m.appendChild(d);}
 const n=k=>r.universities.filter(u=>st(u)===k).length;{const P=document.getElementById('mapCountsP'),S=document.getElementById('mapCounts'),c=r.counts;if(P&&S&&c&&P.dataset.tpl){try{const l=document.documentElement.lang||'en';const d=new Intl.DateTimeFormat((l==='en'?'en-AU':l)+'-u-nu-latn',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(c.as_of+'T00:00:00Z'));S.textContent=P.dataset.tpl.replace('{inv}',c.invited).replace('{b}',c.bounced).replace('{list}',c.list).replace('{date}',d);}catch(e){}}if(S&&n('lit')+n('joined'))S.textContent=(n('lit')+n('joined'))+' responded · '+S.textContent;}
 const R=$('#respList');if(R){fetch('/api/outreach').then(x=>x.json()).then(o=>{const rp=o.log.filter(x=>x.kind==='reply');const nm=x=>esc(x.name)+(x.body_name&&!/office/i.test(x.body_name)?' ('+esc(x.body_name)+')':'');const uniq=a=>[...new Map(a.map(x=>[x.slug,x])).values()];
  const nr=(o.uni_replies??uniq(rp).length);R.innerHTML=(nr?`<p>Replies from universities so far: <strong>${nr}</strong>.</p>`:'')+`<p class="small-note">${esc(((document.getElementById('mapCounts')||{}).textContent||'').replace('Invitations are going out in stages. ',''))} · <a href="/outreach">full public record</a></p>`;}).catch(()=>{R.innerHTML='<p>'+_T('Could not load right now.')+'</p>';});}
 const L=document.getElementById('mapList');if(L)L.innerHTML=r.universities.map(u=>`<li>${esc(u.name)}, ${esc(u.country)}: ${lab[st(u)]}${st(u)==='inv'&&u.invite==='notice'?' (early notice sent)':''}${u.bounced?' (earlier email bounced)':''}</li>`).join('');
}

async function loadCircle(){const r=await api('/api/circle');if(!r.ok){$('#enter').hidden=false;$('#circle').hidden=true;return;}
 $('#enter').hidden=true;$('#circle').hidden=false;$('#meName').textContent=r.me.name+(r.me.body?' — '+r.me.body:'');$('#meCountry').textContent=r.me.country;
 const g=$('#groups');g.innerHTML=r.pending?'<p class="small-note">'+esc((r.pending>1?_T('You have {n} comments awaiting review. Thank you.'):_T('You have 1 comment awaiting review. Thank you.')).replace('{n}',r.pending))+'</p>':'';
 if(!r.groups.length)g.innerHTML+='<div class="card"><p>'+_T('No ideas have been shared yet.')+'</p></div>';
 for(const u of r.groups)g.innerHTML+=`<div class="card uni"><div class="country">${esc(u.country)}</div><h3>${esc(u.name)}</h3>${u.comments.map(c=>`<div class="comment"><p>${esc(c.body)}</p>${(c.files||[]).length?`<ul class="files">${c.files.map(f=>`<li><a href="${esc(f.url)}">${esc(f.name)}</a> <span class="meta">(${esc(f.type)}, ${f.size>=1048576?(f.size/1048576).toFixed(1)+' MB':Math.max(1,Math.round(f.size/1024))+' KB'})</span></li>`).join('')}</ul>`:''}<div class="meta">${[c.name,c.role].filter(Boolean).length?[c.name,c.role].filter(Boolean).map(esc).join(', ')+' · ':''}${fmt(c.created_at)}</div></div>`).join('')}</div>`;}
$('#pf').onsubmit=async e=>{e.preventDefault();$('#pmsg').textContent='';const r=await api('/api/enter',{method:'POST',body:JSON.stringify({passcode:$('#pc').value})});
 if(!r.ok){$('#pmsg').className='msg err';$('#pmsg').textContent=r.error||_T('Something went wrong.');return;}$('#pc').value='';loadCircle();};
$('#comment').oninput=()=>$('#count').textContent=$('#comment').value.length;
const showWrite=()=>{$('#writeStep').hidden=false;$('#reviewStep').hidden=true;};
$('#cf').onsubmit=e=>{e.preventDefault();const t=$('#comment').value.trim();const m=$('#cmsg');m.textContent='';if(t.length<3){m.className='msg err';m.textContent=_T('Please write a few words first.');const f=$('#comment');f.setAttribute('aria-invalid','true');f.setAttribute('aria-describedby','cmsg');f.focus();return;}$('#comment').removeAttribute('aria-invalid');
 $('#rvText').textContent=t;const who=[$('#name').value.trim(),$('#role').value.trim()].filter(Boolean).join(', ');
 const fl=[...$('#cfiles').files];const okExt=/\.(pdf|docx|odt)$/i;
 if(fl.length>3||fl.some(f=>!okExt.test(f.name)||f.size>10485760)){m.className='msg err';m.textContent=fl.length>3?_T('You can attach up to 3 files.'):_T('Each file must be a PDF, .docx or .odt file of 10 MB or less.');$('#cfiles').focus();return;}
 const rf=$('#rvFiles');rf.textContent='';for(const f of fl){const li=document.createElement('li');li.textContent=f.name+' ('+(f.size>=1048576?(f.size/1048576).toFixed(1)+' MB':Math.max(1,Math.round(f.size/1024))+' KB')+')';rf.append(li);}
 $('#rvMeta').textContent=(who||_T('No name given'))+' · '+_T('Public once approved');
 $('#writeStep').hidden=true;$('#reviewStep').hidden=false;};
$('#rvEdit').onclick=showWrite;
const loadBU=()=>window.blobUpload?Promise.resolve():new Promise((ok,no)=>{const sc=document.createElement('script');sc.src='/blob-up.js';sc.onload=ok;sc.onerror=no;document.head.append(sc);});
const rhex=()=>[...crypto.getRandomValues(new Uint8Array(16))].map(b=>b.toString(16).padStart(2,'0')).join('');
const sname=n=>{const ext=(n.match(/\.(pdf|docx|odt)$/i)||['','pdf'])[1].toLowerCase();const b=n.replace(/\.[^.]*$/,'').normalize('NFKD').replace(/[^\w.-]+/g,'-').replace(/[-_.]{2,}/g,'-').replace(/^[-_.]+|[-_.]+$/g,'').slice(0,60)||'document';return b+'.'+ext;};
$('#rvSubmit').onclick=async()=>{
 const m0=$('#cmsg'); const btn=$('#rvSubmit');
 if(btn.disabled) return;
 btn.disabled=true; const files=[];
 if(!$('#cconsent')?.checked){m0.className='msg err';m0.textContent=_T('Please confirm you understand your ideas may appear publicly once approved.');return;} const draft={comment:$('#comment').value,name:$('#name').value,role:$('#role').value,website:$('#website').value,consent_publish:true};
 try{
  const fl=[...$('#cfiles').files];
  if(fl.length){m0.className='msg';m0.textContent=_T('Uploading files…')+' ('+fl.length+')';await loadBU();
   for(const f of fl){const b=await window.blobUpload('p/'+rhex()+'/'+sname(f.name),f,{access:'private',handleUploadUrl:'/api/upload',contentType:f.type||undefined});files.push({pathname:b.pathname,name:f.name});}}
 }catch(err){
  btn.disabled=false; m0.className='msg err'; m0.textContent=_T('A file could not be uploaded. Please try again. Your text is still here.'); showWrite(); return;
 }
 try{
  m0.className='msg'; m0.textContent=_T('Sending…');
  const r=await api('/api/comment',{method:'POST',body:JSON.stringify({...draft,files})});
  if(!r.ok){
   btn.disabled=false; showWrite();
   m0.className='msg err'; m0.textContent=r.error||_T('Something went wrong. Your text is still here — you can edit and try again.');
   return;
  }
  m0.textContent='';
  $('#comment').value=''; $('#cfiles').value=''; $('#count').textContent=0;
  showRecv('#cDone','#cDoneStatus','#cDoneRef', r.status||'pending', r.id);
  loadCircle();
 }catch(err){
  btn.disabled=false; showWrite();
  m0.className='msg err'; m0.textContent=netFailHint();
 }
};
$('#leave').onclick=async()=>{await api('/api/enter',{method:'DELETE'});loadCircle();};
const door=(show,hide,b1,b2)=>{$(show).hidden=false;$(hide).hidden=true;$(b1).setAttribute('aria-expanded','true');$(b2).setAttribute('aria-expanded','false');$(b1).classList.add('on');$(b2).classList.remove('on');};
$('#doorCode').onclick=()=>door('#codePanel','#openPanel','#doorCode','#doorOpen');
$('#doorOpen').onclick=()=>door('#openPanel','#codePanel','#doorOpen','#doorCode');
const byHash=()=>{if(location.hash==='#contribute')door('#openPanel','#codePanel','#doorOpen','#doorCode');else if(location.hash==='#code'){door('#codePanel','#openPanel','#doorCode','#doorOpen');$('#codePanel').scrollIntoView({block:'center'});}};byHash();addEventListener('hashchange',byHash);
$('#oc').oninput=()=>$('#ocount').textContent=$('#oc').value.length;
const oWrite=()=>{$('#oWrite').hidden=false;$('#oReview').hidden=true;};
$('#of').onsubmit=e=>{e.preventDefault();const t=$('#oc').value.trim(),m=$('#omsg');m.textContent='';if(t.length<3){m.className='msg err';m.textContent=_T('Please write a few words first.');const f=$('#oc');f.setAttribute('aria-invalid','true');f.setAttribute('aria-describedby','omsg');f.focus();return;}$('#oc').removeAttribute('aria-invalid');
 $('#orvText').textContent=t;const aff=$('#oaff').value.trim();
 const who=[$('#oname').value.trim()||_T('Anonymous'),aff,$('#ocountry').value.trim()].filter(Boolean).join(', ');
 $('#orvMeta').textContent=who+' · '+_T('Public once approved');$('#oWrite').hidden=true;$('#oReview').hidden=false;};
$('#orvEdit').onclick=oWrite;
$('#orvSubmit').onclick=async()=>{
 const btn=$('#orvSubmit'), m=$('#omsg');
 if(btn.disabled) return;
 btn.disabled=true; m.className='msg'; m.textContent=_T('Sending…');
 if(!$('#oconsent')?.checked){m.className='msg err';m.textContent=_T('Please confirm you understand your ideas may appear publicly once approved.');btn.disabled=false;return;} const payload={comment:$('#oc').value,name:$('#oname').value,email:$('#oemail').value,country:$('#ocountry').value,affiliation:$('#oaff').value,website:$('#owebsite').value,consent_publish:true};
 try{
  const r=await api('/api/open',{method:'POST',body:JSON.stringify(payload)});
  if(!r.ok){
   btn.disabled=false; oWrite();
   m.className='msg err'; m.textContent=r.error||_T('Something went wrong. Your text is still here — you can edit and try again.');
   return;
  }
  // confirmed receipt only
  m.textContent='';
  $('#of').reset(); $('#ocount').textContent=0;
  showRecv('#oDone','#oDoneStatus','#oDoneRef', r.status||'pending', r.id);
 }catch(err){
  btn.disabled=false; oWrite();
  m.className='msg err'; m.textContent=netFailHint();
 }
};

$('#oDoneAgain')&&($('#oDoneAgain').onclick=()=>{hideRecv('#oDone'); const b=$('#orvSubmit'); if(b) b.disabled=false; oWrite(); $('#omsg').textContent='';});
$('#cDoneAgain')&&($('#cDoneAgain').onclick=()=>{hideRecv('#cDone'); const b=$('#rvSubmit'); if(b) b.disabled=false; showWrite(); $('#cmsg').textContent='';});

loadMap();loadCircle();
