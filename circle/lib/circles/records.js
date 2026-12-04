// One dated record per person.
//  - Issued when someone puts their name forward and confirms by email ("Founding Record" before
//    1 January 2027 AWST, "Dated Record" after). There is no second certificate.
//  - It shows the name, the date and time in Perth, and the stage: "Founding Period, N days before Week 1"
//    or "Week N of 33" with a row of 33 marks. Light on the page moves from dawn (founding) toward gold (late weeks).
//  - On the person's own private page, the circle weeks they took part in are listed quietly, below the record.
// Each record has a public number (TPA-000001), an unguessable private page, a print-ready landscape
// PDF, and a salted SHA-256 fingerprint. Deleting your details deletes your record and its pages.
// Weekly, the records dated in a closed week can be bundled and timestamped through OpenTimestamps
// (CIRCLES_OTS=on). Only the bundle's 32-byte digest leaves the server; no names or emails.
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { awst, weekOpens, weekFades, weekAt, TOTAL_WEEKS } from './time.js';
import { esc, QUESTION, layout } from './pages.js';
import { t } from './i18n.js';
import * as OTS from './ots.js';

export const FOUNDING_BEFORE = Date.parse('2027-01-01T00:00:00+08:00');
export const CLOSING = 'This record marks when you stepped forward.';
export const SIGNED = ['The Custodian', 'The Perth Agreement'];
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ASSETS = [path.join(HERE, 'assets'), path.join(process.cwd(), 'lib/circles/assets')];
export function asset(name) { for (const d of ASSETS) { const f = path.join(d, name); if (fs.existsSync(f)) return fs.readFileSync(f); } throw new Error('missing asset ' + name); }
const secret = () => { const s = process.env.SESSION_SECRET; if (!s) throw new Error('SESSION_SECRET missing'); return s; };
const sha = s => crypto.createHash('sha256').update(s).digest('hex');
export const recordNo = n => 'TPA-' + String(n).padStart(6, '0');
export const tokenFor = salt => crypto.createHmac('sha256', secret()).update('record:' + salt).digest('base64url');
export const tokenHash = t => sha('cxrec:' + t);
export const titleOf = r => +new Date(r.at) < FOUNDING_BEFORE ? 'Founding Record' : 'Dated Record';
const DAY = 864e5;
const perthYmd = d => new Date(+new Date(d) + 8 * 3600e3).toISOString().slice(0, 10);
/** Where the record sits in the 33 weeks: { founding, days } before 1 January 2027, else { week } (1..33). */
export function stageOf(at) {
  const t = +new Date(at);
  if (t < FOUNDING_BEFORE) {
    const days = Math.round((Date.parse('2027-01-01T00:00:00Z') - Date.parse(perthYmd(t) + 'T00:00:00Z')) / DAY);
    return { founding: true, days, week: 0 };
  }
  return { founding: false, week: Math.min(TOTAL_WEEKS, Math.max(1, weekAt(new Date(t)))) };
}
export function stageLine(at) {
  const s = stageOf(at);
  return s.founding ? `Founding Period, ${s.days} ${s.days === 1 ? 'day' : 'days'} before Week 1` : `Week ${s.week} of ${TOTAL_WEEKS}`;
}
/** 0 at dawn (founding period) to 1 at the last week. */
export const lightOf = at => { const s = stageOf(at); return s.founding ? 0 : (s.week - 1) / (TOTAL_WEEKS - 1); };
const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
const DAWN = [206, 170, 196], NOON_GOLD = [226, 172, 78];
/** The soft wash of light over the swans: rose-lilac dawn, warming to gold by the late weeks. */
export const glowOf = at => { const t = lightOf(at); return { rgb: mix(DAWN, NOON_GOLD, t), a: 0.26 + 0.08 * t }; };
/** A Perth date and time, e.g. "Wednesday 18 November 2026 · 2:30 pm AWST". */
export const datedLine = at => awst(at).replace(/ at /, ' \u00b7 ');
export const shortPrint = fp => String(fp).slice(0, 16).toUpperCase().replace(/(.{4})(?=.)/g, '$1 ');
const perthDay = d => new Intl.DateTimeFormat('en-AU', { timeZone: 'Australia/Perth', day: 'numeric', month: 'long', year: 'numeric' }).formatToParts(new Date(d)).reduce((o, p) => (o[p.type] = p.value, o), {});
/** "1–7 January 2027", or "29 January – 4 February 2027". */
export function weekDates(n) {
  const a = perthDay(weekOpens(n)), b = perthDay(weekFades(n));
  if (a.year !== b.year) return `${a.day} ${a.month} ${a.year} – ${b.day} ${b.month} ${b.year}`;
  if (a.month !== b.month) return `${a.day} ${a.month} – ${b.day} ${b.month} ${b.year}`;
  return `${a.day}\u2013${b.day} ${a.month} ${a.year}`;
}
export function fingerprintOf(r) {
  // Salted, so the public fingerprint cannot be traced back to a name. The salt is deleted with the person.
  return sha(JSON.stringify({ v: 1, kind: r.kind, no: r.no, name: r.name, at: new Date(r.at).toISOString(), week: r.week_no ?? null, circle: r.circle_label ?? null, salt: r.salt }));
}

