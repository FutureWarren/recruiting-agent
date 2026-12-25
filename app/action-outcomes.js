// Desktop's Action mode: what it is called, what a goal permits there, and how
// its results count. Pure, so history rows and the open task agree.
export const isActionTask=task=>task?.kind==='web_goal' && !task.goalContract?.emailDelivery;

export const actionDescriptions={
  research_only:'Orbit will search, inspect and organize the information you requested. This goal does not authorize contacting anyone.',
  draft_only:'Orbit will research and prepare the material you requested. It will leave the final action for your review.',
  send_authorized:'Orbit will carry out the actions you requested, check the results and ask for help if it needs information or a new decision from you.'
};

const kinds={
  research:['person researched','people researched'],
  linkedin_message:['message sent','messages sent'],
  linkedin_comment:['comment posted','comments posted'],
  linkedin_invitation:['invitation sent','invitations sent'],
  linkedin_follow:['person followed','people followed'],
  linkedin_reaction:['reaction added','reactions added']
};
const capital=text=>text[0].toUpperCase()+text.slice(1);
export const outcomeLabel=kind=>Object.hasOwn(kinds,kind)?capital(kinds[kind][1]):'Result';

const profile=url=>/^https:\/\/(?:www\.)?linkedin\.com\/in\/([^/?#]+)/i.exec(url || '')?.[1]?.toLowerCase();
// Failed and unclear steps are no results. One person counts once per kind of
// contact, however often the agent wrote the same result down.
export function uniqueOutcomes(outcomes){
  const unique=new Map();
  for(const item of Array.isArray(outcomes)?outcomes:[]){
    if(!item || ['failed','unknown'].includes(item.result))continue;
    const person=['linkedin_invitation','linkedin_message'].includes(item.kind) && profile(item.targetUrl);
    const key=person?item.kind+'|'+person:item.id;
    if(!unique.has(key))unique.set(key,item);
  }
  return [...unique.values()];
}

// The open task carries its results. A history row carries only their numbers.
export function outcomeCounts(task){
  const {outcomes,outcomeCounts:saved}=task.agentState || {};
  const unique=uniqueOutcomes(outcomes);
  return Object.entries(kinds).map(([kind,[one,many]])=>{
    const rows=unique.filter(item=>item.kind===kind);
    const count=!Array.isArray(outcomes)?Number(saved?.[kind]) || 0:
      kind==='research'?new Set(rows.map(item=>item.targetUrl)).size:rows.length;
    return {kind,count,label:capital(many),text:count+' '+(count===1?one:many)};
  }).filter(item=>item.count>0);
}

// What the reader made of a goal belongs to exactly those words. Anything else,
// such as an older saved draft, has to be read again.
export function actionRoute(value,goal){
  return value?.mode==='action' && value.goal===goal && ['research','draft','send','other'].includes(value.deliverable) &&
    Object.hasOwn(actionDescriptions,value.permission)
    ?{goal,mode:'action',deliverable:value.deliverable,permission:value.permission}:null;
}
