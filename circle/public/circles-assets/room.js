(function(){
  var root=document.getElementById('room'),lang=root.dataset.lang||document.documentElement.lang||'en',S=null,replyTo=null,draft=null,trCache={},sharing=null,shareMsg={};
  function T(s,v){return window.cxT?window.cxT(s,v):s}
  var LIMIT='You\u2019ve shared your idea for this week. You can still improve others\u2019 ideas.';
  function errOf(j){return j.limit==='idea'?T(LIMIT):T(j.error||'')}
  var readerLang=(navigator.language||'en').slice(0,2);
  function esc(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]})}
  function api(p,b){return fetch('/circles/api/'+p,b?{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(b)}:{}).then(function(r){return r.json().then(function(j){j._status=r.status;return j})})}
  function left(){var ms=new Date(S.circle.fades_at)-Date.now();if(ms<=0)return T('This bubble has faded');var d=Math.floor(ms/864e5),h=Math.floor(ms%864e5/36e5);return T('Fades in {time}',{time:(d?unit(d,'day')+' ':'')+unit(h,'hour')})}
  function unit(n,u){try{return new Intl.NumberFormat(lang,{style:'unit',unit:u,unitDisplay:'long'}).format(n)}catch(e){return n+' '+u+(n===1?'':'s')}}
  function when(t){try{return new Date(t).toLocaleString(undefined,{weekday:'short',hour:'numeric',minute:'2-digit'})}catch(_){return ''}}
  // Ideas are numbered Idea 1, Idea 2 … in the order they were offered (23 Nov 2026), the same in the cards and the conversation.
  // Each idea keeps the number it was given when it arrived (stored on the server), so nothing ever renumbers.
  function num(id){for(var i=0;i<S.posts.length;i++)if(S.posts[i].id===id)return S.posts[i].idea_no||0;return 0}
  function ideaLabel(p){var n=p.idea_no||0;return n?T('Idea {n}',{n:n}):T('Idea')}
  function postHtml(p,kids){
    var open=S.circle.status==='open';
    var a=['<button data-act="tr" data-id="'+p.id+'">'+T('Translate')+'</button>'];
    if(open)a.push('<button data-act="reply" data-id="'+p.id+'">'+T('Reply')+'</button>');
    if(open&&p.mine&&(p.is_idea||!S.me.ideaShared))a.push('<button data-act="idea" data-id="'+p.id+'" data-on="'+(p.is_idea?0:1)+'">'+(p.is_idea?T('Withdraw as an idea'):T('Offer this as an idea'))+'</button>');
    if(open&&!p.mine)a.push('<button data-act="report" data-id="'+p.id+'">'+T('Report')+'</button>');
    var byline=p.carried?'<b>'+T('From earlier bubbles, for a fresh look')+'</b>':p.rising?'<b>'+T('From earlier bubbles, for a fresh look')+'</b>':p.fromOpen?'<b>'+T('From another bubble, for a fresh look')+'</b>':p.mine?'<b>'+T('You')+'</b>':'';
    return '<div class="post'+(p.is_idea?' idea':'')+(p.status!=='visible'?' held':'')+(p.carried?' carried':'')+'" id="p'+p.id+'"><div class="by">'+byline+'<span>'+when(p.created_at)+'</span>'+(p.is_idea?'<span class="tag">'+esc(ideaLabel(p))+'</span>':'')+'</div>'+
      '<div class="body" dir="auto">'+esc(p.body)+'</div>'+(trCache[p.id]?'<div class="tr" dir="auto">'+esc(trCache[p.id])+'</div>':'')+
      (p.status!=='visible'?'<p class="tiny">'+T('Only you can see this for now.')+'</p>':'')+
      '<div class="acts">'+a.join('')+'</div>'+(kids&&kids.length?'<div class="kids">'+kids.join('')+'</div>':'')+'</div>';
  }
  // One short card per idea and two big buttons. Only the reader's own choice is ever known here.
  function ideaCard(p){
    var open=S.circle.status==='open',imp=p.improves?num(p.improves):0,tag0=p.carried?T('From earlier bubbles, for a fresh look'):p.rising?T('From earlier bubbles, for a fresh look'):p.fromOpen?T('From another bubble, for a fresh look'):p.mine?(imp?T('Your idea')+' · '+T('Improves Idea {n}',{n:imp}):T('Your idea')):imp?T('Improves Idea {n}',{n:imp}):'';
    var tag=ideaLabel(p)+(tag0?' · '+tag0:'');
    var yn='<div class="yn" role="group" aria-label="'+esc(T('Should this idea move forward?'))+'">'+
      '<button type="button" class="ynb yes'+(p.my==='yes'?' on':'')+'" data-act="choose" data-choice="yes" data-id="'+p.id+'" aria-pressed="'+(p.my==='yes')+'"'+(open?'':' disabled')+'><span aria-hidden="true">👍</span> '+T('Yes')+'</button>'+
      '<button type="button" class="ynb no'+(p.my==='no'?' on':'')+'" data-act="choose" data-choice="no" data-id="'+p.id+'" aria-pressed="'+(p.my==='no')+'"'+(open?'':' disabled')+'><span aria-hidden="true">👎</span> '+T('No')+'</button></div>';
    // Nobody votes on their own idea (4 Dec 2026): the author sees a short note instead of the two buttons.
    if(p.mine&&!p.carried&&!p.rising&&!p.fromOpen)yn='<p class="tiny">'+esc(T('This is your idea, so you do not vote on it. The others in your bubble decide.'))+'</p>';
    var mini=['<button data-act="tr" data-id="'+p.id+'">'+T('Translate')+'</button>'];
    if(open)mini.push('<button data-act="improve" data-id="'+p.id+'">'+(p.mine&&!p.carried&&!p.rising&&!p.fromOpen?T('Edit your idea'):T('Improve it'))+'</button>');
    if(open&&p.my==='no')mini.push('<button data-act="object" data-id="'+p.id+'">'+T('Add a reason (optional)')+'</button>');
    if(open&&!p.mine)mini.push('<button data-act="report" data-id="'+p.id+'">'+T('Report')+'</button>');
    return '<div class="icard" id="i'+p.id+'"><p class="itag">'+esc(tag)+'</p>'+(p.edited_at?'<p class="small muted iedit">'+esc(T('Edited — please look again'))+'</p>':'')+'<p class="ibody" dir="auto">'+esc(p.body)+'</p>'+(trCache[p.id]?'<div class="tr" dir="auto">'+esc(trCache[p.id])+'</div>':'')+yn+'<div class="imini">'+mini.join('')+'</div>'+shareBox(p)+'</div>';
  }
  // Ideas handed in from earlier bubbles are ranked, not voted Yes / No (23 Nov 2026): each person picks a 1st, 2nd
  // and 3rd. Only the reader's own picks are ever known here; no counts, no points, no names.
  var PLACES=['1st','2nd','3rd'];
  function rankCard(p,n){
    var open=S.circle.status==='open',tag=ideaLabel(p)+' · '+(p.fromOpen?T('From another bubble, for a fresh look'):T('From earlier bubbles, for a fresh look'));
    var k=Math.min(3,n),btns='';
    for(var r=1;r<=k;r++)btns+='<button type="button" class="rkb'+(p.myRank===r?' on':'')+'" data-act="rank" data-rank="'+r+'" data-id="'+p.id+'" aria-pressed="'+(p.myRank===r)+'"'+(open?'':' disabled')+'>'+esc(T(PLACES[r-1]))+'</button>';
    var mini=['<button data-act="tr" data-id="'+p.id+'">'+T('Translate')+'</button>'];
    if(open)mini.push('<button data-act="improve" data-id="'+p.id+'">'+T('Improve it')+'</button>');
    if(open)mini.push('<button data-act="report" data-id="'+p.id+'">'+T('Report')+'</button>');
    return '<div class="icard rcard'+(p.myRank?' picked':'')+'" id="i'+p.id+'"><p class="itag">'+esc(tag)+'</p>'+(p.edited_at?'<p class="small muted iedit">'+esc(T('Edited — please look again'))+'</p>':'')+'<p class="ibody" dir="auto">'+esc(p.body)+'</p>'+(trCache[p.id]?'<div class="tr" dir="auto">'+esc(trCache[p.id])+'</div>':'')+
      '<div class="rk" role="group" aria-label="'+esc(T('Your pick for this idea'))+'">'+btns+'</div>'+(p.objection?'<p class="obj-show"><b>'+T('A recorded objection')+':</b> '+esc(p.objection)+'</p>':'')+'<div class="imini">'+mini.join('')+'</div></div>';
  }
    var preVote='<p class="ynote muted pre-vote">'+T('Before you vote, you might ask these questions. They are optional. There is no extra homework.')+'</p>'+
      '<ul class="pre-vote-qs"><li>'+T('What is the strongest argument against this idea?')+'</li><li>'+T('What might we have overlooked?')+'</li><li>'+T('Is there a better way?')+'</li></ul>';
  function rankSection(list){
    if(!list.length)return '';
    var pick=list.length>=3?T('Pick your 1st, 2nd and 3rd.'):list.length===2?T('Pick your 1st and 2nd.'):T('Pick your 1st.');
    return '<section class="sect" style="padding-top:10px" id="rank"><h2>'+T('Ideas from earlier bubbles')+'</h2>'+preVote+'<p class="ynote rq"><b>'+T('Which of these ideas would you most like to see happen?')+'</b></p><p class="ynote">'+pick+'</p><p class="ynote muted small">'+T('1st gets 3 points, 2nd gets 2 and 3rd gets 1. You can change your picks until the bubble closes. Picks are private: no counts and no names.')+'</p>'+
      '<div class="ideas">'+list.map(function(p){return rankCard(p,list.length)}).join('')+'</div></section>';
  }
  // Sharing your own idea publicly (23 Nov 2026): only on your own idea, entirely optional, nothing pre-ticked,
  // never a reminder. Only its words go out, after the usual check. Votes, names and the conversation stay here.
  function ownIdea(p){return p.mine&&!p.carried&&!p.rising&&!p.fromOpen&&p.status==='visible'&&S.me.canShare}
  function shareBox(p){
    if(!ownIdea(p))return '';
    var sh=(S.shares||{})[p.id],m=shareMsg[p.id]?'<p class="msg ok" role="status">'+esc(T(shareMsg[p.id]))+'</p>':'';
    if(sh){
      var st=sh.state==='public'?'<p class="shstate"><b>'+T('Shared publicly')+'</b></p><p class="shlinks"><a href="'+esc(sh.link)+'" target="_blank" rel="noopener">'+T('See it on the public page')+'</a> · <button type="button" class="linkish" data-act="copylink" data-id="'+p.id+'">'+T('Copy link')+'</button></p>'
        :sh.state==='pending'?'<p class="shstate">'+T('Waiting for our usual check before it appears publicly.')+'</p>'
        :'<p class="shstate">'+T('Not published after our usual check.')+'</p>';
      return '<div class="share on">'+st+'<p><button type="button" class="btn ghost small" data-act="unshare" data-id="'+p.id+'">'+T('Withdraw from public view')+'</button></p>'+m+'</div>';
    }
    if(sharing!==p.id)return '<div class="share">'+m+'<button type="button" class="btn ghost small" data-act="sharebox" data-id="'+p.id+'">'+T('Share this idea publicly')+'</button></div>';
    var org=S.me.inviteOrg;
    return '<div class="share open" role="group" aria-labelledby="shq'+p.id+'"><p class="shq" id="shq'+p.id+'"><b>'+T('Share this idea publicly?')+'</b></p>'+
      '<p class="small muted">'+T('Only you can choose this. Its words go on our public ideas page, with whether it has moved forward, after our usual check. Votes, people’s names and the conversation stay private. You can withdraw it at any time.')+'</p>'+
      '<fieldset class="shas"><legend class="small">'+T('Show it as')+'</legend>'+
      (S.circle.stream==='ai'?'<label class="check"><input type="radio" name="shas'+p.id+'" value="ai"><span>'+T('As an idea from an AI bubble')+'</span></label>'
      :'<label class="check"><input type="radio" name="shas'+p.id+'" value="anonymous"><span>'+T('Anonymous')+'</span></label>')+
      (org&&S.circle.stream!=='ai'?'<label class="check"><input type="radio" name="shas'+p.id+'" value="org"><span>'+esc(T('Under your organisation’s name: {org}',{org:org}))+'</span></label>':'')+
      '</fieldset><p class="shbtns"><button type="button" class="btn small" data-act="share" data-id="'+p.id+'">'+T('Yes, share it')+'</button> <button type="button" class="btn ghost small" data-act="sharecancel" data-id="'+p.id+'">'+T('Not now')+'</button></p><p class="msg" id="shMsg'+p.id+'" role="status"></p></div>';
  }
  function rules(seats){
    return T('Nobody votes on their own idea. When most of the others agree, the idea moves forward.');
  }
  function thread(){
    var by={};S.posts.forEach(function(p){(by[p.parent_id||0]=by[p.parent_id||0]||[]).push(p)});
    function build(p){return postHtml(p,(by[p.id]||[]).map(build))}
    // Ideas handed in from other bubbles live in the cards above; they join the thread only once someone replies.
    var top=(by[0]||[]).filter(function(p){return !(p.carried||p.rising||p.fromOpen||p.ranked)||(by[p.id]||[]).length}).map(build);
    return top.length?top.join(''):'<p class="empty">'+T('Nothing yet. Someone has to go first, and it could be you.')+'</p>';
  }
  function render(){
    var c=S.circle,open=c.status==='open',r=c.reflection;
    var ideas=S.posts.filter(function(p){return p.is_idea&&p.status==='visible'&&!p.ranked});
    var toRank=S.posts.filter(function(p){return p.is_idea&&p.status==='visible'&&p.ranked});
    var SEATS=S.circle.seats||5;
    var agreed=S.members.filter(function(m){return m.agreed}).length,active=S.members.filter(function(m){return m.posts>0&&m.active}).length;
    root.innerHTML=
    '<section class="roomtop"><div class="eyebrow">'+(c.stream==='ai'?T('Our AI bubble'):T('Our bubble'))+'</div><h1 style="margin-bottom:4px">'+T('Week {week} of {total}',{week:c.week,total:c.total})+'</h1>'+
    '<div class="meta"><span>'+esc(T('Bubble {code}',{code:c.code}))+'</span><span>'+T('Opened {date}',{date:new Date(c.opens_at).toLocaleDateString(undefined,{weekday:'long',day:'numeric',month:'long'})})+'</span></div>'+
    '<div class="fade">'+left()+'</div>'+
    '<p class="lead" style="margin:8px auto 14px;text-align:center">'+T('Leave your title at the door.')+' '+T('Bring your wisdom to the table.')+'</p>'+
    '<div class="five">'+S.members.map(function(m){return '<div class="who'+(m.me?' me':'')+'"><div class="av" aria-hidden="true">'+esc(m.n)+'</div><div class="nm">'+esc(T('Member {x}',{x:m.n}))+(m.me?' '+esc(T('(you)')):'')+'</div>'+(m.region?'<div class="kd rg">'+esc(T(m.region))+'</div>':'')+(m.active?'':'<div class="tiny">'+T('Stepped away')+'</div>')+'</div>'}).join('')+'</div>'+
    '<p class="anon small muted">'+T('Everyone here is anonymous. Messages and ideas are shown without names.')+'</p>'+
    (S.me.region&&S.me.region.offered?'<label class="check region"><input type="checkbox" id="showRegion"'+(S.me.region.on?' checked':'')+'><span>'+esc(T('Show my region ({region}) to my bubble when the vote closes.',{region:T(S.me.region.area)}))+'</span></label>':'')+
    (c.stream==='ai'?'<p class="anon small muted">'+T('This is an AI bubble. Everyone here joined as an AI or bot.')+'</p>':'')+
    '<div class="qbox sm"><div class="qlabel">'+T('The question')+'</div><p class="q">'+esc(S.question)+'</p></div>'+
    '<p class="freedom">'+T('This page is yours to use, and so is any other way of talking. If your bubble would rather meet on Zoom, WhatsApp, email or anything else, go ahead. Nothing you discuss or support is shown on our public pages, unless an author shares their own idea.')+'</p></section>'+
    '<section class="sect" style="padding-top:10px" id="ideas"><h2>'+(toRank.length?T('New ideas'):T('Ideas'))+'</h2>'+preVote+'<p class="ynote"><b>'+T('Should this idea move forward? Vote Yes or No on each one.')+'</b></p><p class="ynote muted small">'+T('You can change your vote until the bubble closes.')+' '+rules(SEATS)+' '+T('Votes are private: no counts and no names.')+'</p><p class="ynote muted small">'+T('Each person shares one new idea a week, and can improve others’ ideas as often as they like.')+'</p>'+
    '<div class="ideas">'+(ideas.length?ideas.map(ideaCard).join(''):'<p class="empty">'+T('No ideas yet. Tick “Offer this as an idea” when you share a thought.')+'</p>')+'</div></section>'+
    rankSection(toRank)+
    '<section class="sect" style="padding-top:10px"><h2>'+T('Conversation')+'</h2><p class="muted small">'+T('Write on your own timetable, in your own language. Press Translate on any message to read it in yours.')+'</p>'+
    (open?'<div class="compose"><label for="cmp" class="small muted" id="cmpLabel">'+(replyTo?esc(T('Replying to a message'))+' · <a href="#" id="noReply">'+T('cancel')+'</a>':T('Share a thought'))+'</label><textarea id="cmp" dir="auto" maxlength="4000" placeholder="">'+esc(draft||'')+'</textarea><div class="row">'+(S.me.ideaShared?'<p class="small ideadone" style="margin:0">'+T('You’ve shared your idea for this week. You can still improve others’ ideas.')+'</p>':'<label class="check" style="margin:0"><input type="checkbox" id="cmpIdea"><span>'+T('Offer this as an idea')+'</span></label>')+'<button class="btn small" id="send">'+T('Send')+'</button></div><p class="msg" id="cmpMsg" role="status"></p></div>':'')+
    '<div class="thread">'+thread()+'</div></section>'+
    '<section class="sect" style="padding-top:0"><div class="refl"><div class="eyebrow">'+T('Shared by the whole bubble')+'</div><h2>'+T('Our reflection')+'</h2><p class="muted small">'+T('A few lines together, if you would like. Anyone in the bubble can edit.')+'</p>'+
    field('strongest',T('Our strongest ideas'),r.strongest,open)+field('differ',T('Where we differed'),r.differ,open)+field('open',T('What is still open'),r.open,open)+
    (open?'<p><button class="btn small" id="saveR">'+T('Save our reflection')+'</button> <button class="btn ghost" id="agree">'+(S.me.agreed?'✓ '+T('This reflects me'):T('This reflects me'))+'</button></p>':'')+
    '<p class="small muted">'+T('{agreed} of {active} who took part say it reflects them',{agreed:agreed,active:active})+(r.status==='submitted'?' · '+T('ready'):r.status==='published'?' · '+T('published'):'')+'</p><p class="msg" id="rMsg" role="status"></p>'+
    '</div>'+

    (open?'<p class="small" style="margin-top:26px"><a href="#" id="leave">'+T('Step out of this bubble')+'</a></p>':'')+'</section>';
    bind();
  }
  function field(k,label,v,open){return '<div class="field"><label for="r-'+k+'">'+label+'</label><textarea id="r-'+k+'" dir="auto" '+(open?'':'readonly')+'>'+esc(v)+'</textarea></div>'}
  function bind(){
    var send=document.getElementById('send');
    if(send)send.onclick=function(){var t=document.getElementById('cmp'),m=document.getElementById('cmpMsg');if(!t.value.trim())return;send.disabled=true;
      api('post',{body:t.value,parent_id:replyTo,is_idea:!!(document.getElementById('cmpIdea')||{}).checked}).then(function(j){send.disabled=false;if(j.ok){draft='';replyTo=null;load(j.notice)}else{m.className='msg err';m.textContent=errOf(j)}})};
    var cmp=document.getElementById('cmp');if(cmp)cmp.oninput=function(){draft=cmp.value};
    var nr=document.getElementById('noReply');if(nr)nr.onclick=function(e){e.preventDefault();replyTo=null;render()};
    root.querySelectorAll('[data-act]').forEach(function(b){b.onclick=function(){act(b.dataset.act,+b.dataset.id,b)}});
    var sr=document.getElementById('saveR');if(sr)sr.onclick=saveR;
    var rg=document.getElementById('showRegion');if(rg)rg.onchange=function(){rg.disabled=true;api('region',{on:rg.checked}).then(function(j){if(!j.ok)alert(T(j.error||''));load()})};
    var ag=document.getElementById('agree');if(ag)ag.onclick=function(){api('agree',{on:!S.me.agreed}).then(function(){load()})};
    var lv=document.getElementById('leave');if(lv)lv.onclick=function(e){e.preventDefault();if(confirm(T('Step out of this bubble?')))api('leave',{}).then(function(){load()})};
  }
  function saveR(){var m=document.getElementById('rMsg');var b={strongest:val('strongest'),differ:val('differ'),open:val('open'),version:S.circle.reflection.version};
    api('reflection',b).then(function(j){if(j.ok){S.circle.reflection.version=j.version;m.className='msg ok';m.textContent=T(j.notice||'Saved.');setTimeout(load,800)}else if(j._status===409){m.className='msg err';m.textContent=j.error;S.circle.reflection=Object.assign(S.circle.reflection,j.current);var mine=b;render();['strongest','differ','open'].forEach(function(k){var el=document.getElementById('r-'+k);if(el&&mine[k]!==j.current[k])el.value=j.current[k]+'\n\n— '+T('your edit')+' —\n'+mine[k]})}else{m.className='msg err';m.textContent=j.error}})}
  function val(k){var e=document.getElementById('r-'+k);return e?e.value:''}
  function act(a,id,btn){
    var p=S.posts.find(function(x){return x.id===id});
    if(a==='reply'){replyTo=id;render();document.getElementById('cmp').focus();return}
    if(a==='idea')return api('idea',{post_id:id,on:btn.dataset.on==='1'}).then(function(j){if(!j.ok)alert(errOf(j));load()});
    if(a==='vote')return api('vote',{post_id:id}).then(function(){load()});
    if(a==='rank'){var rk=btn.getAttribute('aria-pressed')==='true'?null:+btn.dataset.rank;btn.parentNode.querySelectorAll('button').forEach(function(x){x.disabled=true});return api('rank',{post_id:id,rank:rk}).then(function(j){if(!j.ok)alert(T(j.error||''));load()})}
    if(a==='choose'){var ch=btn.getAttribute('aria-pressed')==='true'?null:btn.dataset.choice;btn.parentNode.querySelectorAll('button').forEach(function(x){x.disabled=true});return api('choose',{post_id:id,choice:ch}).then(function(j){if(!j.ok)alert(j.error);load()})}
    if(a==='report'){var why=prompt(T('What felt wrong? (optional) The message is hidden straight away.'));if(why===null)return;return api('report',{post_id:id,reason:why}).then(function(j){alert(T(j.message||j.error));load()})}
    if(a==='improve'){var own=p&&p.mine&&!p.carried&&!p.rising&&!p.fromOpen;var nt=prompt(own?T('Edit your idea. It keeps its number, and everyone votes on it again.'):T('Write your improved version. It becomes a new idea, linked to this one.'),p?p.body:'');if(!nt)return;return api('improve',{post_id:id,body:nt}).then(function(j){if(!j.ok)alert(errOf(j));if(j.shareWithdrawn){shareMsg[id]='You edited this idea, so its public copy was withdrawn. You can share the new words.';sharing=null}load(j.notice)})}
    if(a==='object'){var rs=prompt(T('What is the weakness? Your reason travels with the idea, privately, so the next bubble can learn from it.'));if(!rs)return;return api('object',{post_id:id,reason:rs}).then(function(j){if(!j.ok)alert(j.error);load()})}
    if(a==='tr')return translate(p,btn);
    if(a==='sharebox'){sharing=id;delete shareMsg[id];render();var f=root.querySelector('[name="shas'+id+'"]');if(f)f.focus();return}
    if(a==='sharecancel'){sharing=null;render();return}
    if(a==='share'){var pick=root.querySelector('[name="shas'+id+'"]:checked'),sm=document.getElementById('shMsg'+id);
      if(!pick){sm.className='msg err';sm.textContent=T('Please choose how your idea is shown.');return}
      btn.disabled=true;sm.className='msg';sm.textContent=T('One moment…');return api('share',{post_id:id,as:pick.value,consent:true}).then(function(j){btn.disabled=false;if(j.ok){sharing=null;S.shares=S.shares||{};if(j.share)S.shares[id]=j.share;render();load()}else{sm.className='msg err';sm.textContent=T(j.error||'')}})}
    if(a==='unshare'){if(!confirm(T('Withdraw this idea from public view?')))return;btn.disabled=true;return api('unshare',{post_id:id}).then(function(j){if(j.ok){shareMsg[id]='Withdrawn. It comes off the public page within a minute.';if(S.shares)delete S.shares[id];render()}else alert(T(j.error||''));load()})}
    if(a==='copylink'){var sl=(S.shares||{})[id];if(!sl||!sl.link)return;var u=location.origin+sl.link;var done=function(){shareMsg[id]='Link copied.';render()};if(navigator.clipboard)navigator.clipboard.writeText(u).then(done,function(){prompt(T('Copy link'),u)});else prompt(T('Copy link'),u);return}
  }
  function translate(p,btn){
    if(trCache[p.id]){delete trCache[p.id];return render()}
    btn.textContent=T('Translating…');
    var target=readerLang;
    // 1) On-device translation where the browser offers it: free and private.
    var T=window.Translator,LD=window.LanguageDetector;
    var tryDevice=(T&&LD)?LD.create().then(function(d){return d.detect(p.body)}).then(function(r){var src=(r&&r[0]&&r[0].detectedLanguage)||'en';if(src===target)return p.body;return T.create({sourceLanguage:src,targetLanguage:target}).then(function(t){return t.translate(p.body)})}):Promise.reject();
    tryDevice.catch(function(){
      // 2) Server translation, when switched on.
      if(S.translateServer)return api('translate',{post_id:p.id,lang:target}).then(function(j){if(j.text)return j.text;throw 0});
      throw 0;
    }).then(function(t){trCache[p.id]=t;render()}).catch(function(){
      // 3) Fallback: an opt-in external translator in a new tab (the text leaves this page).
      if(confirm(T('Your browser cannot translate on this device. Open the message in Google Translate in a new tab? The text will be sent to Google.')))window.open('https://translate.google.com/?sl=auto&tl='+encodeURIComponent(target)+'&text='+encodeURIComponent(p.body)+'&op=translate','_blank','noopener');
      render();
    });
  }
  function load(notice){api('room').then(function(j){
    if(j._status===401){root.innerHTML='<section class="sect"><div class="card"><h1 style="font-size:30px">'+T('Please use your bubble link')+'</h1><p>'+T('Open the link in your bubble email to come in. It is yours alone.')+'</p></div></section>';return}
    var keep=document.getElementById('cmp');if(keep)draft=keep.value;
    var rv=['strongest','differ','open'].map(val);var editing=document.activeElement&&/^r-/.test(document.activeElement.id);
    S=j;if(editing)return;render();
    if(notice){var m=document.getElementById('cmpMsg');if(m){m.className='msg ok';m.textContent=T(notice)}}
  })}
  load();setInterval(function(){if(!document.hidden&&sharing===null&&!(document.activeElement&&document.activeElement.tagName==='TEXTAREA'))load()},30000);
})();