async function insertRecord(q, rec) {
  rec.salt = crypto.randomBytes(18).toString('base64url');
  rec.fingerprint = fingerprintOf(rec);
  const token = tokenFor(rec.salt);
  const r = await q(`INSERT INTO cx_records(person_id,kind,no,name,at,week_no,circle_id,circle_label,salt,token_hash,fingerprint)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) ON CONFLICT (no) DO NOTHING RETURNING *`,
    [rec.person_id, rec.kind, rec.no, rec.name, new Date(rec.at).toISOString(), rec.week_no ?? null, rec.circle_id ?? null, rec.circle_label ?? null, rec.salt, tokenHash(token), rec.fingerprint]);
  if (r.length) return { rec: r[0], token, created: true };
  const ex = (await q(`SELECT * FROM cx_records WHERE no=$1`, [rec.no]))[0];
  return { rec: ex, token: tokenFor(ex.salt), created: false };
}
/** The person's number, given once, in the order people confirm. Never reused. */
export async function numberFor(q, personId) {
  const r = await q(`SELECT record_no FROM cx_people WHERE id=$1`, [personId]);
  if (!r.length) return null;
  if (r[0].record_no) return r[0].record_no;
  const n = (await q(`SELECT nextval('cx_record_seq')::int n`))[0].n;
  const u = await q(`UPDATE cx_people SET record_no=$2 WHERE id=$1 AND record_no IS NULL RETURNING record_no`, [personId, n]);
  return u.length ? u[0].record_no : (await q(`SELECT record_no FROM cx_people WHERE id=$1`, [personId]))[0].record_no;
}
export async function ensureFounding(q, person) {
  const n = await numberFor(q, person.id);
  const at = person.confirmed_at || new Date();
  return insertRecord(q, { person_id: person.id, kind: +new Date(at) < FOUNDING_BEFORE ? 'founding' : 'dated', no: recordNo(n), name: person.name, at });
}
/** Circle weeks this person took part in (wrote something the circle could see, and the circle has closed). */
export async function weeksTakenPart(q, personId) {
  const r = await q(`SELECT DISTINCT c.week_no FROM cx_members m JOIN cx_circles c ON c.id=m.circle_id
    WHERE m.person_id=$1 AND c.status<>'open' AND EXISTS (SELECT 1 FROM cx_posts x WHERE x.member_id=m.id AND x.status='visible') ORDER BY c.week_no`, [personId]);
  return r.map(x => x.week_no);
}
export const recordUrl = (base, token) => `${base}/circles/record/${token}`;
export async function findByToken(q, token) {
  if (!/^[A-Za-z0-9_-]{40,60}$/.test(token || '')) return null;
  const r = await q(`SELECT r.* FROM cx_records r JOIN cx_people p ON p.id=r.person_id WHERE r.token_hash=$1 AND r.kind<>'participation' AND p.status IN ('active','paused')`, [tokenHash(token)]);
  return r[0] || null;
}
export async function foundingTokenOf(q, personId) {
  const r = await q(`SELECT salt FROM cx_records WHERE person_id=$1 AND kind IN ('founding','dated') LIMIT 1`, [personId]);
  return r.length ? tokenFor(r[0].salt) : null;
}

