// The practice round (22 Nov 2026, Kevin: "a test model open for everyone ... give them a pre-start certificate").
// A separate space at /practice, on its own tables (px_*). It never reads or writes the real bubbles (cx_*):
// no real sign-ups, weeks, rising ideas, published ideas, records or the 1 January draw.
// Fast cycle: bubbles of 3 to 5 form as soon as people are waiting, members write one idea each, support the
// ideas they think should go forward (a majority moves an idea forward), and the bubble fades within the hour.
// Members who wrote and finished voting are awarded the Founding Participant certificate (practice-cert.js).
// Same safeguards as the real bubbles: Turnstile, 18 and over, rate limits, screening with a human look at
// anything held, and nobody outside a bubble ever sees how it voted. No email is needed.
// Off in production unless PRACTICE_ROUND=on (on in previews and tests).
import crypto from 'node:crypto';
import { send, ipKey, limited, clean, isAdmin, cookies } from '../core.js';
import { turnstileOk, newToken, postId } from './guard.js';
import { screen } from './screen.js';
import { t, phrases } from './i18n.js';
import { layout, esc, qbox } from './pages.js';
import * as C from './practice-cert.js';

export const practiceOn = () => process.env.VERCEL_ENV !== 'production' || process.env.PRACTICE_ROUND === 'on';
const testMode = () => process.env.CIRCLES_TEST_MODE === '1' && process.env.VERCEL_ENV !== 'production';
const num = (k, d) => { const v = parseFloat(process.env[k]); return Number.isFinite(v) && v > 0 ? v : d; };
export const TIMING = () => ({ waitSec: num('PX_WAIT_SEC', 60), writeMin: num('PX_WRITE_MIN', 15), bubbleMin: num('PX_BUBBLE_MIN', 45), seenMin: num('PX_SEEN_MIN', 10) });
export const majorityOf = n => Math.floor(n / 2) + 1;
const COOKIE = 'px_s';
const hashTok = tok => crypto.createHash('sha256').update('px:' + tok).digest('hex');

// ---------- schema ----------
const done = new WeakSet();
export async function practiceSchema(q) {
  if (done.has(q)) return;
  for (const s of [
`CREATE TABLE IF NOT EXISTS px_bubbles(id SERIAL PRIMARY KEY, size INT NOT NULL, status TEXT NOT NULL DEFAULT 'open',
  formed_at TIMESTAMPTZ NOT NULL DEFAULT now(), ends_at TIMESTAMPTZ NOT NULL, faded_at TIMESTAMPTZ)`,
`CREATE TABLE IF NOT EXISTS px_people(id SERIAL PRIMARY KEY, token_hash TEXT UNIQUE NOT NULL, name TEXT NOT NULL, lang TEXT,
  status TEXT NOT NULL DEFAULT 'waiting', bubble_id INT REFERENCES px_bubbles(id) ON DELETE SET NULL,
  waiting_since TIMESTAMPTZ NOT NULL DEFAULT now(), seen_at TIMESTAMPTZ NOT NULL DEFAULT now(), sim BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now())`,
`CREATE INDEX IF NOT EXISTS px_people_wait ON px_people(status, waiting_since)`,
`CREATE TABLE IF NOT EXISTS px_members(id SERIAL PRIMARY KEY, bubble_id INT NOT NULL REFERENCES px_bubbles(id) ON DELETE CASCADE,
  person_id INT NOT NULL REFERENCES px_people(id) ON DELETE CASCADE, label TEXT NOT NULL, voted_at TIMESTAMPTZ, UNIQUE(bubble_id, person_id))`,
`CREATE TABLE IF NOT EXISTS px_posts(id SERIAL PRIMARY KEY, bubble_id INT NOT NULL REFERENCES px_bubbles(id) ON DELETE CASCADE,
  member_id INT UNIQUE NOT NULL REFERENCES px_members(id) ON DELETE CASCADE, body TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'visible',
  reason TEXT, forward BOOLEAN, created_at TIMESTAMPTZ NOT NULL DEFAULT now())`,
`CREATE TABLE IF NOT EXISTS px_votes(bubble_id INT NOT NULL REFERENCES px_bubbles(id) ON DELETE CASCADE,
  member_id INT NOT NULL REFERENCES px_members(id) ON DELETE CASCADE, post_id INT NOT NULL REFERENCES px_posts(id) ON DELETE CASCADE,
  PRIMARY KEY(member_id, post_id))`,
`CREATE TABLE IF NOT EXISTS px_certs(id SERIAL PRIMARY KEY, code TEXT UNIQUE NOT NULL, person_id INT UNIQUE REFERENCES px_people(id) ON DELETE SET NULL,
  name TEXT NOT NULL, awarded_at TIMESTAMPTZ NOT NULL DEFAULT now(), bubble_id INT REFERENCES px_bubbles(id) ON DELETE SET NULL, sim BOOLEAN NOT NULL DEFAULT FALSE)`,
`CREATE TABLE IF NOT EXISTS px_feedback(id SERIAL PRIMARY KEY, body TEXT NOT NULL, lang TEXT, phase TEXT, status TEXT NOT NULL DEFAULT 'new',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now())`,
// Yes / No voting (22 Nov 2026): a row is a vote; yes=FALSE is a No. Only Yes counts toward the majority.
`ALTER TABLE px_votes ADD COLUMN IF NOT EXISTS yes BOOLEAN NOT NULL DEFAULT TRUE`
  ]) await q(s);
  done.add(q);
}

