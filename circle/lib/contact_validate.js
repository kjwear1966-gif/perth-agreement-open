/** Pure validation for contact POST bodies. No DB.

The visitor now chooses, on the form, whether the message stays private
or may be published after review. That choice is stored. Nothing here
publishes the message.

Legacy clients that send only consent === true (and no publish_choice)
are treated as private. A raw publication_permission flag on the body
is ignored unless publish_choice is the explicit value "review".
*/
const ACK_INTENTS = new Set(['held_until_permission', 'public_contribution']);
const PUBLISH_CHOICES = new Set(['private', 'review']);
export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Blank, missing, or whitespace-only means no reply address. Never invent one. */
export function normalizeReplyEmail(value){
  if(value==null) return null;
  const email=String(value).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g,'').trim().slice(0,160);
  if(!email) return null;
  if(!EMAIL_RE.test(email)) return {invalid:true};
  return email;
}

function hasName(value){
  if(value==null) return false;
  return String(value).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g,'').trim().length>0;
}

export function validateContactBody(b={}){
  if(b.website) return {ok:true, honeypot:true};
  const email=normalizeReplyEmail(b.email);
  const message=String(b.message||'').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g,'').trim().slice(0,5000);
  const rawChoice=String(b.publish_choice||'').trim();
  if(rawChoice && !PUBLISH_CHOICES.has(rawChoice)){
    return {ok:false, status:400, error:'Please choose whether your message stays private or may be published after review.', field:'publish_choice'};
  }
  // Legacy posts (no publish_choice) still need the old acknowledgement checkbox.
  if(!rawChoice && b.consent!==true){
    return {ok:false, status:400, error:'Please confirm you understand that your message will not be published automatically.', field:'consent'};
  }
  const rawIntent=String(b.intent||'').trim().slice(0,40);
  if(!rawChoice){
    const intent=rawIntent||'held_until_permission';
    if(!ACK_INTENTS.has(intent)) return {ok:false, status:400, error:'Invalid contact intent.', field:'intent'};
  }
  if(email && email.invalid) return {ok:false, status:400, error:'Please enter a valid email address so we can reply.', field:'email'};
  if(message.length<2) return {ok:false, status:400, error:'Please write a message.', field:'message'};
  const wantsPublish=rawChoice==='review';
  return {
    ok:true,
    email: email||null,
    message,
    intent: wantsPublish ? 'public_contribution' : 'held_until_permission',
    name:b.name,
    acknowledged:true,
    publish_choice: rawChoice||'private',
    publication_permission: wantsPublish,
    name_preference: wantsPublish ? (hasName(b.name) ? 'include_name' : 'anonymous') : null
  };
}