// ---------- the certificate, as a web page ----------
const CERT_CSS = `
.recwrap{max-width:1120px;margin:0 auto;padding:26px 18px 10px}
.cert{container-type:inline-size;position:relative;isolation:isolate;width:100%;aspect-ratio:297/210;margin:0 auto;background:#f8f2e4 url(/circles-assets/record-bg.jpg) center bottom/cover no-repeat;box-shadow:0 18px 50px rgba(14,29,43,.16);border:1px solid #dccca6;color:#0e1d2b;overflow:hidden;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.cert .glow{position:absolute;inset:0;pointer-events:none;background:linear-gradient(180deg,rgba(var(--glow),var(--glow-a)) 0%,rgba(var(--glow),calc(var(--glow-a)*.55)) 42%,rgba(var(--glow),0) 78%)}
.cert .frame{position:absolute;inset:1.3cqw;border:1px solid rgba(176,132,46,.55);pointer-events:none}
.cert .ccard{position:absolute;left:25cqw;right:25cqw;top:4.6cqw;bottom:4.6cqw;background:rgba(255,252,245,.86);border:1px solid rgba(176,132,46,.6);display:flex;flex-direction:column;align-items:center;justify-content:center;padding:1.6cqw 3.2cqw;text-align:center}
.cert .seal{width:5.6cqw;height:5.6cqw;margin:0 auto .7cqw;display:block}
.cert .eb{font-family:var(--sans);font-size:.95cqw;letter-spacing:.28em;text-transform:uppercase;color:#a87d2c;margin:0}
.cert .ttl{font-family:var(--serif);font-weight:500;font-size:2.7cqw;line-height:1.15;margin:.5cqw 0 0;color:#0e1d2b}
.cert .rule{width:6.5cqw;height:1px;background:#b8892b;margin:1.1cqw auto}
.cert .nm{font-family:var(--serif);font-weight:500;font-size:3.6cqw;line-height:1.1;margin:.6cqw 0 .7cqw;color:#0e1d2b;overflow-wrap:anywhere}
.cert .when{font-family:var(--serif);font-size:1.35cqw;line-height:1.4;margin:0 auto;color:#1d2a36}
.cert .stage{font-family:var(--sans);font-size:.9cqw;letter-spacing:.16em;text-transform:uppercase;color:#8a6420;margin:.55cqw 0 0}
.cert .marks{display:grid;grid-template-columns:repeat(33,1fr);gap:.32cqw;width:38cqw;max-width:100%;margin:.8cqw auto 0;align-items:center}
.cert .marks i{display:block;aspect-ratio:1;border-radius:50%;box-sizing:border-box}
.cert .marks .p{background:rgba(176,132,46,.5)}
.cert .marks .f{border:1px solid rgba(110,118,126,.55)}
.cert .marks .y{background:#0e1d2b;box-shadow:0 0 0 .18cqw #fffcf5,0 0 0 .34cqw #b0842e;transform:scale(1.25)}
.recweeks{max-width:640px;margin:18px auto 0;text-align:center;font-size:15px;color:#3b4652}
.recweeks b{display:block;font-family:var(--sans);font-size:12px;letter-spacing:.18em;text-transform:uppercase;color:#8a6420;font-weight:600;margin-bottom:4px}.cert .qb{border:1px solid rgba(176,132,46,.75);padding:.9cqw 1.6cqw 1cqw;margin:1.2cqw auto 1.1cqw;max-width:40cqw;background:rgba(255,253,248,.7)}
.cert .ql{font-family:var(--sans);font-size:.8cqw;letter-spacing:.26em;text-transform:uppercase;color:#a87d2c;margin:0 0 .35cqw}
.cert .qt{font-family:var(--serif);font-size:1.45cqw;line-height:1.35;margin:0;color:#0e1d2b;text-wrap:balance}
.cert .close{font-family:var(--serif);font-style:italic;font-size:1.18cqw;line-height:1.45;color:#3b4652;margin:0 auto;max-width:40cqw;text-wrap:balance}
.cert .sig{margin:1.2cqw 0 0;font-family:var(--serif);font-size:1.3cqw;line-height:1.3}
.cert .sig i{display:block;font-size:1.5cqw}
.cert .sig span{display:block;font-family:var(--sans);font-size:.8cqw;letter-spacing:.24em;text-transform:uppercase;color:#a87d2c;margin-top:.25cqw}
.cert .no{margin:1cqw 0 0;font-family:var(--sans);font-size:.82cqw;color:#5d6670;line-height:1.5;letter-spacing:.02em}
.recactions{display:flex;gap:12px;justify-content:center;align-items:center;flex-wrap:wrap;margin:26px 0 8px}
.recactions .btn.ghost{padding:13px 26px;font-size:15.5px;min-width:150px}
.recnote{max-width:640px;margin:10px auto 0;font-size:14px;color:#5d6670;text-align:center}
@media (max-width:760px){
 .recwrap{padding:14px 10px 6px}
 .cert{aspect-ratio:auto;background-size:100% auto;background-position:center bottom;padding:16px 14px 48vw}
 .cert .ccard{position:relative;inset:auto;padding:20px 16px}
 .cert .frame{inset:6px}
 .cert .seal{width:56px;height:56px;margin-bottom:8px}
 .cert .eb{font-size:10px}.cert .ttl{font-size:25px;margin-top:6px}.cert .rule{width:60px;margin:12px auto}
 .cert .nm{font-size:32px;margin:6px 0 8px}.cert .when{font-size:15.5px}.cert .stage{font-size:10.5px;margin-top:6px}
 .cert .marks{width:100%;gap:2.5px;margin-top:10px}.cert .marks .y{box-shadow:0 0 0 1.5px #fffcf5,0 0 0 3px #b0842e}
 .cert .qb{padding:10px 12px 12px;margin:14px auto 12px;max-width:none}.cert .ql{font-size:9.5px}.cert .qt{font-size:17px}
 .cert .close{font-size:14.5px;max-width:none}.cert .sig{font-size:14px;margin-top:14px}.cert .sig i{font-size:17px}.cert .sig span{font-size:9.5px}
 .cert .no{font-size:11px;margin-top:12px}
}
@media print{
 @page{size:A4 landscape;margin:0}
 html,body{background:#fff!important}
 header,footer,.pv,.skip,.recactions,.recnote,.recweeks,.sign{display:none!important}
 main,.recwrap{padding:0!important;margin:0!important;max-width:none!important}
 .cert{width:297mm;height:210mm;aspect-ratio:auto;box-shadow:none;border:0;page-break-after:avoid}
}`;
export function marksHtml(at) {
  const st = stageOf(at);
  if (st.founding) return '';
  const cls = n => n < st.week ? 'p' : n === st.week ? 'y' : 'f';
  return `<div class="marks" aria-hidden="true">${Array.from({ length: TOTAL_WEEKS }, (_, i) => `<i class="${cls(i + 1)}"></i>`).join('')}</div>`;
}
export function certificateHtml(r, { verifyBase }) {
  const vurl = `${verifyBase}/circles/verify/${r.no}`;
  const g = glowOf(r.at);
  return `<div class="cert" role="img" aria-label="${esc(titleOf(r))} for ${esc(r.name)}, number ${esc(r.no)}, ${esc(stageLine(r.at))}" style="--glow:${g.rgb.join(',')};--glow-a:${g.a.toFixed(3)}"><div class="glow"></div><div class="frame"></div><div class="ccard">
<img class="seal" src="/circles-assets/seal.png" alt="" width="120" height="120">
<p class="eb">The Perth Agreement</p><h1 class="ttl">${esc(titleOf(r))}</h1><div class="rule"></div>
<p class="nm">${esc(r.name)}</p><p class="when">${esc(datedLine(r.at))}</p>
<p class="stage">${esc(stageLine(r.at))}</p>${marksHtml(r.at)}
<div class="qb"><p class="ql">The question</p><p class="qt">${esc(QUESTION)}</p></div>
<p class="close">${esc(CLOSING)}</p>
<p class="sig"><i>${esc(SIGNED[0])}</i><span>${esc(SIGNED[1])}</span></p>
<p class="no">${esc(titleOf(r))} No. ${esc(r.no)} · Fingerprint ${esc(shortPrint(r.fingerprint))}<br>Verify at ${esc(vurl.replace(/^https?:\/\//, ''))}</p>
</div></div>`;
}
export function recordPage(r, { token, base, lang = 'en', weeks = [] }) {
  const took = weeks.length ? `<div class="recweeks"><b>Circle weeks you took part in</b>${weeks.map(w => `Week ${w} of ${TOTAL_WEEKS} · ${esc(weekDates(w))}`).join('<br>')}</div>` : '';
  const body = `<style>${CERT_CSS}</style><div class="recwrap">${certificateHtml(r, { verifyBase: base })}
<div class="recactions"><button class="btn ghost" type="button" onclick="window.print()">Print</button><a class="btn" href="/circles/record/${esc(token)}/pdf">Download PDF</a><a class="btn ghost" href="/circles/verify/${esc(r.no)}">Verify</a></div>
${took}<p class="recnote">This page is private to you; only someone with this link can see it. It is a dated record, kept while you take part. If you ask us to delete your details, this page and the PDF link go too.</p></div>`;
  return layout({ title: titleOf(r), body, lang, noindex: true });
}

