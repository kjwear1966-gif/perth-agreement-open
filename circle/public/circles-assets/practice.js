// Practice round page (22 Nov 2026). Plain script: join, write, support, finish, share, feedback, and a quiet refresh.
(function () {
  var P = window.PX || {}, live = document.getElementById('pxLive');
  var T = function (s) { return (window.CX_T && window.CX_T[s]) || s; };
  function api(op, body) {
    return fetch('/practice/api/' + op + '?lang=' + (P.lang || 'en'), { method: 'POST', headers: { 'content-type': 'application/json' }, credentials: 'same-origin', body: JSON.stringify(Object.assign({ lang: P.lang }, body || {})) })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { j._status = r.status; return j; }); });
  }
  function msg(form, text) { var m = form && form.querySelector('.msg'); if (m) m.textContent = text || ''; }
  var busy = false;
  function refresh(force) {
    if (!live || busy) return;
    fetch('/practice/api/state?lang=' + (P.lang || 'en'), { credentials: 'same-origin' }).then(function (r) { return r.json(); }).then(function (s) {
      if (!s || !s.html) return;
      if (!force && s.v === P.v) return;
      var ta = live.querySelector('textarea'), keep = ta && ta.value, focus = ta && document.activeElement === ta;
      if (!force && keep && keep.trim()) return; // never wipe someone's half-written idea
      P.v = s.v; live.innerHTML = s.html;
      if (window.turnstile && live.querySelector('.cf-turnstile')) { try { window.turnstile.render(live.querySelector('.cf-turnstile')); } catch (e) {} }
      var nta = live.querySelector('textarea'); if (nta && keep) { nta.value = keep; if (focus) nta.focus(); }
    }).catch(function () {});
  }
  if (live) setInterval(function () { if (!document.hidden) refresh(false); }, 8000);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) refresh(false); });

  document.addEventListener('submit', function (e) {
    var f = e.target;
    if (f.id === 'pxJoin') {
      e.preventDefault();
      var fd = new FormData(f), b = { name: fd.get('name'), consent: f.querySelector('[name=consent]').checked, website: fd.get('website') || '', 'cf-turnstile-response': fd.get('cf-turnstile-response') || '' };
      if (!b.consent) { msg(f, T('Please confirm you are 18 or over.')); return; }
      busy = true; f.querySelector('button[type=submit]').disabled = true;
      api('join', b).then(function (j) { busy = false; f.querySelector('button[type=submit]').disabled = false;
        if (j.ok) { refresh(true); location.hash = 'play'; } else { msg(f, j.error || 'Sorry, please try again.'); if (window.turnstile) try { window.turnstile.reset(); } catch (x) {} } });
    } else if (f.id === 'pxPost') {
      e.preventDefault();
      var body = f.querySelector('textarea').value;
      if (body.trim().length < 3) { msg(f, T('Please write your idea first.')); return; }
      busy = true; f.querySelector('button').disabled = true;
      api('post', { body: body }).then(function (j) { busy = false; if (j.ok) { f.querySelector('textarea').value = ''; refresh(true); } else { f.querySelector('button').disabled = false; msg(f, j.error); } });
    } else if (f.id === 'pxFeedback') {
      e.preventDefault();
      var fb = new FormData(f);
      api('feedback', { body: fb.get('body'), website: fb.get('website') || '' }).then(function (j) { if (j.ok) { f.reset(); msg(f, j.message); } else msg(f, j.error); });
    }
  });
  document.addEventListener('click', function (e) {
    var el = e.target.closest('button'); if (!el) return;
    if (el.hasAttribute('data-choose')) { var ch = el.getAttribute('data-choice'); if (el.getAttribute('aria-pressed') === 'true') ch = ''; el.parentNode.querySelectorAll('button').forEach(function (x) { x.disabled = true; }); api('choose', { post_id: el.getAttribute('data-choose'), choice: ch }).then(function () { refresh(true); }); return; }
    if (el.hasAttribute('data-support')) { el.disabled = true; api('support', { post_id: el.getAttribute('data-support') }).then(function () { refresh(true); }); }
    else if (el.hasAttribute('data-finish')) { el.disabled = true; api('finish').then(function (j) { if (!j.ok && j.error) alert(j.error); refresh(true); }); }
    else if (el.hasAttribute('data-again')) { el.disabled = true; api('again').then(function () { refresh(true); }); }
    else if (el.hasAttribute('data-share')) {
      var url = el.getAttribute('data-url') || (location.origin + '/practice'), text = el.getAttribute('data-text') || document.title;
      if (navigator.share) navigator.share({ title: document.title, text: text, url: url }).catch(function () {});
      else if (navigator.clipboard) navigator.clipboard.writeText(url).then(function () { var o = el.textContent; el.textContent = T('Link copied'); setTimeout(function () { el.textContent = o; }, 2200); });
      else prompt('', url);
    }
  });
})();
