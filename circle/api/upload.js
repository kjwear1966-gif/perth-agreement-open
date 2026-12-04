import {handleUpload} from '@vercel/blob/client';
import {db,send,session,body,ipKey,limited} from '../lib/core.js';
import {PATH_RE,MAX,MIME} from '../lib/files.js';
export default async function h(req,res){try{if(req.method!=='POST')return send(res,405,{error:'Method not allowed'});
const b=await body(req);
const out=await handleUpload({body:b,request:req,
 onBeforeGenerateToken:async(pathname)=>{const s=session(req,'pa_uni');if(!s)throw new Error('Please enter your invitation code first.');
  if(!PATH_RE.test(pathname))throw new Error('Unsupported file name.');
  const q=await db();const u=await q(`SELECT id FROM universities WHERE id=$1 AND active`,[s.u]);if(!u.length)throw new Error('This code is no longer active.');
  if(await limited(q,ipKey(req,'upload'),12,60))throw new Error('Too many uploads. Please try again in an hour.');
  return {allowedContentTypes:Object.values(MIME),maximumSizeInBytes:MAX,addRandomSuffix:false,allowOverwrite:false};},
 onUploadCompleted:async()=>{}});
send(res,200,out);}catch(e){send(res,400,{error:e.message||'Upload failed'});}}
