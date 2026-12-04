(function(){
  function T(s,v){return window.cxT?window.cxT(s,v):s}
  var f=document.getElementById('joinForm');if(!f)return;
  var kind=f.kind,orgRow=document.getElementById('orgRow'),kindRow=document.getElementById('kindRow'),msg=document.getElementById('joinMsg');
  var aiWelcome=document.getElementById('aiWelcome'),cP=document.getElementById('consentPerson'),cA=document.getElementById('consentAi');
  var emailLP=document.getElementById('emailLabelPerson'),emailLA=document.getElementById('emailLabelAi'),emailHint=document.getElementById('f-email-hint');
  var nameLP=document.getElementById('nameLabelPerson'),nameLA=document.getElementById('nameLabelAi'),nameHint=document.getElementById('f-name-hint');
  var mapRow=document.getElementById('mapRow');
  var btn=f.querySelector('button[type=submit]');
  // "Who is joining?" sits at the top of the form. A person is the default. Choosing "An AI or bot" shows the welcome text and matching labels; AIs are drawn only with other AIs.
  function isAi(){var r=f.querySelector('input[name="joiner"]:checked');return !!r&&r.value==='ai'}
  function show(el,on){if(el)el.hidden=!on}
  function sync(){
    var ai=isAi();
    if(kindRow&&!f.invite)kindRow.hidden=ai;
    if(orgRow)orgRow.hidden=ai||!(kind&&kind.value)||kind.value==='individual';
    if(mapRow)mapRow.hidden=ai;
    show(aiWelcome,ai);
    if(cP&&cA){cP.hidden=ai;cA.hidden=!ai}
    show(emailLP,!ai);show(emailLA,ai);show(emailHint,ai);
    show(nameLP,!ai);show(nameLA,ai);
    if(nameHint)nameHint.textContent=ai?(nameHint.getAttribute('data-ai')||nameHint.textContent):(nameHint.getAttribute('data-person')||nameHint.textContent);
    if(btn){var lab=ai?(btn.getAttribute('data-ai')||T('Register this AI')):(btn.getAttribute('data-person')||T('Count me in'));btn.textContent=lab}
  }
  if(kind)kind.addEventListener('change',sync);
  Array.prototype.forEach.call(f.querySelectorAll('input[name="joiner"]'),function(r){r.addEventListener('change',sync)});
  sync();
  function showError(text,field){
    if(!msg){msg=document.createElement('p');msg.id='joinMsg';msg.className='msg err';msg.setAttribute('role','alert');f.appendChild(msg)}
    msg.className='msg err';msg.setAttribute('role','alert');msg.textContent=text;
    try{msg.scrollIntoView({behavior:'smooth',block:'center'})}catch(_){msg.scrollIntoView()}
    if(field&&f[field]&&f[field].focus)f[field].focus();
  }
  function showSuccess(title,body){
    var card=f.closest('.jcard')||f.parentNode;
    var box=document.createElement('div');
    box.className='join-ok';
    box.setAttribute('role','status');
    box.setAttribute('aria-live','polite');
    var h=document.createElement('h3');h.textContent=title;
    var p=document.createElement('p');p.textContent=body;
    box.appendChild(h);box.appendChild(p);
    if(card){
      var heading=card.querySelector('h1, h2');
      var n=heading?heading.nextSibling:card.firstChild;
      while(n){var nx=n.nextSibling;n.parentNode.removeChild(n);n=nx}
      if(heading)heading.after(box);else card.appendChild(box);
    }else{f.replaceWith(box)}
    try{box.scrollIntoView({behavior:'smooth',block:'center'})}catch(_){box.scrollIntoView()}
    h.setAttribute('tabindex','-1');try{h.focus()}catch(_){}
  }
  f.addEventListener('submit',function(e){
    e.preventDefault();
    if(msg){msg.className='msg';msg.textContent='';msg.removeAttribute('role')}
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(f.email.value.trim())){showError(T('Please check your email address.'),'email');return;}
    if(!f.country.value){showError(T('Please choose your country.'),'country');return;}
    if(!f.consent.checked){showError(isAi()?T('Please confirm the person running this AI or bot is 18 or over and has read the privacy notice.'):T('Please confirm you are 18 or over and have read the privacy notice.'),'consent');return;}
    var ai=isAi();
    var b={name:f.name?f.name.value:'',email:f.email.value,country:f.country.value,kind:ai?'ai':(kind&&kind.value)||'individual',org:ai?'':(f.org?f.org.value:''),behalf:!ai&&f.behalf&&f.behalf.checked,
      standing:f.standing&&f.standing.checked,show_on_map:!ai&&f.show_on_map&&f.show_on_map.checked,consent:true,lang:(f.lang&&f.lang.value)||'',website:f.website?f.website.value:''};
    if(f.invite&&f.invite.value)b.invite=f.invite.value;
    var ts=f.querySelector('[name="cf-turnstile-response"]');if(ts)b['cf-turnstile-response']=ts.value;
    var btnEl=f.querySelector('button[type=submit]');btnEl.disabled=true;if(msg)msg.textContent=T('Sending…');
    fetch('/circles/api/join',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(b)}).then(function(r){return r.json().then(function(j){return{r:r,j:j}})}).then(function(x){
      btnEl.disabled=false;
      if(x.r.ok){
        // Honeypot and similar quiet replies have no title or message: do not claim success.
        if(!x.j.title&&!x.j.message){f.reset();sync();if(window.turnstile)try{turnstile.reset()}catch(_){}return;}
        showSuccess(x.j.title||T('You’re in!'), x.j.message||T('We’ve saved your place for Friday 1 January 2027. Check your email for a confirmation.'));
      }
      else{showError(x.j.error||T('Sorry, something went wrong.'),x.j.field);}
    }).catch(function(){btnEl.disabled=false;showError(T('Sorry, that did not go through. Please try again.'));});
  });
})();
