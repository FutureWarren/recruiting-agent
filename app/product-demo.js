import { el, link } from './ui.js';

// Illustrations use fictional data. No network request, timer, or task state.
export function productDemo(initial='outreach',interactive=true) {
  const tabs=el('div',{class:'demo-select',role:'group','aria-label':'Example workflow'});
  const stage=el('div',{class:'demo-paper'});
  const caption=el('p',{class:'demo-caption'});
  const guide=el('aside',{class:'demo-stage','aria-label':'Product example'},
    el('div',{class:'demo-frame'},el('div',{class:'demo-top'},
      el('strong',{class:'demo-label'},'Product tour · Example'),interactive?tabs:null),stage,caption));
  const selector=el('div',{class:'demo-steps',role:'group','aria-label':'Tour steps'});
  const panel=el('div',{class:'demo-scene','aria-live':interactive?'polite':'off'});
  const author=el('div',{class:'demo-from'});
  stage.append(author,panel);
  if(interactive)stage.append(selector);
  const row=(label,value,i)=>el('div',{class:'demo-row',style:'--index:'+i},el('span',{},label),el('strong',{},value));
  const review=(title,subject,description)=>el('div',{class:'demo-review'},
    el('small',{},title),el('strong',{},subject),el('p',{},description));
  let apply=false;
  function scene(index){
    for(const [i,btn] of [...selector.children].entries())btn.setAttribute('aria-pressed',String(i===index));
    const person=el('div',{class:'demo-person'},el('span',{'aria-hidden':'true'},apply?'AM':'JL'),
      el('div',{},el('strong',{},apply?'Alex Morgan':'Jordan Lee'),el('small',{},apply?'Alex-Morgan.pdf':'Energy analyst · Northline Energy')));
    const evidence=el('div',{class:'demo-rows'},...(apply?
      [row('School','New York University',0),row('Degree','B.S. in Economics',1)]:
      [row('Common ground','New York University',0),row('Location','New York',1)]));
    const summary=apply?review('Application review','Check your answers','Review the form on the employer’s site. You decide when to submit.'):
      review('Email draft','From one NYU alum to another','Hi Jordan, I’m exploring clean energy research. How did you get started?');
    const prompt=el('div',{class:'demo-prompt'},
      el('orbit-native-orb',{size:76,state:'idle','aria-hidden':'true'}),
      el('strong',{},apply?'Prepare an application':'Describe your goal'),
      el('p',{},apply?'Use my résumé to fill in an equity research internship application.':'Find a New York University alum working in clean energy in New York.'));
    const content=index===0?[prompt]:index===1?[person,evidence,mutedSource()]:[person,...(interactive?[]:[evidence]),summary];
    function mutedSource(){return el('small',{class:'demo-source'},apply?'Suggested from résumé · Review before saving':'Education and location · LinkedIn profile');}
    panel.replaceChildren(el('div',{class:'demo-phase'},...content));
  }
  function show(mode){
    apply=mode==='auto-apply';
    for(const btn of tabs.children)btn.setAttribute('aria-pressed',String(btn.dataset.mode===mode));
    author.replaceChildren(el('orbit-native-orb',{size:27,'aria-hidden':'true'}),
      el('span',{},apply?'From your résumé':'Find alumni in clean energy'));
    if(interactive){
      selector.replaceChildren(...(apply?['Goal','Autofill','Review']:['Goal','Match','Draft']).map((label,i)=>
        el('button',{type:'button',onclick:()=>scene(i)},el('span',{'aria-hidden':'true'},String(i+1)),label)));
      caption.replaceChildren(link(apply?'Explore a sample application →':'Explore a sample search →',apply?'#preview/jobs':'#preview/goal'));
    }
    scene(2);
  }
  if(interactive)for(const [mode,label] of [['outreach','Outreach'],['auto-apply','Auto Apply']]){
    tabs.append(el('button',{type:'button','data-mode':mode,onclick:()=>show(mode)},label));
  }
  show(initial);
  return guide;
}