// ---------- the cycle ----------
/** Form bubbles from people waiting: five at once, or three or four once the first has waited PX_WAIT_SEC. */
export async function formBubbles(q, { now = new Date(), T = TIMING() } = {}) {
  let formed = 0;
  const step = async min => (await q(`WITH pick AS (
      SELECT id FROM px_people WHERE status='waiting' AND seen_at > $1::timestamptz - ($2 || ' minutes')::interval
      ORDER BY waiting_since, id LIMIT 5 FOR UPDATE SKIP LOCKED),
    n AS (SELECT count(*)::int c FROM pick),
    b AS (INSERT INTO px_bubbles(size, formed_at, ends_at) SELECT c, $1::timestamptz, $1::timestamptz + ($3 || ' minutes')::interval FROM n WHERE c >= $4 RETURNING id),
    lab AS (SELECT p.id, chr(64 + (row_number() OVER (ORDER BY p.id))::int) label FROM pick p),
    m AS (INSERT INTO px_members(bubble_id, person_id, label) SELECT b.id, lab.id, lab.label FROM b, lab RETURNING bubble_id, person_id)
    UPDATE px_people SET status='seated', bubble_id=m.bubble_id FROM m WHERE px_people.id=m.person_id RETURNING m.bubble_id`,
    [now.toISOString(), String(T.seenMin), String(T.bubbleMin), min])).length;
  for (let i = 0; i < 50; i++) { const k = await step(5); if (!k) break; formed++; }
  const oldest = (await q(`SELECT min(waiting_since) w, count(*)::int n FROM px_people WHERE status='waiting' AND seen_at > $1::timestamptz - ($2 || ' minutes')::interval`, [now.toISOString(), String(T.seenMin)]))[0];
  if (oldest.n >= 3 && oldest.w && +now - +new Date(oldest.w) >= T.waitSec * 1000 && await step(3)) formed++;
  return formed;
}
const votingOpen = (b, wrote, size, now, T) => wrote >= size || +now >= +new Date(b.formed_at) + T.writeMin * 60e3;
/** Fade bubbles whose time is up or where every member has finished; mark ideas a majority moved forward; award certificates. */
export async function fadeBubbles(q, { now = new Date() } = {}) {
  const due = await q(`SELECT b.* FROM px_bubbles b WHERE b.status='open' AND (b.ends_at <= $1::timestamptz
    OR NOT EXISTS (SELECT 1 FROM px_members m WHERE m.bubble_id=b.id AND m.voted_at IS NULL))`, [now.toISOString()]);
  let awarded = 0;
  for (const b of due) {
    const u = await q(`UPDATE px_bubbles SET status='faded', faded_at=$2 WHERE id=$1 AND status='open' RETURNING id`, [b.id, now.toISOString()]);
    if (!u.length) continue; // another request faded it
    await q(`UPDATE px_posts p SET forward = (SELECT count(*) FROM px_votes v WHERE v.post_id=p.id AND v.yes) >= $2 WHERE p.bubble_id=$1`, [b.id, majorityOf(b.size)]);
    const finishers = await q(`SELECT m.id, p.id person_id, p.name, p.sim FROM px_members m JOIN px_people p ON p.id=m.person_id
      WHERE m.bubble_id=$1 AND m.voted_at IS NOT NULL AND EXISTS (SELECT 1 FROM px_posts x WHERE x.member_id=m.id AND x.status<>'hidden')`, [b.id]);
    for (const d of finishers) {
      for (let i = 0; i < 5; i++) {
        const r = await q(`INSERT INTO px_certs(code, person_id, name, awarded_at, bubble_id, sim) VALUES($1,$2,$3,$4,$5,$6)
          ON CONFLICT DO NOTHING RETURNING id`, [C.newCode(), d.person_id, d.name, now.toISOString(), b.id, !!d.sim]);
        if (r.length) { awarded++; break; }
        if ((await q(`SELECT 1 FROM px_certs WHERE person_id=$1`, [d.person_id])).length) break; // already has one
      }
    }
    await q(`UPDATE px_people SET status='done' WHERE bubble_id=$1 AND status='seated'`, [b.id]);
  }
  return { faded: due.length, awarded };
}
export async function practiceTick(q, opts = {}) {
  const f = await fadeBubbles(q, opts);
  const formed = await formBubbles(q, opts);
  return { ...f, formed };
}

// ---------- who is asking ----------
async function personFromReq(req, q) {
  const tok = cookies(req)[COOKIE];
  if (!tok || !/^[A-Za-z0-9_-]{20,64}$/.test(tok)) return null;
  const r = await q(`SELECT * FROM px_people WHERE token_hash=$1`, [hashTok(tok)]);
  return r[0] || null;
}
function setCookie(res, tok) {
  const secure = process.env.VERCEL ? '; Secure' : '';
  res.setHeader('Set-Cookie', `${COOKIE}=${tok}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${30 * 86400}${secure}`);
}
async function newPerson(q, { name, lang, sim = false, now = new Date() }) {
  const tok = newToken();
  const r = await q(`INSERT INTO px_people(token_hash, name, lang, sim, waiting_since, seen_at, created_at) VALUES($1,$2,$3,$4,$5,$5,$5) RETURNING *`, [hashTok(tok), name, lang, sim, now.toISOString()]);
  return { person: r[0], tok };
}

