import { el, link } from './ui.js';

// A user-controlled illustration, separate from all task and account state.
export function productDemo(initial='outreach', interactive=true) {
  const stage=el('div',{class:'demo-paper'});
  const tabs=el('div',{class:'demo-select',role:'group','aria-label':'Example workflow'});
  const caption=el('p',{class:'demo-caption','aria-live':'polite'});
  const guide=el('aside',{class:'demo-stage','aria-label':'Product example'},
    el('div',{class:'demo-frame'},el('strong',{class:'demo-label'},'Product tour · Example'),tabs,stage,caption));
  function show(mode){
    const apply=mode==='auto-apply';
    for(const btn of tabs.children)btn.setAttribute('aria-pressed',String(btn.dataset.mode===mode));
    const row=(label,value,i)=>el('div',{class:'demo-row',style:'--index:'+i},
      el('span',{},label),el('strong',{},value));
    stage.replaceChildren(
      el('div',{class:'demo-from'},el('orbit-native-orb',{size:24,'aria-hidden':'true'}),
        el('span',{},apply?'From your résumé':'Find alumni in clean energy')),
      el('div',{class:'demo-rows'},...(apply?[
        row('Name','Alex Morgan',0),row('School','New York University',1),row('Degree','B.S. in Economics',2)
      ]:[
        row('Match','Jordan Lee',0),row('Role','Energy analyst',1),row('Common ground','New York University',2)
      ])),
      el('div',{class:'demo-review'},el('small',{},apply?'Application review':'Email draft'),
        el('strong',{},apply?'Check your answers':'From one NYU alum to another'),
        el('p',{},apply?'Review the form on the employer’s site. You decide when to submit.':'Hi Jordan, I’m exploring clean energy research. How did you get started?')));
    if(interactive)caption.replaceChildren(link(apply?'Explore a sample application →':'Explore a sample search →',apply?'#preview/jobs':'#preview/goal'));
  }
  if(interactive){
    for(const [mode,label] of [['outreach','Outreach'],['auto-apply','Auto Apply']]){
      tabs.append(el('button',{type:'button','data-mode':mode,onclick:()=>show(mode)},label));
    }
  }else tabs.remove();
  show(initial);
  return guide;
}
