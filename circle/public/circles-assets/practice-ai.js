// Practice bubble with four AIs (22 Nov 2026). Plain script: each step posts, then the server draws the bubble.
// While the AIs think, it asks for the next step until it is the visitor's turn again.
(function () {
  var live = document.getElementById('pxaLive'); if (!live) return;
  // After ?new=1 has cleared the old bubble, tidy the address so a reload never clears a new one (24 Nov 2026).
  try { var u = new URL(location.href); if (u.searchParams.get('new') === '1') { u.searchParams.delete('new'); history.replaceState(null, '', u.pathname + u.search + u.hash); } } catch (e) {}
  function api(b) {
    return fetch('/practice/ai/api', { method: 'POST', headers: { 'content-type': 'application/json' }, credentials: 'same-origin', body: JSON.stringify(b) })
      .then(function (r) { return r.json().catch(function () { return {}; }); });
  }
  function draw(j) { if (j && j.html) { live.innerHTML = j.html; if (j.busy) setTimeout(next, 300); } }
  var tries = 0;
  function next() {
    api({ op: 'next' }).then(function (j) {
      if (j.retry || j.wait) { tries++; if (tries < 6) setTimeout(next, j.wait ? 2500 : 4000); return; }
      tries = 0; draw(j);
    }).catch(function () { tries++; if (tries < 6) setTimeout(next, 4000); });
  }
  function msg(f, t, kind) {
    var m = f.querySelector('.msg'); if (!m) return;
    m.textContent = t || '';
    m.className = 'msg' + (t ? ' ' + (kind || 'need') : '');
  }
  function go(f, b) {
    var btn = f.querySelector('button[type=submit]'); if (btn) btn.disabled = true;
    var fail = f.getAttribute('data-m-fail') || live.getAttribute('data-err') || 'Sorry, please try again.';
    api(b).then(function (j) {
      if (btn) btn.disabled = false;
      if (j.ok) { draw(j); window.scrollTo({ top: live.getBoundingClientRect().top + scrollY - 20, behavior: 'smooth' }); }
      else { msg(f, j.error || fail, 'err'); if (window.turnstile) try { window.turnstile.reset(); } catch (e) {} }
    }).catch(function () { if (btn) btn.disabled = false; msg(f, fail, 'err'); });
  }
  function placeName(f, r) {
    return f.getAttribute('data-m-' + r) || ({ 1: '1st', 2: '2nd', 3: '3rd' }[r] || r);
  }
  function flagMissing(f, missing) {
    var notPicked = f.getAttribute('data-m-not-picked') || 'not picked yet';
    f.querySelectorAll('.rksum [data-r]').forEach(function (sp) {
      var r = sp.getAttribute('data-r');
      var c = f.querySelector('input[name=r' + r + ']:checked');
      var b = sp.querySelector('b');
      if (c) {
        sp.classList.remove('miss');
        if (b) b.textContent = c.closest('.rk').querySelector('.badge').textContent;
      } else {
        sp.classList.add('miss');
        if (b) b.textContent = notPicked;
      }
    });
    f.querySelectorAll('.pkb').forEach(function (lab) {
      var inp = lab.querySelector('input');
      var r = inp && inp.name ? inp.name.replace(/^r/, '') : '';
      lab.classList.toggle('need', missing.indexOf(r) !== -1);
    });
    var text = missing.length === 1
      ? (f.getAttribute('data-m-missing') || 'Pick your {place} choice too, then save.').replace('{place}', placeName(f, missing[0]))
      : (f.getAttribute('data-m-rank') || 'Please pick your 1st, 2nd and 3rd.');
    msg(f, text, 'need');
    var sum = f.querySelector('.rksum');
    if (sum) {
      var still = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
      try { sum.scrollIntoView({ behavior: still ? 'auto' : 'smooth', block: 'center' }); } catch (e) {}
    }
  }
  document.addEventListener('submit', function (e) {
    var f = e.target, fd = new FormData(f); e.preventDefault();
    if (f.id === 'pxaStart') {
      if (!f.querySelector('[name=consent]').checked) return msg(f, f.getAttribute('data-m-age') || 'Please confirm you are 18 or over.');
      if (!/\S+@\S+\.\S+/.test(fd.get('email') || '')) return msg(f, f.getAttribute('data-m-email') || 'Please enter your email for the certificate.');
      go(f, { op: 'start', lang: document.documentElement.lang || '', name: fd.get('name'), email: fd.get('email'), region: fd.get('region') || '', sector: fd.get('sector') || '', consent: true, website: fd.get('website') || '', 'cf-turnstile-response': fd.get('cf-turnstile-response') || '' });
    } else if (f.id === 'pxaIdea') go(f, { op: 'idea', body: fd.get('body') });
    else if (f.id === 'pxaReply') go(f, { op: 'reply', body: fd.get('body') });
    else if (f.id === 'pxaFeedback') go(f, { op: 'feedback', body: fd.get('body') });
    else if (f.id === 'pxaRank') {
      var k = +f.getAttribute('data-k') || 3, rb = { op: 'rank' }, missing = [];
      for (var r = 1; r <= k; r++) { var v = fd.get('r' + r); if (!v) missing.push(String(r)); rb['r' + r] = v; }
      if (missing.length) { flagMissing(f, missing); return; }
      go(f, rb);
    }
    else if (f.id === 'pxaVote') { var b = { op: 'vote' }; fd.forEach(function (v, k) { b[k] = v; }); go(f, b); }
  });
  // 1st, 2nd and 3rd: one place per idea and one idea per place, with a live summary (t1130).
  document.addEventListener('change', function (e) {
    var i = e.target, f = i.form; if (!f || f.id !== 'pxaRank' || i.type !== 'radio') return;
    var card = i.closest('.rk');
    if (card) card.querySelectorAll('input[type=radio]').forEach(function (o) { if (o !== i) o.checked = false; });
    f.querySelectorAll('.rk').forEach(function (c) { c.classList.toggle('picked', !!c.querySelector('input:checked')); });
    f.querySelectorAll('.rksum [data-r]').forEach(function (sp) {
      var c = f.querySelector('input[name=r' + sp.getAttribute('data-r') + ']:checked');
      sp.classList.remove('miss');
      sp.querySelector('b').textContent = c ? (c.closest('.rk').querySelector('.badge').textContent) : '—';
    });
    f.querySelectorAll('.pkb.need').forEach(function (lab) { lab.classList.remove('need'); });
    msg(f, '');
  });
  // Close button at the foot of each dropdown: fold it and bring its heading back into view (t1217u).
  document.addEventListener('click', function (e) {
    var c = e.target.closest('[data-close]'); if (!c) return;
    var d = c.closest('details'); if (!d) return;
    d.open = false;
    var sm = d.querySelector('summary'), still = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (sm) { var top = sm.getBoundingClientRect().top; if (top < 0 || top > innerHeight) sm.scrollIntoView({ behavior: still ? 'auto' : 'smooth', block: 'start' }); try { sm.focus({ preventScroll: true }); } catch (x) {} }
  });
  document.addEventListener('click', function (e) {
    var s = e.target.closest('[data-skip]'); if (!s) return;
    var f = s.closest('form'); go(f, { op: s.getAttribute('data-skip'), body: '' });
  });
  if (live.querySelector('[data-next]')) next();
})();
