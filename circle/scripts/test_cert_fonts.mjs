// Certificate PDFs for names in other scripts (23 Nov 2026). Run: node scripts/test_cert_fonts.mjs
import 'regenerator-runtime/runtime.js';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
const X = await import('../lib/circles/practice-ai.js');
const C = await import('../lib/circles/practice-cert.js');
const fontkit = (await import('@pdf-lib/fontkit')).default;
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('ok  ', m); } else { fail++; console.log('FAIL', m); } };
const hasPdftotext = (() => { try { execFileSync('pdftotext', ['-v'], { stdio: 'ignore' }); return true; } catch { return false; } })();
const names = [['محمد', 'noto-sans-arabic.ttf'], ['王小明', 'noto-sans-sc.ttf'], ['Анна Петрова', 'noto-serif.ttf'], ['Kate Smith', 'italic'], ['अनीता शर्मा', 'noto-sans-devanagari.ttf'], ['山田花子', 'noto-sans-sc.ttf']];
for (const [name, font] of names) {
  ok(await C.nameFontFile(name) === font, `${name}: drawn with ${font}`);
  for (const [label, make] of [['practice', X.pcertPdf], ['founding', C.certPdf]]) {
    const pdf = await make({ name, date: '23 November 2026', code: label === 'practice' ? 'PR-ABCD-EFGH' : 'FP-ABCD-EFGH' });
    ok(pdf && pdf.subarray(0, 5).toString() === '%PDF-' && pdf.length < 1_200_000, `${name}: the ${label} certificate PDF is made (${pdf ? Math.round(pdf.length / 1024) + ' KB' : 'none'})`);
    // Devanagari conjuncts are single glyphs, so text extraction cannot rebuild them; the drawing was checked by eye.
    if (pdf && hasPdftotext && !/[\u0900-\u097f]/.test(name)) {
      const f = `/tmp/cert-font-test-${process.pid}.pdf`; fs.writeFileSync(f, pdf);
      const txt = execFileSync('pdftotext', [f, '-']).toString().replace(/[\u200e\u200f\u202a-\u202e]/g, ''); fs.unlinkSync(f);
      ok(txt.includes(name), `${name}: the ${label} PDF carries the whole name as text`);
    }
  }
}
ok(await C.nameFontFile('김민수') === null && await X.pcertPdf({ name: '김민수', date: '1 January 2027', code: 'PR-ABCD-EFGH' }) === null, 'a script the fonts cannot draw gives no PDF (never a broken one)');
const noPdf = X.certEmail({ name: '김민수', code: 'PR-ABCD-EFGH', date: '1 January 2027', base: 'https://preview.test', pdf: false });
ok(!/attached as a PDF|is attached/.test(noPdf.text + noPdf.html), 'and then the email does not claim a PDF is attached');
// fontkit's subsetter writes short offsets when it can, so every glyph must have an even length (assets padded with fontTools).
// (inter-medium.ttf is embedded whole, not subset.)
for (const f of ['newsreader-display.ttf', 'newsreader-text.ttf', 'newsreader-italic.ttf', 'noto-serif.ttf', 'noto-sans-arabic.ttf', 'noto-sans-devanagari.ttf', 'noto-sans-sc.ttf']) {
  const fk = fontkit.create(fs.readFileSync(new URL('../lib/circles/assets/' + f, import.meta.url)));
  const offs = fk.loca?.offsets || [];
  ok(offs.every((o, i) => i === 0 || (o - offs[i - 1]) % 2 === 0), `${f}: every glyph has an even length, so subsetting keeps every letter`);
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