/** Everything the page needs for one person, in one object. Only their own bubble is ever included. */
export async function stateFor(q, p, { now = new Date(), T = TIMING() } = {}) {
  const live = (await q(`SELECT count(*)::int n FROM px_people WHERE status IN ('waiting','seated') AND seen_at > $1::timestamptz - ($2 || ' minutes')::interval`, [now.toISOString(), String(T.seenMin)]))[0].n;
  const waiting = (await q(`SELECT count(*)::int n FROM px_people WHERE status='waiting' AND seen_at > $1::timestamptz - ($2 || ' minutes')::interval`, [now.toISOString(), String(T.seenMin)]))[0].n;
  const cert = p ? (await q(`SELECT code, name, awarded_at FROM px_certs WHERE person_id=$1`, [p.id]))[0] || null : null;
  const s = { phase: p ? p.status : 'new', name: p?.name || '', live, waiting, cert };
  if (!p || !p.bubble_id || p.status === 'waiting') return s;
  const b = (await q(`SELECT * FROM px_bubbles WHERE id=$1`, [p.bubble_id]))[0];
  if (!b) return { ...s, phase: 'new' };
  const members = await q(`SELECT m.id, m.label, m.person_id, m.voted_at FROM px_members m WHERE m.bubble_id=$1 ORDER BY m.label`, [b.id]);
  const me = members.find(m => m.person_id === p.id);
  const posts = await q(`SELECT x.id, x.member_id, x.body, x.status, x.forward, m.label FROM px_posts x JOIN px_members m ON m.id=x.member_id WHERE x.bubble_id=$1 ORDER BY x.created_at, x.id`, [b.id]);
  const mine = me ? await q(`SELECT post_id, yes FROM px_votes WHERE member_id=$1`, [me.id]) : [];
  const choiceOf = id => { const v = mine.find(r => r.post_id === id); return v ? (v.yes ? 'yes' : 'no') : null; };
  const wrote = posts.filter(x => x.status !== 'hidden').length;
  const seen = posts.filter(x => x.status === 'visible' || x.member_id === me?.id);
  return { ...s, phase: b.status === 'faded' ? 'faded' : 'bubble',
    bubble: { id: b.id, size: b.size, majority: majorityOf(b.size), formed_at: b.formed_at, ends_at: b.ends_at,
      voteFrom: new Date(+new Date(b.formed_at) + T.writeMin * 60e3).toISOString(), votingOpen: b.status === 'faded' || votingOpen(b, wrote, b.size, now, T) },
    me: me ? { label: me.label, wrote: posts.some(x => x.member_id === me.id), finished: !!me.voted_at } : null,
    members: members.map(m => ({ label: m.label, you: m.person_id === p.id, wrote: posts.some(x => x.member_id === m.id), finished: !!m.voted_at })),
    posts: seen.map(x => ({ id: x.id, label: x.label, body: x.body, mine: x.member_id === me?.id, held: x.status === 'held', choice: choiceOf(x.id), forward: b.status === 'faded' ? !!x.forward : undefined })) };
}

// ---------- pages ----------
const PX_CSS = `
.pxe{font:600 12.5px var(--sans);letter-spacing:.2em;text-transform:uppercase;color:#8a6718;margin:0 0 12px}
.pxsteps{display:grid;grid-template-columns:repeat(4,1fr);gap:16px;margin:34px auto 0;max-width:900px}
.pxsteps .step{padding:22px 14px}.pxsteps h3{font-size:19px;margin:8px 0 6px}.pxsteps p{font-size:14.5px;margin:0;color:#3b4652}
.pxcert{max-width:1000px;margin:0 auto}.pxcap{max-width:620px;margin:16px auto 0;font-size:15px;color:#3b4652}
.pxlive{max-width:680px;margin:0 auto}
.pxmembers{display:flex;flex-wrap:wrap;justify-content:center;gap:8px;margin:14px 0 6px}
.pxmembers span{border:1px solid var(--line);border-radius:999px;padding:5px 14px;font-size:14px;background:#fff}
.pxmembers span.y{border-color:var(--gold);font-weight:600}
.pxidea{background:#fff;border:1px solid var(--soft);border-radius:10px;padding:16px 18px;margin:12px auto;text-align:start;max-width:600px}
.pxidea .pxwho{font:600 12px var(--sans);letter-spacing:.14em;text-transform:uppercase;color:#8a6718;margin-bottom:6px}
.pxidea p{margin:0;white-space:pre-wrap;overflow-wrap:anywhere}
.pxidea .act{margin-top:10px;text-align:center}
.pxidea.fw{border-color:var(--gold);box-shadow:0 0 0 2px rgba(184,137,43,.18)}
.pxtag{display:inline-block;font:600 12px var(--sans);letter-spacing:.08em;color:#2f6b4f;margin-top:8px}
.pxnote{font-size:14.5px;color:#3b4652;margin:10px auto;max-width:560px}
.pxfb{max-width:560px;margin:0 auto}.pxfb textarea{min-height:80px}
.pxwait{font-family:var(--serif);font-size:42px;color:var(--gold);margin:6px 0 0}
.pxactions{display:flex;gap:12px;justify-content:center;align-items:center;flex-wrap:wrap;margin:22px 0 6px}.pxactions .btn{line-height:1.25}
@media (max-width:760px){.pxsteps{grid-template-columns:1fr 1fr}}
@media (max-width:420px){.pxsteps{grid-template-columns:1fr}}`;
const T_ = (s, lang, v) => esc(t(s, lang, v));

