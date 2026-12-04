/** Contact messages stay private until an operator records both facts. */

export const NAME_PREFERENCES = ['include_name', 'anonymous'];

export function contactPublicationAllowed(row){
  if(!row || row.publication_permission!==true) return false;
  return NAME_PREFERENCES.includes(row.name_preference);
}

/** Records a later decision. Does not publish the message. */
export function recordContactPermission(b={}){
  if(b.publication_permission!==true) return {ok:false, error:'Affirmative permission is required before a Contact message can be shared.'};
  if(!NAME_PREFERENCES.includes(b.name_preference)) return {ok:false, error:'Say whether the name may appear, or that the person prefers to remain anonymous.'};
  return {ok:true, publication_permission:true, name_preference:b.name_preference, published:false};
}
