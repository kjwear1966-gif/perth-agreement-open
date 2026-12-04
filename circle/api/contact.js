import {db,send,body,clean,ipKey,limited} from '../lib/core.js';
import {validateContactBody} from '../lib/contact_validate.js';
const OK=/^https:\/\/((www\.)?theperthagreement\.com|the-perth-agreement[a-z0-9-]*\.vercel\.app)$/;

export function logContactFailure(e){
  const msg=String(e&&e.message||'error').replace(/[^\s@]+@[^\s@]+\.[^\s@]+/g,'[email]');
  console.error('contact save failed', msg.slice(0,300));
}

export async function handleContact(req,res,deps){
  const o=req.headers.origin||'';
  if(OK.test(o)){res.setHeader('Access-Control-Allow-Origin',o);res.setHeader('Vary','Origin');res.setHeader('Access-Control-Allow-Methods','POST, OPTIONS');res.setHeader('Access-Control-Allow-Headers','Content-Type');}
  if(req.method==='OPTIONS'){res.statusCode=204;return res.end();}
  if(req.method!=='POST')return send(res,405,{error:'Method not allowed'});
  const q=deps&&deps.q?deps.q:await db();
  const limit=deps&&deps.limited?deps.limited:limited;
  try{
    const b=await body(req);
    const v=validateContactBody(b);
    // Hidden field: look like a stored receipt so a bot is not told it was rejected.
    // Nothing is written. A real message sets received only after the insert.
    if(v.honeypot)return send(res,200,{ok:true,received:true,reply_possible:false});
    if(!v.ok)return send(res,v.status,{error:v.error,field:v.field});
    if(await limit(q,ipKey(req,'contact'),5,60))return send(res,429,{error:'Thank you. Please try again in an hour.'});
    // Held for the organisers. Nothing here publishes the message.
    // publish_choice "review" stores publication_permission and a name preference
    // so an operator can later publish after review. "private" (the default)
    // stores permission false. email is null when the visitor left it blank.
    await q(`INSERT INTO contact_messages(name,email,message,origin,consent_public,intent,publication_permission,name_preference) VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,
      [clean(v.name,120)||null,v.email,v.message,o.slice(0,80)||null,false,v.intent,v.publication_permission===true,v.name_preference||null]);
    send(res,200,{ok:true,received:true,reply_possible:v.email!=null});
  }catch(e){
    logContactFailure(e);
    send(res,500,{error:'Server error'});
  }
}

export default function h(req,res){return handleContact(req,res);}
