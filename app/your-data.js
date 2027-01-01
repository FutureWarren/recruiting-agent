import { settingsPage } from './profile-pages.js';
import { el, link } from './ui.js';

const PARTS=[
  ['Saved to your Orbit account','Your name, contact details, education, goals, résumé, and the people, drafts and applications Orbit works on for you.',['Edit your details','#profile']],
  ['Kept only in Chrome','Work permission, age, the voluntary questions and the other answers under Auto Apply. Orbit for Chrome fills them in on this computer.',['See these answers','#settings/apply']],
  ['LinkedIn and Gmail','You sign in on their own pages. Orbit never gets your password. It works in its own Chrome window on tasks you start, and you can stop it at any time.',['Connected services','#settings/connections']],
  ['What AI reads','To write for you, Orbit sends the parts it needs, such as your résumé text and the job description, to its AI providers. Orbit doesn’t train its own models on them. Work permission and voluntary answers are never sent.',null]];
/** Settings › Your data, in plain words. The full policy stays one click away. */
export const yourDataPage=(ctx,back)=>settingsPage('Your data','What Orbit keeps, and where.',back,
  ...PARTS.filter(([, ,go])=>ctx.config.extensionId || go?.[1]!=='#settings/apply').map(([title,text,go])=>el('section',{class:'card settings-card your-data'},el('h2',{},title),el('p',{},text),go?link(...go):null)),
  el('p',{class:'muted'},'To delete your account data, write to ',el('a',{href:'mailto:future@orbit-reaches.com'},'support'),'. ',
    el('a',{href:'/privacy/#connected-workspace',target:'_blank',rel:'noopener'},'Read the full privacy policy')));
