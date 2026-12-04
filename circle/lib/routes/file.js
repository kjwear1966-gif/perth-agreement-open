import {Readable} from 'node:stream';
import {get} from '@vercel/blob';
import {db} from '../core.js';
import {MIME} from '../files.js';
export default async function h(req,res){const nf=()=>{res.statusCode=404;res.setHeader('Content-Type','text/plain');res.end('Not found');};
try{const id=parseInt(new URL(req.url,'http://x').searchParams.get('id'),10);if(!id)return nf();
const q=await db();const a=await q(`SELECT a.pathname,a.name,a.kind FROM attachments a JOIN comments c ON c.id=a.comment_id WHERE a.id=$1 AND c.status='approved' AND NOT c.is_private`,[id]);
if(!a.length)return nf();const r=await get(a[0].pathname,{access:'private'});if(!r||r.statusCode!==200)return nf();
res.setHeader('Content-Type',MIME[a[0].kind]);res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Content-Disposition',`${a[0].kind==='pdf'?'inline':'attachment'}; filename="${a[0].name}"`);
res.setHeader('Cache-Control','private, no-cache');res.setHeader('Content-Security-Policy',"sandbox; default-src 'none'");
Readable.fromWeb(r.stream).pipe(res);}catch(e){console.error(e);nf();}}
