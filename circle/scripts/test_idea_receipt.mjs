/** Mock tests: success/fail receipt UX contract (no live POSTs, no DB writes). */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

const app = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const openApi = fs.readFileSync(new URL('../api/open.js', import.meta.url), 'utf8');
const commentApi = fs.readFileSync(new URL('../api/comment.js', import.meta.url), 'utf8');
const index = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
const css = fs.readFileSync(new URL('../public/style.css', import.meta.url), 'utf8');

function ok(name){ console.log('PASS', name); }

// API returns id+status on success
assert.match(openApi, /RETURNING id,status/);
assert.match(openApi, /status:ins\[0\]\.status/);
assert.match(commentApi, /RETURNING id,status/);
assert.match(commentApi, /status:r\[0\]\.status/);
ok('api returns id and status');

// HTML has receipt panels
assert.match(index, /id="oDone"/);
assert.match(index, /id="cDone"/);
assert.match(index, /Thank you — your idea has been received/);
assert.match(index, /pending moderation/);
assert.doesNotMatch(index, /not published yet/);
assert.match(index, /We have saved what you submitted/);
assert.match(index, /publishing rules/);
assert.match(index, /publishing-rules/);
assert.doesNotMatch(index, /endorsement guaranteed|we promise to publish|AI suggests/i);
ok('receipt panels present and cautious');

// CSS high-contrast panel
assert.match(css, /\.recv-panel\{[^}]*color:#18324a/);
assert.match(css, /border:2px solid #18324a/);
ok('recv-panel contrast styles');

// Client: disable button, retain on fail, showRecv only on ok, network hint
assert.match(app, /function showRecv/);
assert.match(app, /btn\.disabled=true/);
assert.match(app, /Your text is still here/);
assert.match(app, /do not submit again/);
assert.match(app, /showRecv\('#oDone'/);
assert.match(app, /showRecv\('#cDone'/);
assert.match(app, /catch\(err\)/);
assert.match(app, /oDoneAgain/);
assert.match(app, /scrollIntoView/);
// must NOT clear form before confirmed success on open path: reset only after ok
const openHandler = app.slice(app.indexOf("$('#orvSubmit')"), app.indexOf("$('#orvSubmit')") + 1200);
assert.match(openHandler, /if\(!r\.ok\)/);
assert.ok(openHandler.indexOf("$('#of').reset()") > openHandler.indexOf('if(!r.ok)'));
ok('client success/fail/retain/disable patterns');

// Mock success vs fail response shapes the UI expects
function handleMock(r){
  if(!r || r.ok!==true) return {panel:false, retain:true, status:null, id:null};
  return {panel:true, retain:false, status:r.status||'pending', id:r.id??null};
}
assert.deepEqual(handleMock({ok:true,id:17,status:'pending'}), {panel:true,retain:false,status:'pending',id:17});
assert.deepEqual(handleMock({ok:false,error:'x'}), {panel:false,retain:true,status:null,id:null});
assert.deepEqual(handleMock(null), {panel:false,retain:true,status:null,id:null});
ok('mock success/failure contract');

console.log('ALL_PASS');
