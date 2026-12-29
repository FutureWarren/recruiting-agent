import { api } from './api.js';
import { el } from './ui.js';
import { fillable } from './auto-apply.js';
import { nextStep } from './home.js';
import { roleStarter } from './apply-role.js';

const NEXT='/api/workspace/next';

/** Where this person should apply now, already decided. Nobody has to read a calendar for it. */
export function applyPicks(ctx,queue,{changed=()=>{}}={}){
  const node=el('section',{class:'apply-picks','aria-label':'Where to apply now','aria-busy':'true'}),starter=roleStarter(ctx,queue);
  let state=null,view={},told='',busy=false,failed=false;
  const heading=text=>el('h2',{tabindex:'-1'},text),quiet=(label,name,run)=>el('button',{type:'button',class:'advisor-quiet','aria-label':label+': '+name,onclick:event=>void run(event.currentTarget)},label);
  const send=async(path,body)=>{const next=await api(NEXT+path,{method:'POST',body:{...body,view},signal:ctx.signal});if(!ctx.signal.aborted)state=next;};
  async function load(){
    try{
      ({next:state,view}=await nextStep(ctx));draw();
      if(!asksYear() && state.thinking)await judge();
    }catch{if(!ctx.signal.aborted && !state){node.hidden=true;}}
  }
  async function judge(){
    try{await send('/plan',{});}
    catch{if(ctx.signal.aborted)return;failed=true;}
    draw();
  }
  const asksYear=()=>state.ask?.id==='ask:year';
  async function work(button,run){
    if(busy)return;
    busy=true;button.setAttribute('aria-busy','true');for(const one of node.querySelectorAll('button'))one.disabled=true;
    let problem='';
    try{await run();}catch(error){problem=error.message;}
    busy=false;
    if(ctx.signal.aborted)return;
    draw(problem);node.querySelector('h2')?.focus({preventScroll:true});
  }
  function role(item,n){
    const {company,title,url}=item.action,name=title+' at '+company,[last]=item.why.slice(-1),reason=item.why.length>1?item.why[0].text:'';
    const price=fillable(url) && /\d+ credits/.exec(item.after || '')?.[0];
    const go=el('button',{type:'button',class:n?'secondary':'primary','aria-label':(fillable(url)?'Fill it in: ':'Open the form: ')+name},fillable(url)?'Fill it in':'Open the form');
    go.addEventListener('click',()=>{
      if(busy)return;
      const begun=starter.begin(item);
      void work(go,async()=>{
        const said=await starter.finish(item,begun);
        await send('/answer',{id:item.id,answer:'later'});told=said;changed();
      });
    });
    return el('li',{},el('div',{},el('h3',{},company),el('p',{class:'pick-role'},title),reason?el('p',{},reason):null,el('small',{},(last?.text.replace(company+', '+title+'. ','') || '')+(price?' '+price+' to fill it in.':''))),
      el('div',{class:'pick-acts'},go,quiet('Not for me',name,button=>work(button,async()=>{told='';await send('/answer',{id:item.id,answer:'no'});}))));
  }
  function soon(item){
    const names=[...new Set(item.action.roles.map(({company})=>company))];
    return el('div',{class:'pick-soon'},el('div',{},el('h3',{},'Not open yet: '+names.join(', ').replace(/, (?=[^,]*$)/,' and ')),el('p',{},'I look twice a day and tell you on Home when one opens.')),
      el('button',{type:'button',class:'secondary',onclick:event=>void work(event.currentTarget,async()=>{
        await starter.watch(item.action.roles);await send('/answer',{id:item.id,answer:'done'});told=(names.length===1?names[0]+' is':'They’re')+' on your list. You hear from me when '+(names.length===1?'it opens':'one opens')+'.';changed();
      })},'Tell me'));
  }
  function draw(problem=''){
    node.removeAttribute('aria-busy');
    const status=el('p',{class:'pick-told',role:'status'},problem || told);
    if(asksYear()){
      node.replaceChildren(heading('Which year are you in?'),el('p',{class:'pick-say'},'Where you should apply depends on it more than on anything else.'),
        el('div',{class:'year-options',role:'group','aria-label':'Your year'},...state.ask.options.map(({label,value})=>el('button',{type:'button',onclick:event=>void work(event.currentTarget,async()=>{await send('/know',{graduationYear:value});if(state.thinking)void judge();})},label))),status);
      return;
    }
    if(state.thinking && !failed){
      node.replaceChildren(heading('Working out where you should apply'),el('p',{class:'pick-say',role:'status'},'I’m going through what is open and what fits your year and your résumé.'),el('span',{class:'thinking-lines','aria-hidden':'true'},el('i',{}),el('i',{}),el('i',{})));
      return;
    }
    const {say='',picks=[],soon:next=null}=state.apply || {};
    // Nothing decided and nothing to say: the list below speaks for itself.
    node.hidden=!picks.length && !next && !say && !told && !problem;
    node.replaceChildren(...[heading(picks.length>1?'Apply to these first':picks.length?'Apply to this one first':'Nothing to apply to right now'),say?el('p',{class:'pick-say'},say):null,
      picks.length?el('ol',{role:'list'},...picks.map(role)):el('p',{class:'pick-say'},el('a',{href:'#home'},'See what I suggest instead')),next?soon(next):null,status].filter(Boolean));
  }
  node.append(heading('Where to apply now'));
  void load();
  return node;
}
