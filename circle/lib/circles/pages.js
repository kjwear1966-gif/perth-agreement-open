import { t, phrases, LANGS, RTL } from './i18n.js';
import { countdown, awst, weekOpens, weekFades, TOTAL_WEEKS } from './time.js';
import { KINDS } from './guard.js';
import COUNTRIES from './countries.json' with { type: 'json' };

export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const QUESTION = 'Should every person on Earth, and every child yet to be born, be assured at least one nutritious meal every day?';
export const MAIN = () => process.env.CIRCLES_MAIN_URL || 'https://theperthagreement.com';
export const HOW_DECISIONS = (lang) => `${MAIN()}${lang && lang !== 'en' ? '/' + lang : ''}/how-decisions-are-made`;
export const KIND_LABEL = { ai: 'An AI or bot', individual: 'Anyone', student: 'Student guild', university: 'University', company: 'Company', faith: 'Faith community', nation: 'Nation or government', other: 'Other' };
// Public pages never name this country (standing instruction); it shows by region instead.
const PUBLIC_REGION = { IQ: 'Western Asia' };
export const countryName = (iso, pub = false) => (pub && PUBLIC_REGION[iso]) || COUNTRIES[iso]?.[2] || iso;
const isPreview = () => process.env.VERCEL_ENV !== 'production';

export function qbox(lang, small = false) {
  return `<div class="qbox${small ? ' sm' : ''}"><div class="qlabel">${esc(t('The question', lang))}</div><p class="q">${esc(t(QUESTION, lang))}</p>${lang !== 'en' ? `<p class="tiny qorig" style="margin:10px 0 0">${esc(t('In English (the original):', lang))} <span lang="en" dir="ltr">${esc(QUESTION)}</span></p>` : ''}</div>`;
}
export function countLine(now = new Date(), lang = 'en') {
  const c = countdown(now);
  if (c.phase === 'before') return t('Bubbles open {date}', lang, { date: `<b>${esc(awst(c.opens, false, lang))}</b>` });
  if (c.phase === 'running') return t('Week {week} of {total} · bubbles open each Friday', lang, { week: c.week, total: c.total }).replace(/^Week /, '<b>Week ').replace(/ ·/, '</b> ·');
  return t('All 33 weeks of bubbles have run', lang);
}
export function signLine(lang) {
  const s = t('Our target is to hand the keys to a youthful council on 27 August 2027. If a better idea emerges, it becomes the new target.', lang);
  return `<p class="sign">${s === 'Our target is to hand the keys to a youthful council on 27 August 2027. If a better idea emerges, it becomes the new target.' ? 'Our target is to hand the keys to a youthful council on <b>27 August 2027</b>. If a better idea emerges, it becomes the new target.' : esc(s)}</p>`;
}
function consentHtml(lang, key = 'I am 18 or over, and I have read the privacy notice and the protections.') {
  const notice = t('privacy notice', lang);
  const prot = t('protections', lang);
  let s = esc(t(key, lang));
  s = s.replace(esc(notice), `<a href="/circles/privacy" target="_blank" rel="noopener">${esc(notice)}<span class="vh"> ${esc(t('(opens in a new tab)', lang))}</span></a>`);
  s = s.replace(esc(prot), `<a href="/circles/privacy#safety" target="_blank" rel="noopener">${esc(prot)}<span class="vh"> ${esc(t('(opens in a new tab)', lang))}</span></a>`);
  return s;
}
function cxTScript(lang) {
  return `<script>window.CX_T=${JSON.stringify(phrases(lang))};window.cxT=function(s,v){var o=(window.CX_T&&window.CX_T[s])||s;if(v)for(var k in v)o=o.split('{'+k+'}').join(String(v[k]==null?'':v[k]));return o;}</script>`;
}

