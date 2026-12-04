import {validateContactBody} from '../lib/contact_validate.js';
import {contactPublicationAllowed, recordContactPermission} from '../lib/contact_publication.js';
import fs from 'node:fs';
let failed=0;
function check(name, cond){ if(!cond){ console.log('FAIL', name); failed++; } else console.log('PASS', name); }

check('rejects missing consent', validateContactBody({email:'a@b.co',message:'hi',intent:'held_until_permission'}).field==='consent');
check('rejects consent false', validateContactBody({email:'a@b.co',message:'hi',consent:false,intent:'held_until_permission'}).field==='consent');
check('rejects consent "yes" string', validateContactBody({email:'a@b.co',message:'hi',consent:'yes',intent:'held_until_permission'}).field==='consent');
check('rejects consent "true" string', validateContactBody({email:'a@b.co',message:'hi',consent:'true',intent:'held_until_permission'}).field==='consent');
check('rejects consent 1', validateContactBody({email:'a@b.co',message:'hi',consent:1,intent:'held_until_permission'}).field==='consent');
check('rejects bad intent', validateContactBody({email:'a@b.co',message:'hi',consent:true,intent:'private'}).field==='intent');
check('rejects bad email', validateContactBody({email:'x',message:'hi',consent:true,intent:'held_until_permission'}).field==='email');
check('blank email is null, not a stand-in', validateContactBody({message:'Hello',consent:true}).email===null);
check('whitespace email is null', validateContactBody({email:'  \n  ',message:'Hello',consent:true}).email===null);
check('raw publication_permission flag is ignored without publish_choice', validateContactBody({email:'a@b.co',message:'Hello',consent:true,publication_permission:true,consent_publish:true}).publication_permission===false);
const chosen=validateContactBody({email:'a@b.co',message:'Hello',name:'Ada',publish_choice:'review'});
check('publish_choice review stores permission and include_name', chosen.ok===true && chosen.publication_permission===true && chosen.name_preference==='include_name' && chosen.intent==='public_contribution');
const anon=validateContactBody({message:'Hello there',publish_choice:'review'});
check('publish_choice review with blank name is anonymous', anon.ok===true && anon.publication_permission===true && anon.name_preference==='anonymous');
const keep=validateContactBody({message:'Hello there',publish_choice:'private',publication_permission:true});
check('publish_choice private stays private', keep.ok===true && keep.publication_permission===false && keep.name_preference===null && keep.intent==='held_until_permission');
check('invalid publish_choice is rejected', validateContactBody({message:'Hello there',publish_choice:'yes'}).field==='publish_choice');
check('new form does not require the old checkbox', validateContactBody({message:'Hello there',publish_choice:'private'}).ok===true);
check('rejects short message', validateContactBody({email:'a@b.co',message:' ',consent:true,intent:'held_until_permission'}).field==='message');
const ok=validateContactBody({name:'Ada',email:'a@b.co',message:'Hello there',consent:true,intent:'held_until_permission'});
check('acknowledgement is not publication permission', ok.ok===true && ok.email==='a@b.co' && ok.intent==='held_until_permission' && ok.publication_permission===false && ok.name_preference===null);
const legacy=validateContactBody({name:'Ada',email:'a@b.co',message:'Hello there',consent:true,intent:'public_contribution'});
check('legacy public_contribution intent is still held', legacy.ok===true && legacy.intent==='held_until_permission' && legacy.publication_permission===false);
const hp=validateContactBody({website:'http://spam',consent:true,email:'a@b.co',message:'hi',intent:'held_until_permission'});
check('honeypot short-circuit', hp.ok===true && hp.honeypot===true);
const def=validateContactBody({email:'a@b.co',message:'Hello',consent:true});
check('default intent is held, not publication', def.ok && def.intent==='held_until_permission' && def.publication_permission===false);

check('publish blocked with no record', contactPublicationAllowed({publication_permission:false, name_preference:null})===false);
check('publish blocked with permission but no name choice', contactPublicationAllowed({publication_permission:true, name_preference:null})===false);
check('publish blocked with name choice but no permission', contactPublicationAllowed({publication_permission:false, name_preference:'anonymous'})===false);
check('publish allowed only with both', contactPublicationAllowed({publication_permission:true, name_preference:'include_name'})===true);
check('anonymous is a real name choice', contactPublicationAllowed({publication_permission:true, name_preference:'anonymous'})===true);
check('record rejects a missing name choice', recordContactPermission({publication_permission:true, name_preference:'later'}).ok===false);
const rec=recordContactPermission({publication_permission:true, name_preference:'anonymous'});
check('record does not publish', rec.ok===true && rec.published===false && rec.name_preference==='anonymous');

const api=fs.readFileSync(new URL('../api/contact.js', import.meta.url), 'utf8');
check('insert stores validated publication fields', api.includes('v.publication_permission===true,v.name_preference||null'));
const open=fs.readFileSync(new URL('../api/open.js', import.meta.url), 'utf8');
const comment=fs.readFileSync(new URL('../api/comment.js', import.meta.url), 'utf8');
check('circle open consent unchanged', open.includes('b.consent_publish!==true'));
check('circle code consent unchanged', comment.includes('b.consent_publish!==true'));
const home=fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
check('circle forms still ask at submission', (home.match(/name="consent_publish"/g)||[]).length===2);
check('circle form does not use the contact later-permission sentence', !home.includes('we’ll ask your permission first'));

process.exit(failed?1:0);