export function practicePage({ lang, turnstileKey, state }) {
  const sample = C.certHtml({ name: 'Your Name', date: '', code: '', sample: true });
  const body = `<style>${C.CERT_CSS}${PX_CSS}</style>
<section class="sect" style="padding-bottom:16px">
 <p class="pxe">${T_('Practice round · real bubbles open 1 January 2027', lang)}</p>
 <h1>${T_('Try a practice round', lang)}</h1>
 <p class="lead">${T_('Join a few people from anywhere in the world, on the real question. Share an idea, read theirs, and vote Yes or No on each. It takes less than an hour.', lang)}</p>
 ${qbox(lang)}
 <div class="pxsteps">
  <div class="step"><div class="n">1</div><h3>${T_('Join', lang)}</h3><p>${T_('Add a name for your certificate if you like. Your practice bubble begins as soon as a few people are here.', lang)}</p></div>
  <div class="step"><div class="n">2</div><h3>${T_('Write', lang)}</h3><p>${T_('Share one idea on the question. Everyone is anonymous.', lang)}</p></div>
  <div class="step"><div class="n">3</div><h3>${T_('Vote', lang)}</h3><p>${T_('Vote Yes or No on each idea.', lang)} ${T_('When a majority of the bubble agrees, the idea moves forward.', lang)}</p></div>
  <div class="step"><div class="n">4</div><h3>${T_('Certificate', lang)}</h3><p>${T_('When your bubble fades, you are awarded the Founding Participant certificate.', lang)}</p></div>
 </div>
</section>
<section class="sect" id="play" style="padding-top:24px"><div class="pxlive" id="pxLive" aria-live="polite">${liveHtml(state, { lang, turnstileKey })}</div></section>
<section class="sect" id="certificate" style="padding-top:20px">
 <h2>${T_('The Founding Participant certificate', lang)}</h2>
 <p class="pxcap" style="margin:0 auto 22px">${T_('Awarded on completing a practice bubble, before Day 1. This is a sample.', lang)}</p>
 <div class="pxcert">${sample}</div>
 <p class="pxcap">${T_('Yours carries your name, the date you complete your practice bubble, and its own number that anyone can check.', lang)}</p>
</section>
<section class="sect" style="padding-top:20px">
 <div class="card pxfb"><h2 style="font-size:26px;margin-top:0">${T_('How was it?', lang)}</h2>
  <p class="muted small" style="margin:0 0 12px">${T_('Anything unclear, or anything you liked? A line or two helps.', lang)}</p>
  <form id="pxFeedback"><div class="field"><label class="vh" for="fb">${T_('Your feedback', lang)}</label><textarea id="fb" name="body" maxlength="1000" required></textarea></div>
  <div class="hp" aria-hidden="true"><label>Website <input name="website" tabindex="-1" autocomplete="off"></label></div>
  <button class="btn small" type="submit">${T_('Send feedback', lang)}</button><p class="msg" role="status" aria-live="polite"></p></form></div>
</section>`;
  return layout({ title: 'Practice round', body, lang, current: 'practice', noindex: true, clientPhrases: true,
    scripts: `${turnstileKey ? '<script src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer></script>' : ''}<script>window.PX=${JSON.stringify({ lang, v: verOf(state) }).replace(/</g, '\\u003c')}</script><script src="/circles-assets/practice.js" defer></script><script>${C.CANVAS_JS}</script>` });
}
export const verOf = s => [s.phase, s.waiting, s.bubble?.votingOpen, (s.members || []).map(m => `${m.wrote ? 1 : 0}${m.finished ? 1 : 0}`).join(''), (s.posts || []).map(p => p.id + (p.choice ? p.choice[0] : '') + (p.held ? 'h' : '')).join('.'), s.cert?.code || ''].join('|');
const mins = (to, now = Date.now()) => Math.max(1, Math.ceil((+new Date(to) - now) / 60e3));

/** Big Yes / No buttons: the reader's own choice only, never counts or names. Shared look with the real bubble room. */
export function yesNo(id, choice, lang, attr) {
  return `<div class="yn" role="group" aria-label="${T_('Should this idea move forward?', lang)}"><button type="button" class="ynb yes${choice === 'yes' ? ' on' : ''}" ${attr}="${id}" data-choice="yes" aria-pressed="${choice === 'yes'}"><span aria-hidden="true">👍</span> ${T_('Yes', lang)}</button><button type="button" class="ynb no${choice === 'no' ? ' on' : ''}" ${attr}="${id}" data-choice="no" aria-pressed="${choice === 'no'}"><span aria-hidden="true">👎</span> ${T_('No', lang)}</button></div>`;
}

