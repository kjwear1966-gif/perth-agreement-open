// Rebuilds lib/circles/i18n-retired.json: English keys matching BANNED that no code uses any more.
// Fails if live code still uses a banned key. Run: node scripts/build_i18n_retired.mjs
import fs from 'node:fs';
import { BANNED } from './banned_wording.mjs';
const dir = 'lib/circles/';
const keys = new Set();
for (const f of fs.readdirSync(dir).filter(f => /^i18n-.*\.json$/.test(f) && f !== 'i18n-retired.json')) for (const k of Object.keys(JSON.parse(fs.readFileSync(dir + f, 'utf8')))) keys.add(k);
const codeFiles = [...fs.readdirSync(dir).filter(f => f.endsWith('.js')).map(f => dir + f), ...fs.readdirSync('public/circles-assets').filter(f => f.endsWith('.js')).map(f => 'public/circles-assets/' + f), 'lib/core.js', 'lib/shell.js', ...fs.readdirSync('api').filter(f => f.endsWith('.js')).map(f => 'api/' + f)];
const code = codeFiles.filter(f => !/relay\.js$/.test(f)).map(f => fs.readFileSync(f, 'utf8')).join('\n');
// The same code with JS string escapes undone (\u2019, \' and so on), so keys written with escapes are found.
const plain = code.replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16))).replace(/\\(['"`\\])/g, '$1');
const dataFiles = fs.readdirSync(dir).filter(f => f.endsWith('.json') && !f.startsWith('i18n-')).map(f => fs.readFileSync(dir + f, 'utf8')).join('\n');
const usedAnywhere = k => code.includes(k) || plain.includes(k) || dataFiles.includes(JSON.stringify(k).slice(1, -1));
const old = fs.existsSync(dir + 'i18n-retired.json') ? JSON.parse(fs.readFileSync(dir + 'i18n-retired.json', 'utf8')) : [];
const out = new Set(old.filter(k => !code.includes(k) && !plain.includes(k)));
const stillUsed = [];
for (const k of keys) if (BANNED.test(k)) { if (code.includes(k) || code.includes(k.replace(/'/g, "\\'"))) stillUsed.push(k); else out.add(k); }
// 23 Nov 2026 (combined branch): also retire every key no code uses any more (old long hopes page, old practice
// wording, "circle" era strings). They stay in the dictionaries for the record but are never shipped to the browser.
for (const k of keys) if (!usedAnywhere(k)) out.add(k);
fs.writeFileSync(dir + 'i18n-retired.json', JSON.stringify([...out], null, 1));
console.log(out.size + ' retired keys');
if (stillUsed.length) { console.error('STILL USED IN CODE:\n' + stillUsed.join('\n')); process.exit(1); }