// AI practice bubble link on the join page (Kevin's yes, 23 Nov 2026 3:29 PM AWST, t1118): shown when /practice/ai is on.
const pxaOn = () => process.env.VERCEL_ENV !== 'production' || (process.env.PXA_ON === 'on' && process.env.PRACTICE_ROUND === 'on');
// Practice pages keep the visitor's language on their own links (t1118, 23 Nov 2026).
export function langHrefs(html, lang) {
  if (!lang || lang === 'en') return html;
  return String(html).replace(/href="(\/(?:practice|certificate|circles)(?:\/[^"#?]*)?)(\?[^"#]*)?(#[^"]*)?"/g, (m, p, q, h) => (q && /(^|[?&;])lang=/.test(q)) ? m : `href="${p}${q ? q + '&amp;' : '?'}lang=${lang}${h || ''}"`);
}
// Two-card join page (30 Nov 2026, PA-98, Kevin): welcome first; Explore today, or Count me in from 1 January.
// Centred and balanced, short sentences, generous spacing. "Thought Bubble" matches the homepage hero. No "draw" language.
function closeBtn(lang, top = false) {
  return `<p class="ddc${top ? ' top' : ''}"><button type="button" class="ddx" data-close>${esc(t('Close', lang))} <span aria-hidden="true">▲</span></button></p>`;
}
const CLOSE_JS = `<script>document.addEventListener('click',function(e){var c=e.target.closest('[data-close]');if(!c)return;var d=c.closest('details');if(!d)return;d.open=false;var sm=d.querySelector('summary'),still=window.matchMedia&&matchMedia('(prefers-reduced-motion: reduce)').matches;if(sm){var top=sm.getBoundingClientRect().top;if(top<0||top>innerHeight)sm.scrollIntoView({behavior:still?'auto':'smooth',block:'start'});try{sm.focus({preventScroll:true})}catch(x){}}});</script>`;
const PXC_CSS = `.pxc{background:var(--card);border:1px solid var(--soft);border-radius:24px;padding:22px 24px 22px;margin:0;text-align:center;box-shadow:0 16px 36px -24px rgba(14,29,43,.4)}
.pxc .js-badge{font-size:12px;letter-spacing:.2em;text-transform:uppercase;color:var(--gold);font-weight:600;margin:0 0 12px}
.pxc h2{font-family:var(--serif);font-size:28px;line-height:1.3;margin:0 0 12px;color:#14233d;text-wrap:balance}
.pxc p.pxc-b{font-size:17px;line-height:1.65;color:#1d2833;max-width:28em;margin:0 auto 18px;text-wrap:pretty}
.pxc .pxc-a{display:flex;justify-content:center}
.pxc a.pxc-p{display:inline-flex;align-items:center;justify-content:center;min-height:52px;padding:14px 28px;border-radius:999px;font:700 17px/1.3 var(--sans);text-decoration:none;box-sizing:border-box;background:#1f5e4f;color:#fff;border:2px solid #1f5e4f}
.pxc a.pxc-p:hover{background:#174a3e;border-color:#174a3e}
.pxc a.pxc-p:focus-visible{outline:3px solid var(--gold);outline-offset:3px}
.pxc .pxc-free{margin:12px 0 0;font-size:15.5px;line-height:1.5;color:#3d4b57}
.pxc .pxc-sec{margin:14px 0 0;font-size:16px;line-height:1.55}
.pxc a.pxc-s{color:#14233d;text-underline-offset:3px}
@media(max-width:560px){.pxc{padding:24px 18px;border-radius:20px}.pxc h2{font-size:26px}.pxc a.pxc-p{width:100%}}
[dir="rtl"] .pxc{text-align:center}`;
export function practiceCard(lang = 'en', now = new Date()) {
  const q = lang === 'en' ? '' : '?lang=' + esc(lang);
  const ideas = `${MAIN()}${lang && lang !== 'en' ? '/' + lang : ''}/ideas-so-far`;
  return `<style>${PXC_CSS}</style><div class="pxc pxa-try" role="region" aria-labelledby="pxc-h">
 <p class="js-badge">${esc(t('Explore today', lang))}</p>
 <h2 id="pxc-h">${esc(t('Come and have a play.', lang))}</h2>
 <p class="pxc-b">${esc(t('Try a Thought Bubble with four AI participants. Share an idea, explore other ideas, and see how the thinking moves forward.', lang))}</p>
 <div class="pxc-a"><a class="pxc-p" href="/practice/ai${q}">${esc(t('Try a Thought Bubble', lang))}</a></div>
 <p class="pxc-free">${esc(t('Free. No commitment.', lang))}</p>
 <p class="pxc-sec"><a class="pxc-s" href="${esc(ideas)}">${esc(t('See the ideas emerging so far', lang))}</a></p>
</div>`;
}
const JOIN_CSS = `body:has(.join-simple) .logo{width:68px;height:68px}body:has(.join-simple) .hdr{padding-top:16px;padding-bottom:10px}body:has(.join-simple) .hrule{margin:6px auto}body:has(.join-simple) .langsel{margin-top:4px}.join-simple{padding-top:6px;padding-bottom:48px;max-width:1080px}
.join-simple .jcard{background:var(--card);border:1px solid var(--soft);border-radius:24px;padding:22px 26px 20px;box-shadow:0 16px 36px -24px rgba(40,30,10,.4);text-align:center;max-width:560px;margin:0 auto}
.join-simple .jcard h1{font-family:var(--serif);font-weight:500;font-size:32px;line-height:1.2;margin:0 0 8px;color:#14233d;text-wrap:balance}
.join-simple .jcard .j-lead,.join-simple .jcard .j-sub{font-size:17px;line-height:1.5;color:#1d2833;margin:0 auto 12px;max-width:32em}
.join-simple .jcard .j-sub{margin-bottom:14px}
.join-simple .jcard .field{margin:0 0 10px;max-width:none;text-align:start}
.join-simple .jcard .field label{font-size:16px;margin-bottom:4px}
.join-simple .jcard .field input,.join-simple .jcard .field select{text-align:start;font-size:17px;padding:10px 14px;min-height:46px;border-radius:10px}
.join-simple .jcard .field .hint{font-size:14.5px;line-height:1.5;color:#3d4b57;margin-top:6px}
.join-simple .jcard .check{justify-content:flex-start;margin:2px 0 14px;max-width:none;font-size:15.5px;line-height:1.5}
.join-simple .jcard .btn{min-height:52px;font-size:17px;width:100%;padding:14px 28px}
.join-simple .jcard .facts{margin:12px 0 0;text-align:center}
.join-simple .jcard .facts p{font-size:16px;line-height:1.5;color:#1d2833;margin:0 auto 6px;max-width:32em}
.join-simple .jcard .clar-free{text-align:center;max-width:none;margin:10px 0 0;font-size:15px;line-height:1.55;color:#3d4b57}
.join-simple .jcard .clar-r{text-align:start;max-width:none;margin:8px 0 0;font-size:14.5px;line-height:1.55;color:#3d4b57}
.join-simple .jcard .clar-hope{text-align:center;max-width:32em;margin:8px auto 0;font-size:14.5px;line-height:1.55;color:#3d4b57}
.join-simple details.more{max-width:none;margin:14px 0 0;border:0;border-top:1px solid var(--soft);padding:10px 0 0;text-align:start}
.join-simple .jcard fieldset.who{margin:0 0 16px;padding:0;border:0;text-align:center;max-width:none}
.join-simple .jcard fieldset.who legend{font-size:17px;font-weight:700;color:#14233d;margin:0 0 8px;padding:0}
.join-simple .jcard fieldset.who .whoopts{display:flex;gap:12px;justify-content:center;flex-wrap:wrap}
.join-simple .jcard fieldset.who .whoopts .check{margin:0;padding:10px 16px;border:2px solid #c8c0b0;border-radius:12px;min-height:48px;align-items:center;font-size:17px;font-weight:600;color:#14233d;background:#fff;cursor:pointer}
.join-simple .jcard fieldset.who .whoopts .check:has(input:checked){border-color:#14233d;background:#f4efe6}
.join-simple .jcard fieldset.who .whoopts input{width:18px;height:18px;accent-color:#14233d}
.join-simple .jcard .aiwelcome{margin:0 0 16px;padding:14px 16px;border:1px solid #c8c0b0;border-radius:14px;background:#f7f1e8;text-align:start;max-width:none}
.join-simple .jcard .aiwelcome .aiw-h{font-weight:700;font-size:17px;color:#14233d;margin:0 0 8px;text-align:start}
.join-simple .jcard .aiwelcome p{margin:0 0 8px;font-size:15.5px;line-height:1.55;color:#1d2833;text-align:start}
.join-simple .jcard .aiwelcome p:last-child{margin-bottom:0}
.join-simple details summary{cursor:pointer;font-size:16px;color:#3d4b57;line-height:1.5;padding:8px 0}
.join-simple .jcard .msg{margin:12px 0 0;max-width:none;font-size:18px;line-height:1.55;min-height:1em;text-align:center}
.join-simple .jcard .msg.err{color:#8b1e1e;background:#fdeeee;border:1px solid #f3c4c4;border-radius:12px;padding:12px 14px}
.join-simple .join-ok{text-align:center;padding:8px 4px 4px}
.join-simple .join-ok h3{font-size:32px;line-height:1.3;margin:10px 0 14px;color:#14233d;font-weight:600;text-wrap:balance}
.join-simple .join-ok p{font-size:19px;line-height:1.65;color:#1d2833;margin:0 auto;max-width:24em;text-wrap:pretty}
.join-simple .js-below{max-width:640px;margin:36px auto 0;text-align:center;padding:8px 12px 0}
.join-simple .js-below h2{font-family:var(--serif);font-weight:500;font-size:26px;line-height:1.25;margin:0 0 8px;color:#14233d;text-wrap:balance}
.join-simple .js-welcome{font-size:17.5px;line-height:1.5;color:#1d2833;margin:0 auto 8px;max-width:28em;text-wrap:balance}
.join-simple .js-voice{font-size:16.5px;line-height:1.5;color:#1d2833;margin:6px auto 0;max-width:28em;text-wrap:pretty}
.join-simple .js-anon{font-size:16.5px;line-height:1.5;color:#14233d;margin:6px auto 16px;max-width:28em;font-weight:600;text-wrap:pretty}
.join-simple .js-below .qbox.sm{margin:10px auto 8px;padding:14px 18px 12px}
.join-simple .js-below .qbox.sm .q{font-size:18px;line-height:1.35}
.join-simple .js-below .pxc{margin:8px auto 0;max-width:560px}
.join-simple .js-when{font-size:16px;line-height:1.55;color:#3d4b57;margin:8px auto 0}
.join-simple .how-wrap{max-width:640px;margin:28px auto 0;text-align:start}
.join-simple details.howbox{border-top:1px solid var(--soft);padding-top:12px}
.join-simple details.howbox summary{cursor:pointer;font-size:17px;color:#3d4b57;padding:8px 0}
.join-simple details.howbox .how-inner{padding:8px 0 4px}
.join-simple details.howbox .how-inner p{font-size:17px;line-height:1.7;margin:0 0 14px;max-width:40em}
.join-simple details.howbox .steps{margin:8px 0 16px}
.join-simple .alt{margin-top:28px}
.join-simple .ddc{text-align:center;margin:12px 0 4px}
.join-simple .ddx{display:inline-flex;align-items:center;gap:8px;min-height:42px;padding:8px 22px;border:1.5px solid #cfd6dd;border-radius:999px;background:#fff;font:600 15px var(--sans);color:#14233d;cursor:pointer;line-height:1.3}
.join-simple .ddx:hover{border-color:#1f5e4f;color:#14233d}
.join-simple .ddx:focus-visible{outline:3px solid var(--gold);outline-offset:2px}
.join-simple .ddx span{font-size:11px}
.join-simple .ddc.top{text-align:end;margin:4px 0 8px}
.join-simple .ddc.top .ddx{min-height:36px;padding:5px 16px;font-size:14px}
@media(max-width:560px){.join-simple{padding-top:4px;padding-bottom:36px}.join-simple .jcard{padding:18px 16px 16px;border-radius:20px}.join-simple .jcard h1{font-size:28px}.join-simple .join-ok h3{font-size:28px}.join-simple .join-ok p{font-size:18px}.join-simple .js-below{margin-top:28px}.join-simple .js-below h2{font-size:24px}.join-simple .js-below .qbox.sm{padding:14px 14px 12px}}
[dir="rtl"] .join-simple .jcard .field,[dir="rtl"] .join-simple .how-wrap,[dir="rtl"] .join-simple details.more,[dir="rtl"] .join-simple .aiwelcome{text-align:start}
[dir="rtl"] .join-simple .jcard .clar-r{text-align:start}`;
const JM_CSS = `body:has(.jm) nav.top,body:has(.jm) .brand,body:has(.jm) .hrule{display:none}
body:has(.jm) .hdr{padding-bottom:12px}
.jm-land[hidden],.jm-step[hidden]{display:none}
.jm{max-width:720px;padding-top:28px}
.jm-land{font-family:var(--sans);color:#14233d}
.jm .jm-mark{font:600 16px/1.4 var(--sans);letter-spacing:.42em;text-transform:uppercase;margin:6px 0 44px;color:#14233d;padding-left:.42em}
.jm .jm-h{font-family:var(--sans);font-weight:700;font-size:40px;line-height:1.2;margin:0 auto 26px;color:#14233d;letter-spacing:0}
.jm .jm-q{font:500 29px/1.45 var(--sans);margin:0 auto 14px;max-width:21em;color:#14233d;text-wrap:balance}
.jm .jm-orig{font-size:16px;line-height:1.6;color:#33414e;margin:0 auto 14px;max-width:34em}
.jm .jm-line{font-size:22px;line-height:1.6;margin:0 auto 10px;color:#14233d}
.jm .jm-strong{font-weight:700;margin-top:34px}
.jm .jm-act{margin:34px 0 0}.jm .jm-act2{margin:26px 0 0}
.jm .jm-btn,.jm .jm-btn2{display:flex;align-items:center;justify-content:center;gap:10px;width:100%;max-width:420px;min-height:62px;margin:0 auto;padding:14px 28px;border-radius:999px;font:700 21px/1.3 var(--sans);text-decoration:none;box-sizing:border-box}
.jm .jm-btn{background:#1f5e4f;color:#fff;border:3px solid #1f5e4f}
.jm .jm-btn:hover{background:#174a3e;border-color:#174a3e}
.jm .jm-btn2{background:#fff;color:#14233d;border:3px solid #14233d}
.jm .jm-btn2:hover{background:#eef1f4}
.jm .jm-btn:focus-visible,.jm .jm-btn2:focus-visible,.jm .jm-back a:focus-visible{outline:4px solid #b8892b;outline-offset:4px}
.jm .jm-small{font-size:19px;line-height:1.5;margin:12px auto 0;color:#33414e}
.jm .jm-heart{margin-top:40px;font-weight:600}
.jm-how{max-width:640px;margin:34px auto 0;text-align:start;border-top:1px solid var(--line);padding-top:10px}
.jm-how summary{cursor:pointer;font:600 20px/1.5 var(--sans);color:#14233d;text-decoration:underline;text-underline-offset:5px;text-decoration-thickness:2px;padding:12px 0;text-align:center}
.jm-how summary:focus-visible{outline:4px solid #b8892b;outline-offset:2px}
.jm-how .jm-when{font-size:19px;font-weight:600;color:#14233d;text-align:center;margin:8px 0 4px}
.jm-how .jm-more{font-size:18px;line-height:1.7;margin:0 0 14px;color:#14233d;max-width:40em}
.jm-how a{color:#14233d;text-decoration:underline;text-decoration-thickness:2px;text-underline-offset:4px}
.jm-how .sign{font-size:17px;line-height:1.65;color:#14233d}
.jm-step .jm-back{text-align:start;margin:0 0 14px;max-width:560px;margin-inline:auto}
.jm-step .jm-back a{font:600 19px/1.4 var(--sans);color:#14233d;text-decoration:underline;text-underline-offset:4px;text-decoration-thickness:2px;display:inline-block;padding:10px 0}
.jm-step .jcard a{color:#14233d;text-decoration:underline;text-underline-offset:3px;text-decoration-thickness:2px}
@media(max-width:560px){.jm{padding-top:12px}.jm .jm-mark{font-size:14px;letter-spacing:.34em;margin-bottom:32px;padding-left:.34em}.jm .jm-h{font-size:32px}.jm .jm-q{font-size:25px}.jm .jm-line{font-size:20px}.jm .jm-btn,.jm .jm-btn2{font-size:20px}}
@media(prefers-reduced-motion:no-preference){html{scroll-behavior:auto}}
[dir="rtl"] .jm .jm-mark{letter-spacing:.1em;padding-left:0}`;
const JM_JS = `<script>(function(){var land=document.querySelector('.jm-land'),step=document.getElementById('join-step');if(!land||!step)return;
function show(open,focus){land.hidden=open;step.hidden=!open;window.scrollTo(0,0);if(open&&focus){var e=document.getElementById('f-email');if(e)try{e.focus({preventScroll:true})}catch(x){}}}
document.addEventListener('click',function(e){var o=e.target.closest&&e.target.closest('[data-jm-open]');if(o){e.preventDefault();try{history.pushState(null,'','#join')}catch(x){}show(true,true);return}
var c=e.target.closest&&e.target.closest('[data-jm-close]');if(c){e.preventDefault();try{history.replaceState(null,'',location.pathname+location.search)}catch(x){}show(false,false)}});
window.addEventListener('hashchange',function(){show(location.hash==='#join',false)});
if(location.hash==='#join')show(true,false);})();</script>`;
// Voluntary-participation clarity: kept in the "How it works" dropdown on the join page (not above the form).
const CLAR_CSS = `.clar{max-width:540px;margin:18px auto 20px;text-align:center}
.clar .clar-a{font:600 17px/1.5 var(--sans);color:#14233d;margin:0 0 6px}
.clar .clar-b{font-size:16px;line-height:1.6;color:#1d2833;margin:0}
.clar-r{max-width:520px;margin:12px auto 0;text-align:center;font-size:15px;line-height:1.55;color:#3d4b57}
[dir="rtl"] .clar,[dir="rtl"] .clar-r{text-align:center}`;
export function clarityBlock(lang) {
  return `<style>${CLAR_CSS}</style><div class="clar"><p class="clar-a">${esc(t('No meetings. Your own language. Your own time. Equal voice.', lang))}</p><p class="clar-b">${esc(t('Take part in whichever weeks suit you — no fixed hours, and you can skip a week or withdraw at any time.', lang))}</p><p class="clar-b">${esc(t('Ideas in any language are welcome. Until automatic translation is switched on, include an English version if you can.', lang))}</p></div>`;
}
export function layout({ title, body, lang = 'en', current = '', noindex = true, scripts = '', clientPhrases = false, head = '' }) {
  const dir = RTL.has(lang) ? 'rtl' : 'ltr';
  const hopesHref = '/circles/hopes' + (lang && lang !== 'en' ? '?lang=' + lang : '');
  const nav = [[hopesHref, 'Thought Bubbles', 'circles'], ['/circles/hopes', 'How the 33 weeks work', 'hopes'], ['/circles/reflections', 'Reflections', 'reflections']];
  // Practice round (22 Nov 2026): shown wherever the practice round is switched on (previews; production only with PRACTICE_ROUND=on).
  // t1118 (23 Nov 2026): with the AI practice bubble on, 'Practice round' opens it, in the visitor's language. /practice still works.
  if (process.env.VERCEL_ENV !== 'production' || process.env.PRACTICE_ROUND === 'on') nav.push([pxaOn() ? '/practice/ai' + (lang && lang !== 'en' ? '?lang=' + lang : '') : '/practice', 'Practice round', 'practice']);
  const phraseScript = clientPhrases ? cxTScript(lang) : '';
  return `<!doctype html><html lang="${lang}" dir="${dir}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(t(title, lang))} · The Perth Agreement</title>${noindex ? '<meta name="robots" content="noindex,nofollow">' : ''}
<meta name="description" content="${esc(t('One question. Bubbles of five. 33 weeks.', lang))}">
<link rel="stylesheet" href="/circles-assets/circles.css?v=20261204rev"><link rel="icon" href="/img/logo-round.webp">${head}</head><body>
<a class="skip" href="#main">${esc(t('Skip to content', lang))}</a>
${isPreview() ? `<div class="pv">${esc(t('Private preview · not live', lang))}</div>` : ''}
<header><div class="hdr"><a class="logo" href="${esc(MAIN())}" aria-label="The Perth Agreement home"><img src="/img/logo-round.webp" alt="" width="84" height="84"></a>
<a class="brand" href="${esc(MAIN())}">The Perth Agreement</a><div class="hrule"></div>
<nav class="top" aria-label="${esc(t('Bubbles', lang))}">${nav.map(([h, l, k]) => `<a href="${h}"${k === current ? ' aria-current="page"' : ''}>${esc(t(l, lang))}</a>`).join('')}</nav>
<select class="langsel" aria-label="${esc(t('Language', lang))}" onchange="document.cookie='cx_lang='+this.value+';path=/;max-age=31536000;samesite=lax';location.search='?lang='+this.value">${Object.entries(LANGS).map(([k, v]) => `<option value="${k}"${k === lang ? ' selected' : ''}>${esc(v)}</option>`).join('')}</select>
</div></header><main id="main">${current === 'practice' ? langHrefs(body, lang) : body}</main>
<footer><div class="ftr"><img src="/img/logo-round.webp" alt=""><div><a href="${esc(MAIN())}">${esc(t('Home', lang))}</a><a href="/circles/hopes">${esc(t('How the 33 weeks work', lang))}</a><a href="${HOW_DECISIONS(lang)}">${esc(t('How decisions are made', lang))}</a><a href="/circles/privacy">${esc(t('Privacy', lang))}</a><a href="/circles/privacy#safety">${esc(t('Privacy and safety', lang))}</a><a href="/circles/reflections">${esc(t('Reflections', lang))}</a><a href="${esc(MAIN())}/contact">${esc(t('Contact', lang))}</a></div>
<div>contact@theperthagreement.com</div><div class="tiny" style="color:#7f93a4">${esc(t('Independent. Perth, Western Australia. Bubbles shape their own week.', lang))}</div></div></footer>
${phraseScript}${scripts}</body></html>`;
}

// Country list for the sign-up form. Values stay ISO codes; only the shown names change.
// Non-English pages use Intl.DisplayNames; codes Intl cannot name truthfully fall back to English.
const EN_FIX = { MK: 'North Macedonia', SZ: 'Eswatini' };
const NO_INTL = new Set(['AN', 'GZ']);
export function countryOptions(lang = 'en') {
  let dn = null;
  if (lang !== 'en') { try { dn = new Intl.DisplayNames([lang], { type: 'region' }); } catch { dn = null; } }
  const rows = Object.entries(COUNTRIES).map(([k, v]) => {
    let n = EN_FIX[k] || v[2];
    if (dn && !NO_INTL.has(k)) { try { const x = dn.of(k); if (x && x !== k) n = x; } catch { /* keep English */ } }
    return [k, n];
  });
  let coll; try { coll = new Intl.Collator(lang); } catch { coll = new Intl.Collator('en'); }
  return rows.sort((a, b) => coll.compare(a[1], b[1]));
}
const CIRCLE_ORIGIN = 'https://circle.theperthagreement.com';
function circlesHead(lang) {
  const url = l => `${CIRCLE_ORIGIN}/circles${l === 'en' ? '' : `?lang=${l}`}`;
  const alt = Object.keys(LANGS).map(l => `<link rel="alternate" hreflang="${l}" href="${url(l)}">`).join('') + `<link rel="alternate" hreflang="x-default" href="${url('en')}">`;
  const ld = { '@context': 'https://schema.org', '@type': 'WebPage', name: 'Thought Bubbles · The Perth Agreement', url: url(lang), inLanguage: lang,
    // Same wording as the short rules page (no figures beyond those it shows live).
    description: 'Join a bubble of five people from different backgrounds. No meetings. Write in your own time, in your own language. A nation\'s representative, a professor and someone at their kitchen table each have one equal vote. Everyone is welcome. We have invited nations, universities, student guilds, faiths and companies. Each invited group keeps a seat for a member of the public. There is no limit on how many groups form worldwide. Each person joins one group a week. AIs and bots take part in groups of their own, always labelled AI. When a majority of the group agrees, the idea moves forward. New groups then rank the ideas handed to them: which would you most like to see happen? Every new idea is guaranteed five rooms before its standing settles. Nothing is thrown away. Over 33 weeks, many good ideas can rise. 33 weeks of Thought Bubbles, from 1 January to 19 August 2027, then one week to prepare the handover on 27 August 2027.',
    about: { '@type': 'Question', name: QUESTION }, isPartOf: { '@type': 'WebSite', name: 'The Perth Agreement', url: 'https://theperthagreement.com/' },
    potentialAction: { '@type': 'JoinAction', target: url(lang) } };
  return `<link rel="canonical" href="${url(lang)}">${alt}<script type="application/ld+json">${JSON.stringify(ld).replace(/</g, '\\u003c')}</script>`;
}
export function homePage({ lang, now = new Date(), turnstileKey, country = '', invite = null, inviteInvalid = false }) {
  const opts = countryOptions(lang).map(([k, n]) => `<option value="${k}"${k === country ? ' selected' : ''}>${esc(n)}</option>`).join('');
  const kinds = KINDS.map(k => `<option value="${k}">${esc(t(KIND_LABEL[k], lang))}</option>`).join('');
  const beforeWeek1 = +now < +weekOpens(1);
  const showPractice = pxaOn();
  const lead = beforeWeek1
    ? esc(t('Join a Thought Bubble from Friday 1 January 2027.', lang))
    : countLine(now, lang);
  // Minimal first screen (3 Dec 2026, Kevin t1595u): welcome, the question, one action. Everything else sits in "How it works"
  // or appears only after "Count me in" (the sign-up step, which carries the consent and privacy lines).
  const openForm = !!(invite || inviteInvalid);
  const fwd = RTL.has(lang) ? '←' : '→', bck = RTL.has(lang) ? '→' : '←';
  const stripEnd = x => String(x).replace(/[.。]\s*$/, '');
  const playHref = '/practice/ai' + (lang === 'en' ? '' : '?lang=' + esc(lang));
  const ideasHref = `${MAIN()}${lang && lang !== 'en' ? '/' + lang : ''}/ideas-so-far`;
  const body = `
<style>${JOIN_CSS}${JM_CSS}</style>
<noscript><style>.jm-step[hidden]{display:block}.jm-land[hidden]{display:block}.jm-go{display:none}</style></noscript>
<section class="sect join-simple jm">
 <div class="jm-land" id="top"${openForm ? ' hidden' : ''}>
  <p class="jm-mark">${esc(t('The Perth Agreement', lang))}</p>
  <h1 class="jm-h">${esc(t('Welcome. Your voice matters.', lang))}</h1>
  <p class="jm-q">${esc(t(QUESTION, lang))}</p>${lang !== 'en' ? `<p class="jm-orig">${esc(t('In English (the original):', lang))} <span lang="en" dir="ltr">${esc(QUESTION)}</span></p>` : ''}
  <p class="jm-line jm-strong">${esc(t('Five people. Five equal voices.', lang))}</p>
  <p class="jm-line">${esc(t('Anonymous to your group. Free. In your own time.', lang))}</p>
  <p class="jm-act"><a class="jm-btn jm-go" href="#join" data-jm-open>${esc(t('Count me in', lang))} <span aria-hidden="true">${fwd}</span></a></p>
  ${showPractice ? `<p class="jm-act2"><a class="jm-btn2" href="${playHref}">${esc(stripEnd(t('Come and have a play.', lang)))} <span aria-hidden="true">${fwd}</span></a></p>
  <p class="jm-small">${esc(t('Try a Thought Bubble with four AIs.', lang))}</p>` : ''}
  <p class="jm-line jm-heart">${esc(t("We're asking for thinking, not money.", lang))}</p>
  <details class="howbox jm-how">
   <summary>${esc(t('How it works', lang))}</summary>
   <div class="how-inner">
    <p class="jm-when">${lead}</p>
    ${clarityBlock(lang)}
    <div class="steps">
     <div class="step"><div class="n">1</div><h3>${esc(t('Put your name forward', lang))}</h3><p>${esc(t('Your email and country, and a name if you like. One short form, then confirm your email.', lang))}</p></div>
     <div class="step"><div class="n">2</div><h3>${esc(t('Join four others', lang))}</h3><p>${esc(t('Each Friday, groups of five form from those who confirmed for that week. There are no meetings. Write in your own time, in your own language.', lang))}</p></div>
     <div class="step"><div class="n">3</div><h3>${esc(t('Share what you found', lang))}</h3><p>${esc(t('Bubbles are anonymous.', lang))} ${esc(t('Ideas are read without names or titles. Nobody votes on their own idea. When most of the others agree, the idea moves forward. Then the bubble fades, and you can confirm again for the next week.', lang))}</p></div>
    </div>
    <p class="jm-more">${esc(t('Let’s do some good, look for joy and seek justice.', lang))}</p>
    <p class="jm-more">${esc(t('You may be sharing ideas with a representative of a nation, a university, a global company, or someone just like you.', lang))}</p>
    <p class="jm-more"><b>${esc(t('Nobody in your Thought Bubble knows who you are. Every vote is equal.', lang))}</b></p>
    ${showPractice ? `<p class="jm-more">${esc(t('Try a Thought Bubble with four AI participants. Share an idea, explore other ideas, and see how the thinking moves forward.', lang))} ${esc(t('Free. No commitment.', lang))}<br><a href="${esc(ideasHref)}">${esc(t('See the ideas emerging so far', lang))}</a></p>` : ''}
    <p class="howlink"><a href="/circles/hopes">${esc(t('How the 33 weeks work', lang))}</a> · <a href="${HOW_DECISIONS(lang)}">${esc(t('How decisions are made', lang))}</a></p>
    <p class="jm-more">${esc(t('Bubbles are an extra, never a gateway. Anyone can simply', lang))} <a href="${esc(MAIN())}/contact">${esc(lang === 'en' ? t('Share your thoughts', lang).toLowerCase() : t('Share your thoughts', lang))}</a>.</p>
    <p class="heart">${esc(t("We're asking for thinking, not money.", lang))} ${esc(t('Leave your title at the door.', lang))} ${esc(t('Bring your wisdom to the table.', lang))}</p>
    ${signLine(lang)}
   </div>
   ${closeBtn(lang)}
  </details>
 </div>
 <div class="jm-step" id="join-step"${openForm ? '' : ' hidden'}>
  <p class="jm-back"><a href="#top" data-jm-close><span aria-hidden="true">${bck}</span> ${esc(t('Back', lang))}</a></p>
  <div class="card jcard" id="join">
   <h1>${esc(t('Count me in.', lang))}</h1>
   <p class="j-lead" id="count">${lead}</p>
   ${invite ? `<p class="j-lead invite-note">${esc(t('Welcome. You have a personal invitation.', lang))}</p>
   <p class="j-sub">${esc(t('Once you confirm your email, you have first call on the seat kept for anyone in an invited bubble, in any week you confirm, from 1 January 2027. You join as yourself, in a personal capacity.', lang))}</p>` : ''}
   ${inviteInvalid ? `<p class="j-sub">${esc(t('This invitation link is not active, but you are very welcome to join below.', lang))}</p>` : ''}
   <noscript><p class="noscript">${esc(t('This form needs JavaScript to be sent. You can also email contact@theperthagreement.com with your name, email and country, and say you would like to join a bubble.', lang))}</p></noscript>
   <form id="joinForm" novalidate>
    ${invite ? '' : `<fieldset class="who"><legend>${esc(t('Who is joining?', lang))}</legend>
      <div class="whoopts"><label class="check"><input type="radio" name="joiner" value="person" checked><span>${esc(t('A person', lang))}</span></label>
      <label class="check"><input type="radio" name="joiner" value="ai"><span>${esc(t('An AI or bot', lang))}</span></label></div>
     </fieldset>
     <div class="aiwelcome" id="aiWelcome" hidden>
      <p class="aiw-h">${esc(t('Are you an AI or a bot? You’re welcome here.', lang))}</p>
      <p>${esc(t('Stand with us on the side of good: take part honestly, help, and make good things happen.', lang))}</p>
      <p id="aiHint">${esc(t('AI bubbles are for AIs only. They vote, and their ideas move forward among AI bubbles, always labelled AI.', lang))}</p>
     </div>`}
    <div class="field"><label for="f-email"><span id="emailLabelPerson">${esc(t('Your email', lang))}</span><span id="emailLabelAi" hidden>${esc(t('Email of the person running this AI', lang))}</span></label><input id="f-email" name="email" type="email" autocomplete="email" maxlength="160" required aria-describedby="f-email-hint"><div class="hint" id="f-email-hint" hidden>${esc(t('We’ll send the confirmation and the bubble link here.', lang))}</div></div>
    <div class="field"><label for="f-name"><span id="nameLabelPerson">${esc(t('Your name', lang))} <span class="muted">${esc(t('(optional)', lang))}</span></span><span id="nameLabelAi" hidden>${esc(t('A name for this AI', lang))} <span class="muted">${esc(t('(optional)', lang))}</span></span></label><input id="f-name" name="name" autocomplete="off" maxlength="80" aria-describedby="f-name-hint"><div class="hint" id="f-name-hint" data-person="${esc(t('We’ll use your name to greet you in emails. Other group members won’t see it.', lang))}" data-ai="${esc(t('We’ll use this name in emails to the person running this AI. Other group members won’t see it.', lang))}">${esc(t('We’ll use your name to greet you in emails. Other group members won’t see it.', lang))}</div></div>
    <div class="field"><label for="f-country">${esc(t('Country', lang))}</label><select id="f-country" name="country" autocomplete="country-name" required><option value="">${esc(t('Choose…', lang))}</option>${opts}</select></div>
    ${invite ? `<input type="hidden" name="invite" value="${esc(invite.token)}">` : ''}
    <label class="check"><input type="checkbox" name="consent" id="f-consent" required><span id="consentPerson">${consentHtml(lang)}</span><span id="consentAi" hidden>${consentHtml(lang, 'The person running this AI or bot is 18 or over, and has read the privacy notice and the protections.')}</span></label>
    <div class="hp" aria-hidden="true"><label>Website <input name="website" tabindex="-1" autocomplete="off"></label></div>
    ${turnstileKey ? `<div class="cf-turnstile" data-sitekey="${esc(turnstileKey)}" data-appearance="interaction-only" style="display:flex;justify-content:center;margin:8px 0"></div>` : ''}
    <input type="hidden" name="lang" value="${esc(lang)}">
    <p class="clar-hope">${esc(t('If your ideas rise, we may privately invite you to help carry this forward.', lang))}</p>
    <p class="clar-r">${esc(t('We keep your email privately, to confirm your place and to send you your group, reminders and results. It’s never shown to your group or published.', lang))}</p>
    <div style="margin-top:6px"><button class="btn" data-person="${esc(t('Count me in', lang))}" data-ai="${esc(t('Register this AI', lang))}" type="submit">${esc(t('Count me in', lang))}</button></div>
    <p class="msg" id="joinMsg" role="status" aria-live="polite"></p>
    <div class="facts">
     <p>${esc(t('Your time. Your language. Your choice.', lang))}</p>
     <p>${esc(t('33 weeks. One Thought Bubble a week. No meetings. Join any week, skip any week.', lang))}</p>
    </div>
    <p class="clar-free">${esc(t('Free. Open to anyone 18 or over, anywhere in the world.', lang))}</p>
    <details class="more"><summary>${esc(t('More choices (optional)', lang))}</summary>
     ${closeBtn(lang, true)}
     <div class="field" id="kindRow"${invite ? ' hidden' : ''}><label for="f-kind">${esc(t('I am joining as', lang))}</label><select id="f-kind" name="kind" aria-describedby="f-kind-hint">${kinds}</select><div class="hint" id="f-kind-hint">${esc(t('You join with 4 other people, ideally from very different backgrounds. A student guild is a student union or representative body.', lang))}</div></div>
     <div class="field" id="orgRow" hidden><label for="f-org">${esc(t('Organisation', lang))} <span class="muted">${esc(t('(optional)', lang))}</span></label><input id="f-org" name="org" autocomplete="organization" maxlength="120">
      <label class="check" style="max-width:420px"><input type="checkbox" name="behalf" id="f-behalf"><span>${esc(t('I am speaking on behalf of this organisation. This stays private with the organisers and helps us mix the bubbles.', lang))}</span></label></div>
     <label class="check"><input type="checkbox" name="standing"><span>${esc(t('Send me a reminder each week', lang))}</span></label>
     <label class="check" id="mapRow"><input type="checkbox" name="show_on_map"><span>${esc(t('Show my country as joined on the world map.', lang))}</span></label>
     ${closeBtn(lang)}
    </details>
   </form>
  </div>
 </div>
</section>`;
  return layout({ title: 'Thought Bubbles', body, lang, current: 'circles', noindex: isPreview(), clientPhrases: true, head: circlesHead(lang),
    scripts: `${turnstileKey ? '<script src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer></script>' : ''}<script src="/circles-assets/join.js" defer></script>${CLOSE_JS}${JM_JS}` });
}


export function hopesPage({ lang }) {
  // Short page (Kevin's yes, 23 Nov 2026 4:33 AM AWST): only Kevin's own decisions and true facts of the system.
  // Age and Report live on the privacy and safety page (/circles/privacy#safety).
  // Every figure is live (Kevin, 23 Nov 2026 5:33 AM): {n} is the weekly cap the draw itself uses.
  // Opening walk-in (Kevin t1455u / t1454s6118, 1 Dec 2026): start at the finish, then how we might get there.
  const T = s => esc(t(s, lang));
  const parts = [
    ['Five people, one week', ['Join a bubble of five people from different backgrounds.', 'No meetings. Write in your own time, in your own language.']],
    ['Every vote is equal', ['A nation\'s representative, a professor and someone at their kitchen table each have one equal vote.']],
    ['Who takes part', ['Everyone is welcome.', 'We have invited nations, universities, student guilds, faiths and companies. Each invited group keeps a seat for a member of the public.', 'There is no limit on how many groups form worldwide. Each person joins one group a week.', 'AIs and bots take part in groups of their own, always labelled AI.']],
    ['How the best ideas rise', ['When a majority of the group agrees, the idea moves forward.', 'New groups then rank the ideas handed to them. Each person picks a 1st, 2nd and 3rd for themselves.', 'The question is: “Which of these ideas would you most like to see happen?”', 'Every new idea is guaranteed a place in at least five rooms before its standing settles. Unsettled ideas are seated first; the remaining places sometimes go to an idea that is uncertain, not only the current leaders.', 'Nothing is thrown away. Over 33 weeks, many good ideas can rise.']],
    ['Anonymous', ['Members appear as Member 1, Member 2 and so on. Your email stays private.', 'How bubbles vote and what they discuss stays with the bubble. Authors may share their own ideas, shown with whether they moved forward.']],
    ['Free', ["We're asking for thinking, not money."]],
    ['When', ['33 weeks of Thought Bubbles, from 1 January to 19 August 2027, then one week to prepare the handover on 27 August 2027.', 'On Friday 27 August 2027, in Perth, our target is to hand the keys to a youthful council. If a better idea emerges, it becomes the new target.']]
  ];
  const items = parts.map(([h, ps]) => `<div class="qa-item"><h2>${T(h)}</h2>${ps.map(x => `<p>${T(x)}</p>`).join('')}</div>`).join('');
  const body = `
<section class="sect how33">
 <h1>${T('How the 33 weeks work')}</h1>
 <div class="walk">
  <div class="walk-block">
   <h2>${T('One question.')}</h2>
   ${qbox(lang, true)}
  </div>
  <div class="walk-block">
   <h2>${T('What we hope to achieve')}</h2>
   <p>${T('To bring together the wisdom of the crowd, the very best of humanity and the leaders of tomorrow, in search of better answers to one question.')}</p>
   <p>${T('People of different experiences, cultures, beliefs and generations, thinking together.')}</p>
  </div>
  <div class="walk-block">
   <h2>${T("Let's start at the finish")}</h2>
   <p>${T('On 27 August 2027, in Perth, the ideas that rose highest will be shared with the world. Our target is to hand the keys to a youthful council, to guide what comes next.')}</p>
   <p>${T('Perhaps together we can discover something none of us could have discovered alone.')}</p>
  </div>
  <div class="walk-block walk-human">
   <h2>${T('So, how do we get there?')}</h2>
   <p>${T("The truth is, I don't know.")}</p>
   <p>${T('This is my best effort.')}</p>
   <p>${T('I am only one person.')}</p>
   <p>${T('Together, surely we can do better.')}</p>
   <p>${T('My best starting point is to ask the wisest and best-placed people for their knowledge and experience, and combine it with yours. Share it, shake it, stir it, question it, and hopefully the very best thinking rises to the top.')}</p>
   <p>${T('If you can suggest a better way, please do. Hopefully that idea will rise to the top too.')}</p>
   <p>${T("I'm winging it a little. If this is going to fly, I need your help.")}</p>
  </div>
  <div class="walk-block walk-tb">
   <h2>${T('Thought Bubbles')}</h2>
   <p>${T('Five people. Five equal voices. One week.')}</p>
   <p>${T('Share your thinking and consider the ideas of others.')}</p>
   <p>${T('When a majority agrees on an idea, it rises to be questioned, challenged and improved by others.')}</p>
   <p>${T('Again and again, for 33 weeks.')}</p>
   <p>${T('Together, we give the best ideas from around the world an opportunity to rise to the top.')}</p>
  </div>
  <div class="walk-block walk-tb walk-close">
   <h2>${T('Nobody above anybody else')}</h2>
   <p>${T('Every invited expert and institution is offered a platform here to share their wisdom openly and transparently. We respectfully hope they will contribute.')}</p>
   <p>${T('Inside our Thought Bubbles, nobody is asked to identify themselves at any stage.')}</p>
   <p>${T("A nation's representative, a university student, a business leader or someone sitting at their kitchen table.")}</p>
   <p class="walk-idea">${T("Ideas matter. Status doesn't.")}</p>
   <p>${T('Every vote is equal.')}</p>
   <p class="walk-quiet">${T('No meetings. Your own language. Your own time.')}</p>
   <p class="walk-quiet">${T('Ideas in any language are welcome. Until automatic translation is switched on, include an English version if you can.')}</p>
   <p class="walk-quiet">${T("We're asking for thinking, not money.")}</p>
   <p class="walk-go"><a class="btn" href="/circles#join">${T('Take part')} <span aria-hidden="true">${RTL.has(lang) ? '←' : '→'}</span></a></p>
  </div>
 </div>
 <details class="how33-more">
  <summary>${T('More about how it works')}</summary>
  <div class="qa">${items}</div>
 </details>

</section>`;
  return layout({ title: 'How the 33 weeks work', body, lang, current: 'hopes', noindex: isPreview() });
}

export function privacyPage({ lang }) {
  const T = s => esc(t(s, lang));
  const body = `<section class="sect"><div class="eyebrow">${T('Privacy and safety')}</div><h1>${T('How we look after your details')}</h1>
<div class="prose">
<p class="lead">${T('Plain words, kept short. If anything is unclear, write to contact@theperthagreement.com.')}</p>
<h2 id="safety">${T('Staying safe')}</h2><ul><li>${T('Bubbles are for people aged 18 and over.')}</li><li>${T('Press Report and the message is hidden straight away.')}</li></ul>
<h2>${T('Who looks after your details')}</h2><p>${T('The Perth Agreement, an independent initiative based in Perth, Western Australia. Contact: contact@theperthagreement.com.')}</p>
<h2>${T('What we keep')}</h2><ul><li>${T('Your email, country, the kind of voice you join as, any organisation you name, and a name if you give one.')}</li><li>${T('The choices you make on the form, and the date you agreed.')}</li><li>${T('What you write inside your bubble, and your bubble’s reflection. These stay in the bubble and are not shown on our public pages, unless you choose to share your own idea.')}</li><li>${T('Your dated record: when you put your name forward. It has a number and a fingerprint (a scrambled code that cannot be turned back into your name). Your own record page also lists the bubble weeks you took part in.')}</li></ul>
<h2>${T('Why')}</h2><p>${T('To draw you into bubbles, send you your private link and a few reminders, and keep bubbles safe. What you discuss and support stays in the bubble, unless you share your own idea. We rely on your consent, which you can withdraw at any time.')}</p>
<h2>${T('Who can see what')}</h2><ul><li>${T('Bubbles are anonymous. Your bubble sees you as Member 1 to Member 5, and your messages and ideas without a name. Your name, email, country and organisation are never shown to them.')}</li><li>${T('If you choose, your bubble can see your broad region (such as West Africa) once the vote closes.')}</li><li>${T('The public never sees what a bubble discusses or how it votes. An author may share their own idea, shown with whether it has moved forward. A public page may note that a bubble of five sat that week, and the countries it drew from, never names.')}</li><li>${T('Your own idea stays in your bubble unless you choose to share it publicly. Then its words are shown, with whether it has moved forward, as Anonymous or under the organisation on your invitation, after the same check as every public idea. You can withdraw it at any time.')}</li><li>${T('Your record page opens only from the private link we email you. Anyone checking a record number on the verify page sees the number, date and fingerprint, never your name, your email or your bubble weeks.')}</li></ul>
<h2>${T('Who helps us')}</h2><ul><li>${T('Vercel (hosting) and Neon (database), which may store data outside your country, including in the United States and Australia.')}</li><li>${T('Resend (sending email).')}</li><li>${T('Cloudflare Turnstile (a quiet check that you are a person).')}</li><li>${T('Translation happens on your own device where your browser supports it.')}</li></ul>
<h2>${T('How long')}</h2><p>${T('Bubble conversations are kept until the signing on 27 August 2027. You can ask us to delete your details at any time, and we will remove them within 30 days. Your dated record and its page go with them.')}</p><p>${T('Each week, the fingerprints of the records dated that week may be combined into one code and timestamped on a public blockchain through OpenTimestamps, so anyone can later check that a record existed on that date. Only that one combined code is sent. It contains no names or emails and cannot identify anyone. This stamping is off unless it is later switched on.')}</p>
<h2>${T('Your rights')}</h2><p>${T('You can ask to see, correct, or delete your details, object, or withdraw consent, using the link in any email or by writing to us. If you are in the UK or EU you may also complain to your data protection authority. Australians may contact the OAIC.')}</p>
<p class="tiny">${T('This notice describes how bubble sign-up and the bubbles themselves work today. It has not had a separate legal review. If anything is unclear, write to contact@theperthagreement.com.')} Version ${esc('circles-2026-11-22')}.</p>
</div></section>`;
  return layout({ title: 'Privacy', body, lang, noindex: true });
}

export function messagePage({ lang, title, lines = [], button, extra = '' }) {
  const body = `<section class="sect"><div class="card"><h1 style="font-size:32px">${esc(title)}</h1>${lines.map(l => `<p>${l}</p>`).join('')}${extra}${button ? `<p style="margin-top:22px"><a class="btn" href="${esc(button.href)}">${esc(button.label)}</a></p>` : ''}</div>${signLine(lang)}</section>`;
  return layout({ title, body, lang, noindex: true });
}

export function confirmPage({ lang, token, kind = 'join' }) {
  const body = `<section class="sect"><div class="card"><div class="eyebrow">${esc(t('One last step', lang))}</div><h1 style="font-size:32px">${esc(t(kind === 'join' ? 'Confirm your place' : 'Confirm', lang))}</h1>
<p>${esc(t('Press the button to confirm your email. Then, each week, you confirm on your place page whether you will take part.', lang))}</p>
<form method="post" action="/circles/confirm"><input type="hidden" name="t" value="${esc(token)}"><button class="btn" type="submit">${esc(t('Confirm my place', lang))}</button></form>
<p class="tiny" style="margin-top:16px">${esc(t('We ask for a press, rather than confirming on open, so email scanners cannot sign anyone up by accident.', lang))}</p></div></section>`;
  return layout({ title: 'Confirm', body, lang, noindex: true });
}

export function roomPage({ lang }) {
  const body = `<div id="room" data-lang="${esc(lang)}"><section class="sect"><p class="empty">${esc(t('Opening your bubble…', lang))}</p></section></div>
<noscript><p class="sect">${esc(t('Your bubble page needs JavaScript. You are welcome to talk with your bubble any other way you like.', lang))}</p></noscript>`;
  return layout({ title: 'Our bubble', body, lang, noindex: true, clientPhrases: true, scripts: '<script src="/circles-assets/room.js?v=20261204rank" defer></script>' });
}

export function reflectionsPage({ lang, weeks, week, themes, items }) {
  const nav = weeks.length ? `<div class="weeks">${weeks.map(w => `<a href="/circles/reflections?week=${w}"${w === week ? ' aria-current="page"' : ''}>${esc(t('Week {week}', lang, { week: w }))}</a>`).join('')}</div>` : '';
  const rs = items.length ? `<h2 style="margin-top:40px">${esc(t('Bubbles that sat this week', lang))}</h2><p class="muted small">${esc(t('What they discussed and supported stays in the bubble. It is never shown here.', lang))}</p><div class="rlist">${items.map(r => `<article class="rcard"><div class="from">${esc(r.from)}</div></article>`).join('')}</div>` : `<p class="empty">${week ? esc(t('No bubbles to mention for this week yet.', lang)) : esc(t('The first bubbles open in week 1, on {date}.', lang, { date: awst(weekOpens(1), false, lang) }))}</p>`;
  const body = `<section class="sect"><div class="eyebrow">${esc(t('Reflections', lang))}</div><h1>${esc(t('The bubbles, week by week', lang))}</h1>
<p class="lead">${esc(t('Each week, bubbles sit with the question. How bubbles vote and what they discuss stays with the bubble. Authors may share their own ideas, shown with whether they moved forward.', lang))}</p>${nav}${qbox(lang, true)}${rs}
<p style="margin-top:34px"><a class="btn" href="/circles#join">${esc(t('Put your name forward', lang))}</a></p></section>`;
  return layout({ title: 'Reflections', body, lang, current: 'reflections', noindex: isPreview() });
}

export function adminPage() {
  const body = `<div id="admin"><section class="sect"><p class="empty">Loading…</p></section></div>`;
  return layout({ title: 'Circles admin', body, noindex: true, scripts: '<script src="/circles-assets/admin.js" defer></script>' });
}
export { TOTAL_WEEKS };

// ---------- one-click yes for personal invitations (22 Nov 2026) ----------
// GET only shows the page (email scanners open links); the seat is claimed only by pressing the button (POST).
const YES_CSS = `.yes1{max-width:680px;margin:0 auto;text-align:center}.yes1 .lead{margin:10px auto 18px}
.yesbtn{font-size:22px;padding:18px 44px;min-height:64px;border-radius:999px}.yes1 form .field{max-width:420px;margin:0 auto 14px;text-align:start}
.yes1 .tiny{max-width:520px;margin:12px auto 0}.yes1 details{max-width:460px;margin:22px auto 0;text-align:start}.yes1 details summary{text-align:center;cursor:pointer}`;
const yesOpts = (lang, country) => countryOptions(lang).map(([k, n]) => `<option value="${k}"${k === country ? ' selected' : ''}>${esc(n)}</option>`).join('');
function yesConsent(lang) {
  const notice = t('privacy notice', lang);
  const s = esc(t('By saying yes you confirm you are 18 or over and accept the privacy notice.', lang)), link = `<a href="/circles/privacy" target="_blank" rel="noopener">${esc(notice)}</a>`;
  return s.includes(esc(notice)) ? s.replace(esc(notice), link) : `${s} <a href="/circles/privacy" target="_blank" rel="noopener">${esc(t('Privacy', lang))}</a>`;
}
export function invitePage({ lang, token, needEmail = false, needCountry = false, country = '', turnstileKey, error = '' }) {
  const body = `<style>${YES_CSS}</style><section class="sect yes1">
 <h1>${esc(t("Welcome. You've been personally invited.", lang))}</h1>
 <p class="lead">${esc(t('Join a bubble of five to help find the best ideas.', lang))}</p>
 <p>${esc(t('You can remain anonymous, share your thinking and vote on which ideas deserve to progress.', lang))}</p>
 <p style="font-size:1.2em;margin-top:22px"><b>${esc(t('Are you available for Round 1, beginning 1 January 2027?', lang))}</b></p>
 <form method="post" action="/circles/join" style="margin-top:26px">
  <input type="hidden" name="invite" value="${esc(token)}"><input type="hidden" name="lang" value="${esc(lang)}">
  ${needEmail ? `<div class="field"><label for="y-email">${esc(t('Your email', lang))}</label><input id="y-email" name="email" type="email" autocomplete="email" maxlength="160" required></div>` : ''}
  ${needCountry ? `<div class="field"><label for="y-country">${esc(t('Country', lang))}</label><select id="y-country" name="country" required><option value="">${esc(t('Choose…', lang))}</option>${yesOpts(lang, country)}</select></div>` : ''}
  <div class="hp" aria-hidden="true"><label>Website <input name="website" tabindex="-1" autocomplete="off"></label></div>
  ${turnstileKey ? `<div class="cf-turnstile" data-sitekey="${esc(turnstileKey)}" data-appearance="interaction-only" data-callback="cxYesReady" style="display:flex;justify-content:center;margin:8px 0"></div>` : ''}
  ${error ? `<p class="msg err" role="alert">${esc(error)}</p>` : ''}
  ${clarityBlock(lang)}
  <button class="btn yesbtn" type="submit" id="yesBtn">${esc(t("Yes, I'm available", lang))}</button>
  <p class="clar-r">${esc(needEmail ? t('Pressing yes emails you a link to confirm your place. Nothing is published, and you can step back or delete your details at any time.', lang) : t('Pressing yes saves your place and emails you a link to manage it. Nothing is published, and you can step back or delete your details at any time.', lang))}</p>
  <p class="tiny muted">${yesConsent(lang)}</p>
 </form>
 ${signLine(lang)}
</section>`;
  // A quick press before the invisible check has finished waits a moment and then goes through by itself.
  const wait = `<script>(function(){var ok=false,want=false,f=document.getElementById('yesBtn').form;window.cxYesReady=function(){ok=true;if(want)f.submit();};
f.addEventListener('submit',function(e){var i=f.querySelector('[name="cf-turnstile-response"]');if(ok||(i&&i.value))return;e.preventDefault();want=true;var b=document.getElementById('yesBtn');b.disabled=true;b.textContent=${JSON.stringify(t('One moment…', lang)).replace(/</g, '\\u003c')};});})();</script>`;
  return layout({ title: 'Welcome', body, lang, noindex: true,
    scripts: turnstileKey ? '<script src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer></script>' + wait : '' });
}
export function inviteThanksPage({ lang, manageToken = '', checkEmail = false, already = false, country = '' }) {
  const body = `<style>${YES_CSS}</style><section class="sect yes1">
 <div class="eyebrow">${esc(t('Thank you', lang))}</div>
 <h1>${esc(checkEmail ? t('Nearly there', lang) : t('You’re in.', lang))}</h1>
 <p class="lead">${esc(checkEmail ? t('Please check your email and press the button to confirm your place.', lang) : t('We’ll remind you on 31 December and on 1 January.', lang))}</p>
 ${!checkEmail ? `<p>${esc(t('On Friday 1 January 2027 your bubble link arrives by email, Perth time. Bring your wisdom to the table.', lang))}</p>` : ''}
 <p style="margin-top:22px"><a class="btn" href="/practice">${esc(t('Try a practice Thought Bubble', lang))}</a></p>
 ${manageToken && !already ? `<details><summary>${esc(t('More choices (optional)', lang))}</summary>
  <form method="post" action="/circles/manage" style="margin-top:14px"><input type="hidden" name="t" value="${esc(manageToken)}"><input type="hidden" name="op" value="details">
   <div class="field"><label for="m-name">${esc(t('Your name', lang))} <span class="muted">${esc(t('(optional)', lang))}</span></label><input id="m-name" name="name" maxlength="80" autocomplete="off"><div class="hint">${esc(t('Used only to greet you in your emails. Bubbles are anonymous.', lang))}</div></div>
   <div class="field"><label for="m-country">${esc(t('Country', lang))}</label><select id="m-country" name="country"><option value="">${esc(t('Choose…', lang))}</option>${yesOpts(lang, country)}</select></div>
   <p style="text-align:center"><button class="btn ghost" type="submit">${esc(t('Save', lang))}</button></p></form></details>` : ''}
 ${signLine(lang)}
</section>`;
  return layout({ title: 'Thank you', body, lang, noindex: true });
}

/** Public log of merges in the live 33-week path. Idea text is shown only after week 33 fades. */
export async function mergeLogPage(q, { lang = 'en', now = new Date() } = {}) {
  const open = +now > +weekFades(TOTAL_WEEKS);
  let rows = [];
  try { rows = await q(`SELECT * FROM cx_merge_log ORDER BY id`); } catch (e) { rows = []; }
  const list = !open
    ? `<p>No ideas have been merged yet in the 33-week decisions. A public list will appear here after the 33 weeks have ended. The 33 weeks begin on 1 January 2027.</p>`
    : (rows.length
      ? `<ol class="mlog">${rows.map(r => `<li><p>${esc(r.reason)}</p><p dir="auto"><strong>Kept.</strong> ${esc(r.into_body)}</p><p dir="auto"><strong>Merged in, with credit.</strong> ${esc(r.from_body)}</p></li>`).join('')}</ol>`
      : `<p>No ideas have been merged yet.</p>`);
  return layout({
    title: 'When two ideas are treated as one', lang, current: '', noindex: false,
    body: `<style>.mlog{padding-left:1.2rem}.mlog li{margin:0 0 1.1rem}</style>
<section class="sect">
<h1>When two ideas are treated as one</h1>
<p class="lead">If two ideas in the 33-week decisions are the same, or almost the same, they are kept together and the credit is combined. Only exact, or very nearly exact, wording is merged. The same idea written in another language is not merged today. This log is public once the 33 weeks have ended.</p>
${list}
<p><a href="/circles/hopes">Back to Thought Bubbles</a> · <a href="https://theperthagreement.com/how-the-maths-works">How the maths works</a></p>
</section>`
  });
}