export function liveHtml(s, { lang, turnstileKey, now = Date.now() }) {
  const certBtn = s.cert ? `<p style="margin:18px 0 0"><a class="btn" href="/practice/certificate/${esc(s.cert.code)}">${T_('See my certificate', lang)}</a></p>` : '';
  if (s.phase === 'new') return `<div class="card">
  <h2 style="margin-top:0">${T_('Join a practice Thought Bubble', lang)}</h2>
  <p class="muted small" style="margin:0 0 18px">${T_('Free, open to anyone 18 or over, anywhere in the world. No email needed.', lang)}</p>
  <form id="pxJoin" novalidate>
   <div class="field"><label for="px-name">${T_('Your name, as it should appear on your certificate', lang)} <span class="muted">${T_('(optional)', lang)}</span></label><input id="px-name" name="name" maxlength="60" autocomplete="name"><div class="hint">${T_('Only on your certificate. Your bubble is anonymous.', lang)}</div></div>
   <label class="check"><input type="checkbox" name="consent" required><span>${T_('I am 18 or over.', lang)} ${T_('We keep only the name you choose and what you write here, for the practice round. Practice ideas are never published.', lang)} <a href="/circles/privacy">${T_('Privacy', lang)}</a></span></label>
   <div class="hp" aria-hidden="true"><label>Website <input name="website" tabindex="-1" autocomplete="off"></label></div>
   ${turnstileKey ? `<div class="cf-turnstile" data-sitekey="${esc(turnstileKey)}" data-appearance="interaction-only" style="display:flex;justify-content:center;margin:8px 0"></div>` : ''}
   <div style="margin-top:14px"><button class="btn" type="submit">${T_('Join a practice Thought Bubble', lang)}</button></div>
   <p class="msg" role="status" aria-live="polite"></p>
  </form>
  ${s.live ? `<p class="tiny" style="margin:16px 0 0">${T_('{n} people practising now', lang, { n: s.live })}</p>` : ''}</div>`;
  if (s.phase === 'waiting') return `<div class="card">
  <h2 style="margin-top:0">${T_('Gathering your bubble', lang)}</h2>
  <p>${s.name ? T_('Welcome, {name}.', lang, { name: s.name }) : T_('Welcome.', lang)} ${T_('Your practice bubble begins as soon as a few people are here. Keep this page open and you will be brought in.', lang)}</p>
  <p class="pxwait" aria-label="${T_('{n} waiting now', lang, { n: s.waiting })}">${esc(s.waiting)}</p><p class="tiny" style="margin:0">${T_('waiting now', lang)}</p>
  <p class="pxnote">${T_('Bring a friend: share this page and you may share a bubble.', lang)}</p>
  <div class="pxactions"><button class="btn ghost" type="button" data-share>${T_('Share this page', lang)}</button></div>${certBtn}</div>`;
  const b = s.bubble, me = s.me || {};
  const members = `<div class="pxmembers">${s.members.map(m => `<span class="${m.you ? 'y' : ''}">${T_('Member {x}', lang, { x: String(m.label).charCodeAt(0) - 64 })}${m.you ? ' · ' + T_('you', lang) : ''}${m.finished ? ' ✓' : ''}</span>`).join('')}</div>`;
  const ideas = s.posts.map(p => `<div class="pxidea${p.forward ? ' fw' : ''}"><div class="pxwho">${p.mine ? T_('Your idea', lang) : T_('An idea', lang)}</div><p dir="auto">${esc(p.body)}</p>
   ${p.held ? `<p class="pxnote" style="margin:8px 0 0">${T_('Your idea is waiting for a quick look before others see it.', lang)}</p>` : ''}
   ${s.phase === 'faded' ? (p.forward ? `<div class="pxtag">${T_('Moved forward by a majority', lang)}</div>` : '')
     : b.votingOpen && me.wrote && !me.finished && !p.held ? yesNo(p.id, p.choice, lang, 'data-choose') : ''}</div>`).join('');
  if (s.phase === 'faded') {
    const fw = s.posts.filter(p => p.forward).length;
    return `<div class="card" style="max-width:680px"><h2 style="margin-top:0">${T_('Your bubble has faded', lang)}</h2>
   <p>${fw ? T_('A majority of your bubble moved these ideas forward. In the real round, ideas that move forward go on to fresh bubbles.', lang) : T_('No idea had a majority this time. In the real round, ideas that move forward go on to fresh bubbles.', lang)}</p>
   ${s.cert ? `<p style="font-family:var(--serif);font-size:22px;margin:18px 0 0">${T_('You have been awarded the Founding Participant certificate.', lang)}</p>${certBtn}`
     : `<p class="pxnote">${T_('The certificate is awarded to members who share an idea and finish voting. You are welcome to join another practice bubble.', lang)}</p>`}
   <div class="pxactions"><button class="btn ghost" type="button" data-again>${T_('Join another practice Thought Bubble', lang)}</button></div></div>
   <h3 style="margin-top:34px">${T_('Your bubble’s ideas', lang)}</h3>${ideas || `<p class="pxnote">${T_('No ideas were shared.', lang)}</p>`}`;
  }
  let task;
  if (!me.wrote) task = `<form id="pxPost" class="card" style="max-width:600px"><h3 style="margin-top:0">${T_('Share one idea', lang)}</h3>
   <p class="pxnote">${T_('Write one idea on the question, in any language. Keep it short and clear.', lang)}</p>
   <p class="pxnote">${T_('Ideas in any language are welcome. Until automatic translation is switched on, include an English version if you can.', lang)}</p>
   <div class="field" style="max-width:none"><label class="vh" for="px-idea">${T_('Your idea', lang)}</label><textarea id="px-idea" name="body" maxlength="600" required dir="auto"></textarea><div class="hint">${T_('Up to 600 characters.', lang)}</div></div>
   <button class="btn" type="submit">${T_('Share my idea', lang)}</button><p class="msg" role="status" aria-live="polite"></p></form>`;
  else if (!b.votingOpen) task = `<p class="pxnote">${T_('Thank you. Voting opens when everyone has shared an idea, or in {m} minutes.', lang, { m: mins(b.voteFrom, now) })}</p>`;
  else if (!me.finished) task = `<p class="pxnote"><b>${T_('Should this idea move forward? Vote Yes or No on each one.', lang)}</b> ${T_('You can change your vote until you press “I have finished”.', lang)}</p>
   <div class="pxactions"><button class="btn" type="button" data-finish>${T_('I have finished', lang)}</button></div>`;
  else task = `<p class="pxnote">${T_('Thank you. Your bubble fades when everyone has finished, or in {m} minutes.', lang, { m: mins(b.ends_at, now) })}</p>`;
  return `<div class="card" style="max-width:680px"><h2 style="margin-top:0">${T_('Your practice bubble', lang)}</h2>
  <p class="muted small" style="margin:0">${T_('{n} members. A majority is {k}.', lang, { n: b.size, k: b.majority })} ${T_('This bubble fades in {m} minutes at the latest.', lang, { m: mins(b.ends_at, now) })}</p>${members}</div>
  <div style="margin-top:22px">${task}</div>${ideas ? `<h3 style="margin-top:30px">${T_('Ideas in your bubble', lang)}</h3>${ideas}` : ''}${certBtn}`;
}

export function certPage({ lang, cert, base }) {
  const opts = { name: cert.name, date: C.perthDate(cert.awarded_at), code: cert.code };
  const url = `${base}/practice/certificate/${cert.code}`;
  const file = `Founding-Participant-${cert.code}.png`;
  const body = `<style>${C.CERT_CSS}${PX_CSS}</style><section class="sect" style="max-width:1240px;padding-top:30px">
 <p class="pxe noprint">${T_('Practice round · real bubbles open 1 January 2027', lang)}</p>
 <div class="pxcert">${C.certHtml(opts)}</div>
 <div class="pxactions noprint">
  <button class="btn" type="button" onclick="fpcPng(this)">${T_('Download image (PNG)', lang)}</button>
  <a class="btn ghost" href="/practice/certificate/${esc(cert.code)}/pdf">${T_('Download PDF', lang)}</a>
  <button class="btn ghost" type="button" onclick="window.print()">${T_('Print', lang)}</button>
  <button class="btn ghost" type="button" data-share data-url="${esc(url)}" data-text="${esc(t('I completed a practice bubble of The Perth Agreement and received the Founding Participant certificate.', lang))}">${T_('Share', lang)}</button>
 </div>
 <p class="pxcap noprint">${T_('Anyone can check this certificate at', lang)} <a href="/practice/verify/${esc(cert.code)}">circle.theperthagreement.com/practice/verify</a> · <span style="white-space:nowrap">${esc(cert.code)}</span></p>
 <p class="pxcap noprint"><a href="/practice">${T_('Back to the practice round', lang)}</a> · <a href="/circles">${T_('Take part from 1 January', lang)}</a></p>
</section>`;
  return layout({ title: 'Founding Participant', body, lang, noindex: true,
    head: `<meta property="og:title" content="Founding Participant · The Perth Agreement"><meta property="og:image" content="${esc(base)}/circles-assets/founding-cert-bg-720.jpg">`,
    scripts: `<script>window.FPC=${JSON.stringify({ spec: C.certSpec(opts), file }).replace(/</g, '\\u003c')};window.PX=${JSON.stringify({ lang })}</script><script>${C.CANVAS_JS}</script><script src="/circles-assets/practice.js" defer></script>` });
}

