import {head,get,del} from '@vercel/blob';
export const MAX=10*1024*1024, MAXFILES=3;
export const MIME={pdf:'application/pdf',docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',odt:'application/vnd.oasis.opendocument.text'};
export const PATH_RE=/^p\/[a-f0-9]{32}\/[A-Za-z0-9][A-Za-z0-9._-]{0,79}\.(pdf|docx|odt)$/;
export function safeName(n,ext){let b=String(n||'document').replace(/\.[^.]*$/,'').normalize('NFKD').replace(/[^\w.-]+/g,'-').replace(/[-_.]{2,}/g,'-').replace(/^[-_.]+|[-_.]+$/g,'').slice(0,60)||'document';return b+'.'+ext;}
export function sniff(buf){
  if(buf.length>=5&&buf.subarray(0,5).toString('latin1')==='%PDF-')return 'pdf';
  if(buf.length>=4&&buf[0]===0x50&&buf[1]===0x4b&&buf[2]===3&&buf[3]===4){
    if(buf.subarray(30,38).toString('latin1')==='mimetype'&&buf.subarray(38,77).toString('latin1')==='application/vnd.oasis.opendocument.text')return 'odt';
    const s=buf.toString('latin1');if(s.includes('[Content_Types].xml')&&s.includes('word/document.xml'))return 'docx';}
  return null;}
async function readAll(stream){const ch=[];let n=0;for await(const c of stream){n+=c.length;if(n>MAX+1)throw new Error('too big');ch.push(Buffer.from(c));}return Buffer.concat(ch);}
// Validate an uploaded private blob; deletes it if invalid. Returns {pathname,name,kind,size} or throws Error(user message).
export async function checkUpload(pathname,origName){
  if(!PATH_RE.test(String(pathname||'')))throw new Error('A file upload was not recognised. Please try again.');
  let h;try{h=await head(pathname);}catch{throw new Error('An uploaded file could not be found. Please try again.');}
  const bad=async m=>{try{await del(pathname)}catch{}throw new Error(m);};
  if(h.size>MAX)return bad('Each file must be 10 MB or smaller.');
  const r=await get(pathname,{access:'private'});if(!r||r.statusCode!==200)return bad('An uploaded file could not be read.');
  let buf;try{buf=await readAll(r.stream);}catch{return bad('Each file must be 10 MB or smaller.');}
  const kind=sniff(buf),ext=pathname.split('.').pop();
  if(!kind||kind!==ext)return bad('Only PDF, Word (.docx) and OpenDocument (.odt) files can be attached.');
  return {pathname,name:safeName(origName||pathname.split('/').pop(),kind),kind,size:buf.length};}
export async function dropFiles(q,commentId){const a=await q(`SELECT pathname FROM attachments WHERE comment_id=$1`,[commentId]);
  if(a.length){await del(a.map(x=>x.pathname));}await q(`DELETE FROM attachments WHERE comment_id=$1`,[commentId]);return a.length;}
