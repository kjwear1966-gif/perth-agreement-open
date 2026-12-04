// "Founding Participant" certificate for the practice round (22 Nov 2026).
// Same look as the First Class Honours certificate (main-site/img/first-class-honours.jpg): the
// background is that artwork with its own wording lifted out (founding-cert-bg.jpg, 1440 x 953).
// One layout, three renderers: the web page (HTML over the artwork), the PNG download (canvas, in the
// browser, so any script in a name draws) and the PDF (pdf-lib + fontkit: Latin, Cyrillic and Greek in the certificate
// fonts; Arabic (shaped, right to left), Devanagari and Chinese/Japanese names in Noto Sans, OFL, see assets/OFL-noto.txt).
// Signed "The Custodian, The Perth Agreement". Every line states only what happened: the person completed
// a practice bubble (wrote and voted) before the first bubbles open on Friday 1 January 2027.
import crypto from 'node:crypto';
import { asset } from './records.js';
import { esc } from './pages.js';

export const CW = 1440, CH = 953;
export const CERT_TITLE = 'Founding Participant';
export const CERT_LINES = ['for completing a practice bubble of The Perth Agreement,', 'writing an idea and voting with fellow members, ahead of', 'the first bubbles opening on Friday 1 January 2027.'];
export const CERT_AWARD = 'Awarded on completion of the practice round, before Day 1';
export const CERT_CLOSE = 'Recognised as a Founding Participant.';
export const CERT_SIGNED = ['The Custodian', 'The Perth Agreement'];
export const VERIFY_HOST = 'circle.theperthagreement.com';
const NAVY = '#14233d', INK = '#1d2a36', GOLD = '#8a6420', GREY = '#4a5560', GOLD2 = '#7a5618';