export function verifyPage({ lang, code, cert }) {
  let inner;
  if (!code) inner = `<form method="get" action="/practice/verify" class="field" style="max-width:360px"><label for="v-code">${T_('Certificate number', lang)}</label>
   <input id="v-code" name="code" placeholder="FP-XXXX-XXXX" maxlength="14" required autocapitalize="characters" style="letter-spacing:.08em"><div style="margin-top:14px"><button class="btn" type="submit">${T_('Check', lang)}</button></div></form>`;
  else if (cert) inner = `<p class="pxe" style="color:#2f6b4f">${T_('Valid certificate', lang)}</p>
   ${cert.name ? `<p style="font-family:var(--serif);font-size:30px;margin:6px 0" dir="auto">${esc(cert.name)}</p>` : ''}
   <p>${T_('Founding Participant, awarded {date} for completing a practice bubble of The Perth Agreement before Day 1.', lang, { date: C.perthDate(cert.awarded_at) })}</p>
   <p class="tiny">${T_('Number', lang)} ${esc(cert.code)}</p>`;
  else inner = `<p>${T_('No certificate has that number. Please check it and try again.', lang)}</p><p><a href="/practice/verify">${T_('Check another number', lang)}</a></p>`;
  const body = `<style>${PX_CSS}</style><section class="sect"><div class="card"><h1 style="font-size:30px;margin-top:0">${T_('Check a Founding Participant certificate', lang)}</h1>${inner}</div></section>`;
  return layout({ title: 'Check a certificate', body, lang, noindex: true });
}

// ---------- routes ----------
const html = (res, code, s) => { res.statusCode = code; res.setHeader('Content-Type', 'text/html; charset=utf-8'); res.setHeader('Cache-Control', 'no-store'); res.end(s); };
async function readBody(req) {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) return req.body;
  let d = typeof req.body === 'string' ? req.body : Buffer.isBuffer(req.body) ? req.body.toString() : '';
  if (!d && req.readable !== false) { for await (const c of req) { d += c; if (d.length > 20000) break; } }
  try { return JSON.parse(d || '{}'); } catch { return Object.fromEntries(new URLSearchParams(d)); }
}
const SIM_IDEAS = ['Start with school meals: every child who is at school gets one nutritious meal there each day, paid for together.',
  'Let each country choose its own way, but report each year on how many people still go a day without a meal.',
  'Treat food waste as a resource: surplus food from shops and farms goes first to people who need it.',
  'Begin where hunger is worst, and measure progress by the number of children who never miss a meal.'];

