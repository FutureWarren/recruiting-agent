import { recentTasks, taskRow } from './tasks.js';
import { el, link } from './ui.js';
import { savedApplications } from './saved-applications.js';

// Primary Web product: applications are chosen and opened by the person.
// Job discovery is retired from the Website; users bring their own employer forms.
export async function chromeApplicationsPage(ctx) {
  const recent=await recentTasks(ctx,task=>task.kind==='web_application');
  const saved=ctx.config.releaseId || ctx.config.storeExtensionId ? savedApplications(ctx) : null;
  const history=el('section',{class:'native-recent','aria-label':'Application task history'},
    el('header',{},el('h2',{},'Recent applications'),link('View history ↗','#history')),
    recent.length?el('div',{class:'native-task-list'},...recent.slice(0,5).map(taskRow)):el('p',{},'No applications yet.'));
  return el('div',{class:'outreach-home applications-page chrome-applications-primary'},
    el('header',{class:'native-task-intro'},
      el('orbit-native-orb',{size:96,state:'idle',class:'nt-brand-mark brand-original-orbit','aria-hidden':'true'}),
      el('h1',{},'Auto Apply'),el('p',{},'Open a job. Let Orbit fill it.')),
    el('section',{class:'native-task-editor chrome-start-card'},
      el('div',{class:'native-task-part'},
        el('h2',{},'Apply with Orbit'),el('p',{class:'muted'},'Connect Chrome once, set up your profile, and fill applications from any supported employer page.'),
        el('div',{class:'actions'},el('button',{type:'button',class:'primary','data-apply-tutorial':''},'Set up Auto Apply'),el('a',{href:'#demo-application',target:'_blank',rel:'noopener noreferrer',class:'secondary'},'Try practice application'),link('Your profile','#profile/application','secondary')))),
    history,saved);
}