// Codes: FP-XXXX-XXXX from 30 unambiguous characters (no 0/O, 1/I/L, U).
const ALPHA = '23456789ABCDEFGHJKMNPQRSTVWXYZ';
export function newCode() {
  const b = crypto.randomBytes(8); let s = '';
  for (let i = 0; i < 8; i++) s += ALPHA[b[i] % ALPHA.length];
  return `FP-${s.slice(0, 4)}-${s.slice(4)}`;
}
export const CODE_RE = /^FP-[2-9A-HJKMNP-TV-Z]{4}-[2-9A-HJKMNP-TV-Z]{4}$/;
export const normCode = c => String(c || '').trim().toUpperCase().replace(/\s+/g, '');
export const perthDate = d => new Intl.DateTimeFormat('en-AU', { timeZone: 'Australia/Perth', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(d));

/** The layout, in pixels of the 1440 x 953 artwork. Each item is centred on x. */
export function certSpec({ name, date, code, sample = false }) {
  const verify = `${sample ? 'No. FP-0000-0000' : 'No. ' + code}  \u00b7  ${VERIFY_HOST}/practice/verify`;
  return [
    { kind: 'caps', text: CERT_TITLE, x: 720, y: 378, big: 76, small: 58, track: 2.5, color: NAVY, font: 'display', max: 900 },
    { kind: 'text', text: name, x: 720, y: 464, size: 46, font: 'italic', color: NAVY, max: 760, min: 22, name: true },
    ...CERT_LINES.map((l, i) => ({ kind: 'text', text: l, x: 720, y: 522 + i * 29, size: 22.5, font: 'text', color: INK, max: 700 })),
    { kind: 'text', text: CERT_AWARD.toUpperCase(), x: 720, y: 626, size: 15.5, font: 'text', color: GOLD2, track: 2.6, max: 760 },
    { kind: 'text', text: CERT_CLOSE, x: 720, y: 668, size: 30, font: 'italic', color: NAVY, max: 700 },
    { kind: 'text', text: verify, x: 720, y: 703, size: 13, font: 'sans', color: GREY, max: 520, track: 0.2 },
    { kind: 'text', text: CERT_SIGNED[0], x: 306, y: 838, size: 31, font: 'italic', color: NAVY, max: 290, halo: true },
    { kind: 'text', text: CERT_SIGNED[1].toUpperCase(), x: 306, y: 866, size: 12.5, font: 'sans', color: GOLD2, track: 2.2, max: 290, halo: true },
    { kind: 'text', text: date, x: 1128, y: 860, size: 30, font: 'italic', color: NAVY, max: 290, halo: true }
  ];
}

const FONT_CSS = { display: "500 {s} 'Newsreader',Georgia,serif", text: "400 {s} 'Newsreader',Georgia,serif", italic: "italic 400 {s} 'Newsreader',Georgia,serif", sans: "500 {s} 'Inter',system-ui,sans-serif" };
export const CERT_CSS = `
.fpc{container-type:inline-size;position:relative;width:100%;max-width:1200px;margin:0 auto;aspect-ratio:1440/953;background:#f4ead6 url(/circles-assets/founding-cert-bg.jpg) center/100% 100% no-repeat;box-shadow:0 18px 50px rgba(14,29,43,.18);overflow:hidden;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.fpc span{position:absolute;white-space:nowrap;line-height:1;transform:translate(-50%,-80%)}
.fpc .caps b{font-weight:inherit}
@media print{@page{size:A4 landscape;margin:8mm}header,footer,.pv,.skip,.noprint{display:none!important}main{padding:0!important}.fpc{box-shadow:none;max-width:none}}`;
/** Estimated size for the name on the web page (the PNG and PDF measure exactly): wide scripts count double. */
export function nameSize(it) {
  const em = [...String(it.text)].reduce((a, ch) => a + (/[\u1100-\u11ff\u2e80-\ua4cf\uac00-\ud7af\uf900-\ufaff\uff00-\uffef]/.test(ch) ? 1 : 0.47), 0);
  return Math.max(it.min || 22, Math.min(it.size, it.max / Math.max(em, 1)));
}
/** The certificate as HTML (positions scale with the width via container units). */
export function certHtml(opts, specFn = certSpec, labelFn = null) {
  const k = 100 / CW, spec = specFn(opts);
  const label = labelFn ? labelFn(opts) : opts.sample ? `Sample Founding Participant certificate` : `Founding Participant certificate${opts.name ? ` for ${opts.name}` : ''}, ${opts.date}, number ${opts.code}`;
  const spans = spec.map(it => {
    const style = s => `left:${(it.x * k).toFixed(3)}cqw;top:${(it.y * k).toFixed(3)}cqw;font:${FONT_CSS[it.font].replace('{s}', (s * k).toFixed(3) + 'cqw')};color:${it.color};letter-spacing:${((it.track || 0) * k).toFixed(3)}cqw${it.halo ? ';text-shadow:0 0 .35cqw rgba(250,243,228,.95),0 0 .7cqw rgba(250,243,228,.8)' : ''}`;
    if (it.kind === 'caps') {
      const html = it.text.toUpperCase().split(' ').map(w => `<b style="font-size:${(it.big * k).toFixed(3)}cqw">${esc(w[0])}</b>${esc(w.slice(1))}`).join(' ');
      return `<span class="caps" style="${style(it.small)}">${html}</span>`;
    }
    return `<span${it.name ? ' class="nm"' : ''} style="${style(it.name ? nameSize(it) : it.size)}" dir="${it.dir && !it.name ? it.dir : 'auto'}">${esc(it.text)}</span>`;
  }).join('');
  return `<div class="fpc" role="img" aria-label="${esc(label)}">${spans}</div>`;
}

// ---------- PDF ----------
let F = null;
const covered = (fk, s) => [...s].every(ch => /\s/.test(ch) || fk.hasGlyphForCodePoint(ch.codePointAt(0)));
// Fallback fonts for names, tried in order. Read only when a name needs them (the Chinese one is large).
const NAME_FALLBACKS = ['noto-serif.ttf', 'noto-sans-arabic.ttf', 'noto-sans-devanagari.ttf', 'noto-sans-sc.ttf'];
const fb = {};
/** The first font that can draw every letter of the name, or null. */
// fontkit's Indic (Devanagari) shaper needs the regenerator runtime as a global.
const loadFontkit = async () => { await import('regenerator-runtime/runtime.js'); return (await import('@pdf-lib/fontkit')).default; };
export async function nameFontFile(name) {
  const fontkit = await loadFontkit();
  F ||= { display: asset('newsreader-display.ttf'), text: asset('newsreader-text.ttf'), italic: asset('newsreader-italic.ttf'), sans: asset('inter-medium.ttf'), bg: asset('founding-cert-bg.jpg') };
  if (covered(fontkit.create(F.italic), name || '')) return 'italic';
  for (const f of NAME_FALLBACKS) { fb[f] ||= asset(f); if (covered(fontkit.create(fb[f]), name)) return f; }
  return null;
}
/** True when the embedded certificate fonts can draw every non-name line of a spec (t1118). */
export async function pdfCanDrawSpec(spec) {
  const fontkit = await loadFontkit();
  F ||= { display: asset('newsreader-display.ttf'), text: asset('newsreader-text.ttf'), italic: asset('newsreader-italic.ttf'), sans: asset('inter-medium.ttf'), bg: asset('founding-cert-bg.jpg') };
  const fk = {}; const get = k => (fk[k] ||= fontkit.create(F[k]));
  return spec.every(it => it.name || covered(get(it.kind === 'caps' ? 'display' : it.font), it.kind === 'caps' ? it.text.toUpperCase() : it.text));
}
/** True when the PDF can draw this name. */
export const pdfCanDraw = async name => !!(await nameFontFile(name));
/** A one-page PDF the same shape as the artwork, or null when the name needs a script our embedded fonts lack. */
export async function certPdf(opts, specFn = certSpec, meta = { title: 'Founding Participant' }) {
  try { return await certPdf0(opts, specFn, meta); } catch (e) { console.error('cert pdf', String(e.message).slice(0, 120)); return null; }
}
async function certPdf0(opts, specFn, meta) {
  const { PDFDocument, rgb } = await import('pdf-lib');
  const fontkit = await loadFontkit();
  const which = await nameFontFile(opts.name || '');
  if (!which) return null;
  const doc = await PDFDocument.create(); doc.registerFontkit(fontkit);
  doc.setTitle(opts.name ? `${meta.title} · ${opts.name}` : meta.title); doc.setAuthor('The Custodian, The Perth Agreement'); doc.setSubject('The Perth Agreement practice round'); doc.setCreator('The Perth Agreement');
  const fonts = { display: await doc.embedFont(F.display, { subset: true }), text: await doc.embedFont(F.text, { subset: true }), italic: await doc.embedFont(F.italic, { subset: true }), sans: await doc.embedFont(F.sans) };
  const nameFont = which === 'italic' ? fonts.italic : await doc.embedFont(fb[which], { subset: true });
  const PW = 842, s = PW / CW, PH = CH * s;
  const page = doc.addPage([PW, PH]);
  page.drawImage(await doc.embedJpg(F.bg), { x: 0, y: 0, width: PW, height: PH });
  const col = h => rgb(parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255);
  const width = (f, t, size, track) => f.widthOfTextAtSize(t, size) + track * Math.max(0, [...t].length - 1);
  const draw = (f, t, x, y, size, color, track) => {
    if (!track) { page.drawText(t, { x, y, size, font: f, color }); return; }
    for (const ch of t) { page.drawText(ch, { x, y, size, font: f, color }); x += f.widthOfTextAtSize(ch, size) + track; }
  };
  for (const it of specFn(opts)) {
    const y = PH - it.y * s, color = col(it.color);
    if (it.kind === 'caps') {
      const words = it.text.toUpperCase().split(' '); const f = fonts.display;
      let big = it.big * s, small = it.small * s, tr = it.track * s;
      const runs = () => words.flatMap((w, i) => [[w[0], big], [w.slice(1) + (i < words.length - 1 ? ' ' : ''), small]]);
      const tw = () => runs().reduce((a, [t, z]) => a + width(f, t, z, tr) + tr, -tr);
      while (tw() > it.max * s && small > 10) { big *= 0.97; small *= 0.97; }
      let x = PW / 2 - tw() / 2;
      for (const [t, z] of runs()) { draw(f, t, x, y, z, color, tr); x += width(f, t, z, tr) + tr; }
      continue;
    }
    const f = it.name ? nameFont : fonts[it.font];
    let size = it.size * s; const tr = (it.track || 0) * s;
    while (width(f, it.text, size, tr) > it.max * s && size > (it.min || 8) * s) size -= 0.25;
    draw(f, it.text, it.x * s - width(f, it.text, size, tr) / 2, y, size, color, tr);
  }
  return Buffer.from(await doc.save());
}

// ---------- PNG (browser canvas) ----------
/** Client script: draws the same layout onto a canvas and downloads a PNG. Needs window.FPC = {spec, file}. */
export const CANVAS_JS = `(function(){var F=${JSON.stringify(FONT_CSS)};
function load(){return Promise.all([document.fonts.load('500 40px Newsreader'),document.fonts.load('italic 400 40px Newsreader'),document.fonts.load('400 40px Newsreader'),document.fonts.load('500 20px Inter')]).catch(function(){})}
function drawText(c,t,x,y,track){if(!track){c.fillText(t,x,y);return}var a=Array.from(t),w=0;a.forEach(function(ch){w+=c.measureText(ch).width+track});w-=track;var cx=x-w/2;c.textAlign='left';a.forEach(function(ch){c.fillText(ch,cx,y);cx+=c.measureText(ch).width+track});c.textAlign='center'}
function render(scale){var S=window.FPC,cv=document.createElement('canvas');cv.width=${CW}*scale;cv.height=${CH}*scale;var c=cv.getContext('2d');var img=new Image();
return new Promise(function(ok,no){img.onload=function(){c.drawImage(img,0,0,cv.width,cv.height);c.scale(scale,scale);c.textAlign='center';c.textBaseline='alphabetic';
S.spec.forEach(function(it){c.fillStyle=it.color;if(it.kind==='caps'){var ws=it.text.toUpperCase().split(' '),big=it.big,sm=it.small,tr=it.track,runs,tw;
function mk(){runs=[];ws.forEach(function(w,i){runs.push([w[0],big]);runs.push([w.slice(1)+(i<ws.length-1?' ':''),sm])});tw=-tr;runs.forEach(function(r){c.font=F.display.replace('{s}',r[1]+'px');Array.from(r[0]).forEach(function(ch){tw+=c.measureText(ch).width+tr})})}
mk();while(tw>it.max&&sm>10){big*=.97;sm*=.97;mk()}var x=it.x-tw/2;c.textAlign='left';runs.forEach(function(r){c.font=F.display.replace('{s}',r[1]+'px');Array.from(r[0]).forEach(function(ch){c.fillText(ch,x,it.y);x+=c.measureText(ch).width+tr})});c.textAlign='center';return}
var size=it.size;function setF(){c.font=F[it.font].replace('{s}',size+'px')}setF();var tr=it.track||0;function w(){var a=Array.from(it.text);return c.measureText(it.text).width+tr*(a.length-1)}while(w()>it.max&&size>(it.min||8)){size-=.5;setF()}c.direction=it.name?'inherit':(it.dir||'ltr');if(it.halo){c.shadowColor='rgba(250,243,228,.95)';c.shadowBlur=8}drawText(c,it.text,it.x,it.y,tr);c.shadowBlur=0});ok(cv)};img.onerror=no;img.src='/circles-assets/founding-cert-bg.jpg'})}
window.fpcPng=function(btn){btn&&(btn.disabled=true);load().then(function(){return render(2)}).then(function(cv){cv.toBlob(function(b){var a=document.createElement('a');a.href=URL.createObjectURL(b);a.download=window.FPC.file;document.body.appendChild(a);a.click();setTimeout(function(){URL.revokeObjectURL(a.href);a.remove()},1500);btn&&(btn.disabled=false)},'image/png')}).catch(function(){btn&&(btn.disabled=false);alert('Sorry, the image could not be made here. Please use Print instead.')})};
})();`;