export async function practiceHandle(req, res, { q, path, lang, base, now = new Date() }) {
  if (!practiceOn()) return html(res, 404, layout({ title: 'Not found', lang, body: '<section class="sect"><div class="card"><h1>Not found</h1><p>That page is not here.</p></div></section>' }));
  await practiceSchema(q);
  const sub = path.replace(/^practice\/?/, '');
  const T = TIMING();
  if (sub === '' && req.method === 'GET') {
    await practiceTick(q, { now, T });
    const p = await personFromReq(req, q);
    if (p) await q(`UPDATE px_people SET seen_at=$2 WHERE id=$1`, [p.id, now.toISOString()]);
    return html(res, 200, practicePage({ lang: p?.lang && !new URL(req.url, 'http://x').searchParams.get('lang') ? p.lang : lang, turnstileKey: process.env.TURNSTILE_SITE_KEY, state: await stateFor(q, p, { now, T }) }));
  }
  let m;
  if ((m = sub.match(/^certificate\/([A-Za-z0-9-]+)(\/pdf)?$/))) {
    const code = C.normCode(m[1]);
    const cert = C.CODE_RE.test(code) ? (await q(`SELECT code, name, awarded_at FROM px_certs WHERE code=$1`, [code]))[0] : null;
    if (!cert) return html(res, 404, verifyPage({ lang, code, cert: null }));
    if (m[2]) {
      const pdf = await C.certPdf({ name: cert.name, date: C.perthDate(cert.awarded_at), code: cert.code });
      if (!pdf) return html(res, 200, layout({ title: 'Founding Participant', lang, noindex: true, body: `<section class="sect"><div class="card"><p>${T_('This name uses letters our PDF fonts cannot draw yet. Please use “Download image (PNG)” or Print on the certificate page.', lang)}</p><p><a class="btn" href="/practice/certificate/${esc(cert.code)}">${T_('Back to the certificate', lang)}</a></p></div></section>` }));
      res.statusCode = 200; res.setHeader('Content-Type', 'application/pdf'); res.setHeader('Content-Disposition', `attachment; filename="Founding-Participant-${cert.code}.pdf"`); res.setHeader('Cache-Control', 'no-store');
      return res.end(pdf);
    }
    return html(res, 200, certPage({ lang, cert, base }));
  }
  if (sub === 'verify' || sub.startsWith('verify/')) {
    const u = new URL(req.url, 'http://x');
    const code = C.normCode(sub.slice(7) || u.searchParams.get('code') || '');
    if (!code) return html(res, 200, verifyPage({ lang, code: '', cert: null }));
    if (await limited(q, ipKey(req, 'pxverify'), 60, 10)) return html(res, 429, verifyPage({ lang, code, cert: null }));
    const cert = C.CODE_RE.test(code) ? (await q(`SELECT code, name, awarded_at FROM px_certs WHERE code=$1`, [code]))[0] : null;
    return html(res, cert ? 200 : 404, verifyPage({ lang, code, cert }));
  }
  if (!sub.startsWith('api/')) return html(res, 404, verifyPage({ lang, code: 'x', cert: null }));
  const op = sub.slice(4);
  const p = await personFromReq(req, q);

  if (op === 'state') {
    await practiceTick(q, { now, T });
    if (p) await q(`UPDATE px_people SET seen_at=$2 WHERE id=$1`, [p.id, now.toISOString()]);
    const fresh = p ? (await q(`SELECT * FROM px_people WHERE id=$1`, [p.id]))[0] : null;
    const s = await stateFor(q, fresh, { now, T });
    const L = fresh?.lang || lang;
    return send(res, 200, { v: verOf(s), phase: s.phase, html: liveHtml(s, { lang: L, turnstileKey: process.env.TURNSTILE_SITE_KEY, now: +now }) });
  }
  if (op === 'admin') return adminApi(req, res, q);
  if (op === 'sim') return simApi(req, res, q, { now, T, lang });
  if (req.method !== 'POST') return send(res, 405, { error: 'Method not allowed' });
  const b = await readBody(req);
  const L = /^[a-z]{2}$/.test(b.lang || '') ? b.lang : lang;

  if (op === 'join') {
    if (b.website) return send(res, 200, { ok: true });
    if (p && (p.status === 'waiting' || p.status === 'seated')) return send(res, 200, { ok: true });
    const name = clean(b.name, 60).replace(/\s+/g, ' ');
    // The name is optional: it appears only on the person's own certificate, never in the bubble.
    if (name && (screen(name).hold || /\[link removed\]/.test(name))) return send(res, 400, { error: t('Please choose a different name.', L) });
    if (b.consent !== true && b.consent !== 'on') return send(res, 400, { error: t('Please confirm you are 18 or over.', L) });
    if (await limited(q, ipKey(req, 'pxjoin'), 8, 60)) return send(res, 429, { error: t('Too many tries from here. Please wait a little and try again.', L) });
    const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
    if (!(await turnstileOk(b['cf-turnstile-response'] || b.turnstile, ip))) return send(res, 400, { error: t('Please complete the quick check and try again.', L) });
    if (p) { // someone who has practised before joins another bubble under their name
      await q(`UPDATE px_people SET status='waiting', bubble_id=NULL, waiting_since=$2, seen_at=$2, name=$3, lang=$4 WHERE id=$1`, [p.id, now.toISOString(), name, L]);
    } else { const r = await newPerson(q, { name, lang: L, now }); setCookie(res, r.tok); }
    await practiceTick(q, { now, T });
    return send(res, 200, { ok: true });
  }
  if (op === 'again') {
    if (!p) return send(res, 401, { error: 'Please join first.' });
    if (p.status === 'done') await q(`UPDATE px_people SET status='waiting', bubble_id=NULL, waiting_since=$2, seen_at=$2 WHERE id=$1`, [p.id, now.toISOString()]);
    await practiceTick(q, { now, T });
    return send(res, 200, { ok: true });
  }
  if (op === 'feedback') {
    if (b.website) return send(res, 200, { ok: true });
    const body = clean(b.body, 1000);
    if (body.length < 2) return send(res, 400, { error: t('Please write a few words first.', L) });
    if (await limited(q, ipKey(req, 'pxfb'), 5, 60)) return send(res, 429, { error: t('Too many tries from here. Please wait a little and try again.', L) });
    const sc = screen(body);
    await q(`INSERT INTO px_feedback(body, lang, phase, status) VALUES($1,$2,$3,$4)`, [body, L, p?.status || 'new', sc.hold ? 'held' : 'new']);
    return send(res, 200, { ok: true, message: t('Thank you, your note has been received.', L) });
  }
  // Inside a bubble.
  if (!p || p.status !== 'seated' || !p.bubble_id) return send(res, 409, { error: t('Your bubble has moved on. Please reload the page.', L) });
  const me = (await q(`SELECT m.*, b.status bstatus, b.formed_at, b.size FROM px_members m JOIN px_bubbles b ON b.id=m.bubble_id WHERE m.bubble_id=$1 AND m.person_id=$2`, [p.bubble_id, p.id]))[0];
  if (!me || me.bstatus !== 'open') return send(res, 409, { error: t('Your bubble has moved on. Please reload the page.', L) });
  if (op === 'post') {
    const body = clean(b.body, 600);
    if (body.length < 3) return send(res, 400, { error: t('Please write your idea first.', L) });
    if (await limited(q, ipKey(req, 'pxpost'), 20, 60)) return send(res, 429, { error: t('Too many tries from here. Please wait a little and try again.', L) });
    const sc = screen(body);
    await q(`INSERT INTO px_posts(bubble_id, member_id, body, status, reason) VALUES($1,$2,$3,$4,$5) ON CONFLICT (member_id) DO NOTHING`, [me.bubble_id, me.id, body, sc.hold ? 'held' : 'visible', sc.hold ? sc.reason : null]);
    return send(res, 200, { ok: true, held: !!sc.hold });
  }
  const wrote = (await q(`SELECT count(*)::int n FROM px_posts WHERE bubble_id=$1 AND status<>'hidden'`, [me.bubble_id]))[0].n;
  const mineWritten = (await q(`SELECT 1 FROM px_posts WHERE member_id=$1`, [me.id])).length > 0;
  if (!votingOpen(me, wrote, me.size, now, T) || !mineWritten) return send(res, 409, { error: t('Voting opens when everyone has shared an idea.', L) });
  if (me.voted_at) return send(res, 409, { error: t('You have already finished.', L) });
  if (op === 'support') {
    const id = postId(b.post_id);
    if (!id) return send(res, 400, { error: t('Please choose an idea.', L) });
    const ok = (await q(`SELECT 1 FROM px_posts WHERE id=$1 AND bubble_id=$2 AND status='visible'`, [id, me.bubble_id])).length;
    if (!ok) return send(res, 404, { error: 'Not found' });
    const have = (await q(`DELETE FROM px_votes WHERE member_id=$1 AND post_id=$2 AND yes RETURNING post_id`, [me.id, id])).length;
    if (!have) await q(`INSERT INTO px_votes(bubble_id, member_id, post_id, yes) VALUES($1,$2,$3,TRUE) ON CONFLICT (member_id, post_id) DO UPDATE SET yes=TRUE`, [me.bubble_id, me.id, id]);
    return send(res, 200, { ok: true, supported: !have });
  }
  if (op === 'choose') { // 👍 Yes / 👎 No, changeable until "I have finished". Pressing the same choice again clears it.
    const id = postId(b.post_id);
    if (!id) return send(res, 400, { error: t('Please choose an idea.', L) });
    const ok = (await q(`SELECT 1 FROM px_posts WHERE id=$1 AND bubble_id=$2 AND status='visible'`, [id, me.bubble_id])).length;
    if (!ok) return send(res, 404, { error: 'Not found' });
    const choice = b.choice === 'yes' || b.choice === 'no' ? b.choice : null;
    if (!choice) await q(`DELETE FROM px_votes WHERE member_id=$1 AND post_id=$2`, [me.id, id]);
    else await q(`INSERT INTO px_votes(bubble_id, member_id, post_id, yes) VALUES($1,$2,$3,$4) ON CONFLICT (member_id, post_id) DO UPDATE SET yes=EXCLUDED.yes`, [me.bubble_id, me.id, id, choice === 'yes']);
    return send(res, 200, { ok: true, choice });
  }
  if (op === 'finish') {
    await q(`UPDATE px_members SET voted_at=$2 WHERE id=$1 AND voted_at IS NULL`, [me.id, now.toISOString()]);
    await practiceTick(q, { now, T });
    return send(res, 200, { ok: true });
  }
  return send(res, 404, { error: 'Not found' });
}