// ---------- the certificate, as a landscape A4 PDF ----------
/** A smooth 1x256 PNG of the light wash (same curve as the page's CSS gradient), stretched over the PDF page. */
function glowPng(at) {
  const g = glowOf(at), h = 256, raw = Buffer.alloc(h * 5);
  for (let y = 0; y < h; y++) {
    const f = y / (h - 1), a = f < 0.42 ? 1 - 0.45 * f / 0.42 : f < 0.78 ? 0.55 * (1 - (f - 0.42) / 0.36) : 0;
    raw[y * 5] = 0; raw[y * 5 + 1] = g.rgb[0]; raw[y * 5 + 2] = g.rgb[1]; raw[y * 5 + 3] = g.rgb[2]; raw[y * 5 + 4] = Math.round(255 * g.a * a);
  }
  const crcT = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = b => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (t, d) => { const len = Buffer.alloc(4); len.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(1, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
let fontCache = null;
async function pdfFonts(doc) {
  const fontkit = (await import('@pdf-lib/fontkit')).default;
  doc.registerFontkit(fontkit);
  fontCache ||= { display: asset('newsreader-display.ttf'), text: asset('newsreader-text.ttf'), italic: asset('newsreader-italic.ttf'), sans: asset('inter-medium.ttf'), noto: asset('noto-serif.ttf') };
  const fk = fontkit.create(fontCache.display), nk = fontkit.create(fontCache.noto);
  return { fk, nk, F: fontCache };
}
const covered = (font, s) => [...s].every(ch => /\s/.test(ch) || font.hasGlyphForCodePoint(ch.codePointAt(0)));
/** Returns a PDF Buffer, or null when the name uses a script our embedded fonts cannot draw (the page offers Print instead). */
export async function recordPdf(r, { verifyBase }) {
  const { PDFDocument, rgb, pushGraphicsState, popGraphicsState, setCharacterSpacing } = await import('pdf-lib');
  const doc = await PDFDocument.create();
  const { fk, nk, F } = await pdfFonts(doc);
  const nameFontBytes = covered(fk, r.name) ? F.display : covered(nk, r.name) ? F.noto : null;
  if (!nameFontBytes) return null;
  doc.setTitle(`${titleOf(r)} ${r.no} · The Perth Agreement`); doc.setAuthor('The Perth Agreement'); doc.setSubject(QUESTION); doc.setCreator('The Perth Agreement'); doc.setProducer('The Perth Agreement');
  doc.setCreationDate(new Date(r.created_at || r.at)); doc.setModificationDate(new Date(r.created_at || r.at));
  const disp = await doc.embedFont(F.display, { subset: true }), text = await doc.embedFont(F.text, { subset: true }), ital = await doc.embedFont(F.italic, { subset: true }), sans = await doc.embedFont(F.sans, { subset: false });
  const nameF = nameFontBytes === F.display ? disp : await doc.embedFont(F.noto, { subset: true });
  const W = 841.89, H = 595.28, page = doc.addPage([W, H]);
  const navy = rgb(14 / 255, 29 / 255, 43 / 255), gold = rgb(176 / 255, 132 / 255, 46 / 255), ink = rgb(29 / 255, 42 / 255, 54 / 255), soft = rgb(59 / 255, 70 / 255, 82 / 255), muted = rgb(93 / 255, 102 / 255, 112 / 255);
  const bg = await doc.embedJpg(asset('record-bg.jpg'));
  const bh = H, bw = bg.width * (H / bg.height);
  page.drawRectangle({ x: 0, y: 0, width: W, height: H, color: rgb(248 / 255, 242 / 255, 228 / 255) });
  page.drawImage(bg, { x: (W - bw) / 2, y: 0, width: bw, height: bh });
  // The light: a soft wash from the top, dawn in the founding period, warming to gold by the late weeks.
  const glow = await doc.embedPng(glowPng(r.at));
  page.drawImage(glow, { x: 0, y: 0, width: W, height: H });
  page.drawRectangle({ x: 11, y: 11, width: W - 22, height: H - 22, borderColor: gold, borderWidth: 0.6, borderOpacity: 0.6 });
  const cx0 = W * 0.25, cw = W * 0.5, cy0 = W * 0.046, ch = H - 2 * W * 0.046;
  page.drawRectangle({ x: cx0, y: cy0, width: cw, height: ch, color: rgb(1, 252 / 255, 245 / 255), opacity: 0.86, borderColor: gold, borderWidth: 0.7, borderOpacity: 0.7 });
  const inner = cw - 2 * 24;
  const wrap = (s, font, size, max) => { const out = []; let line = ''; for (const word of s.split(/\s+/)) { const t = line ? line + ' ' + word : word; if (font.widthOfTextAtSize(t, size) > max && line) { out.push(line); line = word; } else line = t; } if (line) out.push(line); return out; };
  // Build the stack top-down, then centre it vertically in the card.
  const items = [];
  const seal = await doc.embedPng(asset('seal.png'));
  items.push({ h: 48, gap: 8, draw: y => page.drawImage(seal, { x: W / 2 - 24, y: y - 48, width: 48, height: 48 }) });
  const spaced = (s, font, size, color, sp) => ({ h: size, gap: 0, draw: y => { const w = font.widthOfTextAtSize(s, size) + sp * (s.length - 1); page.pushOperators(pushGraphicsState(), setCharacterSpacing(sp)); page.drawText(s, { x: W / 2 - w / 2, y: y - size * 0.8, size, font, color }); page.pushOperators(setCharacterSpacing(0), popGraphicsState()); } });
  const lines = (arr, font, size, color, lh, gap) => ({ h: arr.length * size * lh, gap, draw: y => arr.forEach((l, i) => page.drawText(l, { x: W / 2 - font.widthOfTextAtSize(l, size) / 2, y: y - size * 0.85 - i * size * lh, size, font, color })) });
  items.push({ ...spaced('THE PERTH AGREEMENT', sans, 7.6, gold, 2.1), gap: 6 });
  items.push(lines([titleOf(r)], disp, 23, navy, 1.1, 8));
  items.push({ h: 1, gap: 10, draw: y => page.drawLine({ start: { x: W / 2 - 27, y }, end: { x: W / 2 + 27, y }, thickness: 0.7, color: gold }) });
  let ns = 30; while (nameF.widthOfTextAtSize(r.name, ns) > inner && ns > 14) ns -= 1;
  items.push(lines(nameF === disp || ns >= 14 ? wrap(r.name, nameF, ns, inner) : [r.name], nameF, ns, navy, 1.1, 6));
  items.push(lines([datedLine(r.at)], text, 11.6, ink, 1.3, 6));
  const st = stageOf(r.at), dark = rgb(138 / 255, 100 / 255, 32 / 255), grey = rgb(110 / 255, 118 / 255, 126 / 255);
  items.push({ ...spaced(stageLine(r.at).toUpperCase(), sans, 7.2, dark, 1.3), gap: st.founding ? 12 : 9 });
  if (!st.founding) {
    const d = 5.4, gp = 2.6, rowW = TOTAL_WEEKS * d + (TOTAL_WEEKS - 1) * gp;
    items.push({ h: d + 3, gap: 11, draw: y => { for (let n = 1; n <= TOTAL_WEEKS; n++) {
      const x = W / 2 - rowW / 2 + (n - 1) * (d + gp) + d / 2, yy = y - (d + 3) / 2;
      if (n < st.week) page.drawCircle({ x, y: yy, size: d / 2, color: gold, opacity: 0.5 });
      else if (n === st.week) { page.drawCircle({ x, y: yy, size: d / 2 + 2.1, color: rgb(1, 252 / 255, 245 / 255), borderColor: gold, borderWidth: 0.9 }); page.drawCircle({ x, y: yy, size: d / 2 + 0.5, color: navy }); }
      else page.drawCircle({ x, y: yy, size: d / 2 - 0.3, borderColor: grey, borderWidth: 0.5, borderOpacity: 0.6 });
    } } });
  }
  const qLines = wrap(QUESTION, text, 12.4, inner - 60);
  const qh = 7 + 6.8 + 6 + qLines.length * 12.4 * 1.32 + 9;
  items.push({ h: qh, gap: 10, draw: y => {
    const bw2 = Math.max(...qLines.map(l => text.widthOfTextAtSize(l, 12.4))) + 36;
    page.drawRectangle({ x: W / 2 - bw2 / 2, y: y - qh, width: bw2, height: qh, color: rgb(1, 253 / 255, 248 / 255), opacity: 0.7, borderColor: gold, borderWidth: 0.7, borderOpacity: 0.8 });
    spaced('THE QUESTION', sans, 6.6, gold, 1.8).draw(y - 8);
    lines(qLines, text, 12.4, navy, 1.32, 0).draw(y - 8 - 6.8 - 6);
  } });
  items.push(lines(wrap(CLOSING, ital, 10.2, inner - 40), ital, 10.2, soft, 1.42, 10));
  items.push(lines([SIGNED[0]], ital, 13, navy, 1.2, 3));
  items.push({ ...spaced(SIGNED[1].toUpperCase(), sans, 6.6, gold, 1.8), gap: 10 });
  const vurl = `${verifyBase}/circles/verify/${r.no}`.replace(/^https?:\/\//, '');
  items.push(lines([`${titleOf(r)} No. ${r.no} · Fingerprint ${shortPrint(r.fingerprint)}`, `Verify at ${vurl}`], sans, 7, muted, 1.5, 0));
  const total = items.reduce((s, it, i) => s + it.h + (i < items.length - 1 ? it.gap : 0), 0);
  let y = cy0 + ch / 2 + total / 2;
  for (const it of items) { it.draw(y); y -= it.h + it.gap; }
  return Buffer.from(await doc.save({ useObjectStreams: true }));
}

// ---------- verify ----------
export async function verifyLookup(q, no) {
  no = String(no || '').trim().toUpperCase();
  if (!/^TPA-\d{6}$/.test(no)) return { no, rec: null };
  const r = await q(`SELECT r.kind,r.no,r.at,r.week_no,r.circle_label,r.fingerprint,r.stamp_week,r.person_id FROM cx_records r JOIN cx_people p ON p.id=r.person_id WHERE r.no=$1 AND r.kind<>'participation' AND p.status IN ('active','paused')`, [no]);
  if (!r.length) return { no, rec: null };
  const rec = r[0];
  const weeks = [rec.stamp_week].filter(Boolean);
  const stamps = weeks.length ? await q(`SELECT week_no,digest,status,bitcoin_height,stamped_at,upgraded_at FROM cx_stamps WHERE week_no = ANY($1::int[])`, [weeks]) : [];
  delete rec.person_id;
  return { no, rec, stamps: Object.fromEntries(stamps.map(s => [s.week_no, s])) };
}
function stampLine(s) {
  if (!s) return '';
  if (s.status === 'complete') return `Independently timestamped: this record is in the week ${s.week_no} bundle, whose fingerprint is anchored in Bitcoin block ${esc(s.bitcoin_height)}. <a href="/circles/verify/week/${s.week_no}.ots">Proof (.ots)</a> · <a href="/circles/verify/week/${s.week_no}.txt">Bundle fingerprints</a>`;
  if (s.status === 'pending') return `This record is in the week ${s.week_no} bundle. Its timestamp has been requested and is waiting for confirmation.`;
  return '';
}
export function verifyPage({ no, rec, stamps = {}, lang = 'en' }) {
  const form = `<form method="get" action="/circles/verify" class="vform" style="margin:22px auto 0;display:flex;gap:10px;justify-content:center;flex-wrap:wrap"><input id="vno" name="no" aria-label="Record number" value="${esc(no || '')}" placeholder="TPA-000001" style="max-width:220px;text-align:center" autocomplete="off"><button class="btn" type="submit">Verify</button></form>`;
  let inner;
  if (!no) inner = `<p>Every record carries a number such as <b>TPA-000001</b>. Enter it to check that the record is genuine.</p>${form}`;
  else if (!rec) inner = `<p>There is no record with the number <b>${esc(no)}</b>.</p><p class="muted">Records are removed when the person they belong to asks us to delete their details.</p>${form}`;
  else {
    const rows = [['Record', `${esc(titleOf(rec))} No. ${esc(rec.no)}`],
      ['Dated', esc(datedLine(rec.at))], ['Stage', esc(stageLine(rec.at))],
      ['Fingerprint', `<code style="font-size:13px;line-height:1.7;display:inline-block;max-width:330px">${esc(String(rec.fingerprint).toUpperCase().replace(/(.{4})(?=.)/g, '$1 '))}</code>`]];
    const st = stampLine(stamps[rec.stamp_week]);
    inner = `<p style="font-size:20px;font-family:var(--serif)"><b>This is a genuine record</b> of The Perth Agreement.</p>
<dl class="vdl" style="max-width:560px;margin:18px auto;text-align:center">${rows.map(([k, v]) => `<dt style="font-size:12px;letter-spacing:.2em;text-transform:uppercase;color:var(--gold);margin-top:14px">${k}</dt><dd style="margin:4px 0 0">${v}</dd>`).join('')}</dl>
${st ? `<p class="small">${st}</p>` : ''}
<p class="tiny" style="margin-top:22px">The fingerprint printed on the record should match the start of the one above. Names and email addresses are never shown here.</p>${form}`;
  }
  const body = `<section class="sect"><div class="card"><div class="eyebrow">Verify a record</div><h1 style="font-size:32px">Is this record genuine?</h1>${inner}</div></section>`;
  return layout({ title: 'Verify a record', body, lang, noindex: true });
}

// ---------- weekly bundles and timestamps ----------
export const otsOn = () => process.env.CIRCLES_OTS === 'on';
export const bundleText = leaves => leaves.map(l => l + '\n').join('');
/** Bundle a closed week's records into one fingerprint. Safe to call many times. */
export async function bundleWeek(q, n, { now = new Date(), fetchImpl } = {}) {
  if (n < 1 || n > TOTAL_WEEKS) return { skipped: 'range' };
  if ((await q(`SELECT 1 FROM cx_stamps WHERE week_no=$1`, [n])).length) return { skipped: 'done' };
  if ((await q(`SELECT 1 FROM cx_circles WHERE week_no=$1 AND status='open' LIMIT 1`, [n])).length) return { skipped: 'open' };
  const leaves = (await q(`SELECT id,fingerprint FROM cx_records WHERE stamp_week IS NULL AND kind<>'participation' AND at <= $1 ORDER BY fingerprint`, [weekFades(n).toISOString()]));
  const fps = leaves.map(l => l.fingerprint);
  const digest = sha(bundleText(fps));
  const ins = await q(`INSERT INTO cx_stamps(week_no,digest,leaves,n,status,created_at) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT (week_no) DO NOTHING RETURNING week_no`, [n, digest, fps, fps.length, fps.length ? 'off' : 'empty', now.toISOString()]);
  if (!ins.length) return { skipped: 'done' };
  if (leaves.length) await q(`UPDATE cx_records SET stamp_week=$2 WHERE id = ANY($1::int[])`, [leaves.map(l => l.id), n]);
  const out = { week: n, leaves: fps.length, digest };
  if (fps.length && otsOn()) out.stamp = await stampWeek(q, n, { fetchImpl, now });
  return out;
}
export async function stampWeek(q, n, { fetchImpl = fetch, now = new Date() } = {}) {
  const s = (await q(`SELECT * FROM cx_stamps WHERE week_no=$1`, [n]))[0];
  if (!s || !['off', 'failed'].includes(s.status)) return { skipped: true };
  try {
    const r = await OTS.stamp(Buffer.from(s.digest, 'hex'), { fetchImpl });
    await q(`UPDATE cx_stamps SET status='pending', ots=$2, stamped_at=$3, error=$4 WHERE week_no=$1`, [n, r.ots.toString('base64'), now.toISOString(), r.errors.join('; ').slice(0, 300) || null]);
    return { status: 'pending', calendars_missed: r.errors.length };
  } catch (e) {
    await q(`UPDATE cx_stamps SET status='failed', error=$2 WHERE week_no=$1`, [n, String(e.message).slice(0, 300)]);
    return { status: 'failed' };
  }
}
/** Daily: bundle any closed week, stamp bundles waiting for the switch, and upgrade pending proofs. */
export async function stampsTick(q, { now = new Date(), fetchImpl = fetch } = {}) {
  const out = { bundled: [], stamped: [], upgraded: [] };
  const weeks = await q(`SELECT no FROM cx_weeks w WHERE drawn_at IS NOT NULL AND no>=1 AND NOT EXISTS (SELECT 1 FROM cx_stamps s WHERE s.week_no=w.no) ORDER BY no`);
  for (const { no } of weeks) { if (weekFades(no) > now && (await q(`SELECT 1 FROM cx_circles WHERE week_no=$1 AND status='open' LIMIT 1`, [no])).length) continue; const b = await bundleWeek(q, no, { now, fetchImpl }); if (!b.skipped) out.bundled.push(no); }
  if (!otsOn()) return out;
  for (const { week_no } of await q(`SELECT week_no FROM cx_stamps WHERE status IN ('off','failed') AND n>0 ORDER BY week_no`)) { await stampWeek(q, week_no, { fetchImpl, now }); out.stamped.push(week_no); }
  for (const s of await q(`SELECT week_no, ots FROM cx_stamps WHERE status='pending' AND stamped_at < $1`, [new Date(+now - 2 * 3600e3).toISOString()])) {
    try {
      const u = await OTS.upgrade(Buffer.from(s.ots, 'base64'), { fetchImpl });
      if (u.bitcoin.length) { await q(`UPDATE cx_stamps SET status='complete', ots=$2, bitcoin_height=$3, upgraded_at=$4 WHERE week_no=$1`, [s.week_no, u.ots.toString('base64'), Math.min(...u.bitcoin), now.toISOString()]); out.upgraded.push(s.week_no); }
    } catch { /* next run */ }
  }
  return out;
}

// ---------- emails ----------
/** The small swan emblem. Gmail does not show data: images, so it travels as a CID inline PNG
 *  (multipart/related, which Gmail shows), or as a public https URL when CIRCLES_EMBLEM_URL is set (production). */
export const EMBLEM_CID = 'tpa-swan';
export function emblem() {
  if (process.env.CIRCLES_EMBLEM_URL) return { src: process.env.CIRCLES_EMBLEM_URL, attachments: undefined };
  return { src: 'cid:' + EMBLEM_CID, attachments: [{ filename: 'the-perth-agreement-swan.png', content: asset('swan-emblem-mail.png').toString('base64'), content_id: EMBLEM_CID, content_type: 'image/png' }] };
}
const SANS = 'Arial,Helvetica,sans-serif';
/** Keep "Week 1" and "2:30 pm AWST" together on narrow phones. */
const keep = h => h.replace(/Week (\d+)/g, 'Week&nbsp;$1').replace(/(\d{1,2}:\d{2}) (am|pm) AWST/g, '$1&nbsp;$2&nbsp;AWST');
export function foundingEmail(rec, { recordLink, manageLink, nextDraw, sample, lang = 'en' }) {
  const e = emblem(), title = t(titleOf(rec), lang), stage = stageLine(rec.at), when = datedLine(rec.at);
  const Q = t(QUESTION, lang);
  const closing = t(CLOSING, lang);
  const signed0 = t(SIGNED[0], lang);
  const first = stageOf(rec.at).founding;
  const nextLine = nextDraw ? (first
    ? t('The first bubbles open on {date}. To be in one, confirm on your place page with one of two choices: “I have an idea to share” or “I’m here to judge”. Confirmations close 24 hours before the bubbles open.', lang, { date: awst(nextDraw, false) })
    : t('The next groups open on {date}. To be in one, confirm on your place page with one of two choices: “I have an idea to share” or “I’m here to judge”. Confirmations close 24 hours before the bubbles open.', lang, { date: awst(nextDraw, false) })) : '';
  const html = `<!doctype html><html lang="${lang}" dir="${lang==='ar'?'rtl':'ltr'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title></head><body style="margin:0;background:#f7f3ea;padding:28px 12px;font-family:Georgia,'Times New Roman',serif;color:#14202b">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:540px;background:#fffdf8;border:1px solid #e3d8c2;border-radius:6px"><tr><td align="center" style="padding:32px 26px 28px;text-align:center">
${sample ? `<p style="font-family:${SANS};font-size:12px;color:#8a5a00;background:#fbf1dc;border-radius:4px;padding:8px 10px;margin:0 0 18px">${esc(sample)}</p>` : ''}
<img src="${esc(e.src)}" width="56" height="56" alt="The Perth Agreement swan" style="display:block;margin:0 auto 12px;width:56px;height:56px;border:0;border-radius:28px">
<div style="font-family:${SANS};font-size:11px;letter-spacing:.24em;text-transform:uppercase;color:#a87d2c">The Perth Agreement</div>
<div style="font-size:15px;color:#3b4652;margin-top:4px">${esc(title)} No. ${esc(rec.no)}</div>
<div style="width:56px;height:1px;background:#b8892b;margin:14px auto;line-height:1px;font-size:1px">&nbsp;</div>
<h1 style="font-weight:500;font-size:30px;line-height:1.2;margin:0 0 8px;color:#0e1d2b">${esc(rec.name)}</h1>
<p style="font-size:16px;line-height:1.5;margin:0;color:#1d2a36">${keep(esc(when))}</p>
<p style="font-family:${SANS};font-size:11px;letter-spacing:.12em;text-transform:uppercase;color:#8a6420;margin:6px 0 18px">${keep(esc(stage))}</p>
<div style="border:1px solid #c9a55a;border-radius:4px;padding:12px 16px;margin:0 auto 16px;background:#fffaf0">
<div style="font-family:${SANS};font-size:10px;letter-spacing:.24em;text-transform:uppercase;color:#a87d2c;margin-bottom:5px">${esc(t('The question', lang))}</div>
<div style="font-size:18px;line-height:1.4;color:#0e1d2b">${esc(Q)}</div></div>
<p style="font-size:16px;font-style:italic;line-height:1.5;color:#3b4652;margin:0 0 18px">${esc(closing)}</p>
<p style="margin:0 0 18px"><a href="${esc(recordLink)}" style="display:inline-block;background:#0e1d2b;color:#ffffff;text-decoration:none;font-family:${SANS};font-weight:600;font-size:15px;padding:13px 30px;border-radius:999px">${esc(t('See your record', lang))}</a></p>
<p style="font-size:15px;font-style:italic;margin:0;color:#0e1d2b">${esc(signed0)}</p>
<p style="font-family:${SANS};font-size:10px;letter-spacing:.22em;text-transform:uppercase;color:#a87d2c;margin:2px 0 0">${esc(SIGNED[1])}</p>
${nextLine ? `<p style="font-family:${SANS};font-size:13px;line-height:1.55;color:#5d6670;margin:20px 0 0">${esc(nextLine)}</p>` : ''}
<p style="font-family:${SANS};font-size:12px;line-height:1.55;color:#6b737b;margin:12px 0 0">${esc(t('You can step back, or ask us to delete your details, at any time:', lang))} <a href="${esc(manageLink)}" style="color:#6b737b">${esc(t('See or change my place', lang).toLowerCase())}</a>. ${esc(t('Deleting your details also removes your record.', lang))}</p>
</td></tr></table>
<p style="text-align:center;font-size:12px;color:#8a8f94;font-family:${SANS};margin:14px 0 0">The Perth Agreement · Perth, Western Australia</p>
</td></tr></table></body></html>`;
  const text = [sample || '', 'The Perth Agreement', `${title} No. ${rec.no}`, '', rec.name, when, stage, '', t('The question', lang) + ': ' + Q, '', closing, '',
    `${t('See your record', lang)}: ${recordLink}`, '', [signed0, SIGNED[1]].join(', '), '', nextLine, '', `${t('You can step back, or ask us to delete your details, at any time:', lang)} ${manageLink}`, t('Deleting your details also removes your record.', lang), '', 'The Perth Agreement · Perth, Western Australia'].join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
  return { subject: t('Your {title}, No. {no}', lang, { title, no: rec.no }), kind: 'posterity', html, text, attachments: e.attachments };
}
