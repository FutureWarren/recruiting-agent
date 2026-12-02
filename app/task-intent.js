import { postingIntent } from './jobs.js';

// A posting can give a cold email context without authorizing an application.
export function taskIntent(value) {
  const text=value.trim().replace(/^(?:please\s+)?(?:(?:can|could) you\s+)?(?:help me\s+)?/i,'').replace(/^(?:请帮我|帮我|请)/,'');
  const first=text.split(/\s+(?:and then|then|and)\s+(?=find|apply|draft|write|email|contact|reach out)|[，；;]|然后|再帮我/i,1)[0];
  const emailVerb=/^(?:cold[ -]?email|email|contact|reach out to|write to)\b|^(?:联系|联络)/i;
  const draftVerb=/^(?:(?:draft|write|compose|prepare)\b.{0,45}\b(?:email|outreach|message)\b|(?:给|向|写|起草|准备).{0,75}(?:邮件|开发信))/i;
  const people=first.search(/\b(?:alumni|alums?|people|employees?|bankers?|investors?|recruiters?|founders?|partners?|analysts?|associates?)\b|校友|投资人|同事|联系人|招聘经理/i);
  const jobs=first.search(/\b(?:jobs?|positions?|roles?|internships?|postings?|openings?)\b|岗位|职位|实习/i);
  const aboutJobs=jobs>people && /\b(at|about|who|working|to|for|with)\b|关于|了解|咨询|聊|问/.test(first.slice(people,jobs).toLowerCase());
  const searchPeople=/^(?:find|show|search|look for|research|找|寻找|搜)/i.test(text) && people>=0 && (jobs<0 || aboutJobs);
  const prepare=emailVerb.test(first) || draftVerb.test(first) ||
    (searchPeople && /\b(?:cold[ -]?email|reach out|contact them|email them|(?:draft|write|compose|prepare)\b.{0,35}\b(?:email|outreach|message)s?\b)|联系他们|写.{0,6}邮件|起草.{0,6}邮件/i.test(text));
  if(prepare || searchPeople){
    const decline=/\b(?:do not|don't|don’t|no|without)\s+(?:(?:write|draft|prepare|send|sending|drafting)\s+)?(?:an?\s+|any\s+)?(?:cold\s+)?(?:e?mails?|outreach|contact)|(?:不要|不用|别|无需).{0,10}(?:邮件|联系)/i.test(text);
    return {kind:prepare && !decline?'outreach':'people'};
  }
  const posting=postingIntent(value);
  return posting?{kind:'jobs',posting}:{kind:'people'};
}