// Moderation: held ideas and feedback, for the admin (same login as /admin). Never public.
async function adminApi(req, res, q) {
  if (!isAdmin(req)) return send(res, 401, { error: 'Unauthorised' });
  if (req.method === 'GET') {
    const held = await q(`SELECT id, bubble_id, body, reason, created_at FROM px_posts WHERE status='held' ORDER BY id LIMIT 200`);
    const feedback = await q(`SELECT id, body, lang, phase, status, created_at FROM px_feedback ORDER BY id DESC LIMIT 200`);
    const counts = (await q(`SELECT (SELECT count(*)::int FROM px_people WHERE NOT sim) people, (SELECT count(*)::int FROM px_bubbles) bubbles, (SELECT count(*)::int FROM px_certs WHERE NOT sim) certificates`))[0];
    return send(res, 200, { held, feedback, counts });
  }
  const b = await readBody(req);
  const id = postId(b.id);
  if (b.op === 'approve') { await q(`UPDATE px_posts SET status='visible' WHERE id=$1 AND status='held'`, [id]); return send(res, 200, { ok: true }); }
  if (b.op === 'hide') { await q(`UPDATE px_posts SET status='hidden' WHERE id=$1`, [id]); return send(res, 200, { ok: true }); }
  if (b.op === 'revoke-cert') { await q(`DELETE FROM px_certs WHERE code=$1`, [C.normCode(b.code)]); return send(res, 200, { ok: true }); }
  return send(res, 400, { error: 'Unknown op' });
}

// Test tools: previews and tests only, and only for the admin. Simulated members are marked sim=true.
async function simApi(req, res, q, { now, T, lang }) {
  if (!testMode() || !isAdmin(req)) return send(res, 403, { error: 'Test tools are off here.' });
  const b = req.method === 'POST' ? await readBody(req) : {};
  if (b.op === 'me') { // a session for the tester, without the Turnstile widget (headless browsers)
    const r = await newPerson(q, { name: clean(b.name, 60) || 'Practice tester', lang, now });
    setCookie(res, r.tok);
    await practiceTick(q, { now, T });
    return send(res, 200, { ok: true, id: r.person.id });
  }
  if (b.op === 'fill') {
    const n = Math.min(10, Math.max(1, parseInt(b.n, 10) || 2));
    for (let i = 0; i < n; i++) await newPerson(q, { name: `Practice helper ${i + 1}`, lang: 'en', sim: true, now });
    return send(res, 200, { ok: true, tick: await practiceTick(q, { now, T }) });
  }
  if (b.op === 'act') { // simulated members write, then support and finish once supporting opens
    const ms = await q(`SELECT m.id, m.bubble_id, b.formed_at, b.size FROM px_members m JOIN px_people p ON p.id=m.person_id JOIN px_bubbles b ON b.id=m.bubble_id
      WHERE p.sim AND b.status='open' ORDER BY m.id`);
    let wrote = 0, finished = 0;
    for (const m of ms) {
      const r = await q(`INSERT INTO px_posts(bubble_id, member_id, body) VALUES($1,$2,$3) ON CONFLICT (member_id) DO NOTHING RETURNING id`, [m.bubble_id, m.id, SIM_IDEAS[m.id % SIM_IDEAS.length]]);
      wrote += r.length;
    }
    if (b.vote) for (const m of ms) {
      const n = (await q(`SELECT count(*)::int n FROM px_posts WHERE bubble_id=$1 AND status<>'hidden'`, [m.bubble_id]))[0].n;
      if (!votingOpen(m, n, m.size, now, T)) continue;
      const posts = await q(`SELECT x.id, pp.sim FROM px_posts x JOIN px_members mm ON mm.id=x.member_id JOIN px_people pp ON pp.id=mm.person_id WHERE x.bubble_id=$1 AND x.status='visible' ORDER BY x.id`, [m.bubble_id]);
      // Helpers support every idea written by a real tester, plus the first helper idea.
      for (const x of posts.filter((x, i) => !x.sim || i === posts.findIndex(y => y.sim))) await q(`INSERT INTO px_votes(bubble_id, member_id, post_id) VALUES($1,$2,$3) ON CONFLICT DO NOTHING`, [m.bubble_id, m.id, x.id]);
      finished += (await q(`UPDATE px_members SET voted_at=$2 WHERE id=$1 AND voted_at IS NULL RETURNING id`, [m.id, now.toISOString()])).length;
    }
    return send(res, 200, { ok: true, wrote, finished, tick: await practiceTick(q, { now, T }) });
  }
  if (b.op === 'tick') return send(res, 200, await practiceTick(q, { now, T }));
  return send(res, 400, { error: 'Unknown op' });
}
