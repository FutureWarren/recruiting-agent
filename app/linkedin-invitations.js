import {api} from './api.js';
import {readComposer,writeComposer} from './composer-draft.js';
import {action,area,el,field,input,muted,personLink} from './ui.js';
import {invitationControlState,invitationNoteRequired} from './task-action.js';

const canonical=raw=>personLink(raw).replace(/\/$/,'');
const terminal=new Set(['confirmed','already_pending','already_connected']);
const labels={ready:'Review this invitation',confirmed:'New invitation confirmed',already_pending:'Invitation was already pending',
  already_connected:'You are already connected',uncertain:'Invitation receipt is unconfirmed',blocked:'Invitation needs your attention',
  requested:'Preparing the invitation',queued_prepare:'Preparing the invitation',queued_send:'Invitation queued',queued_receipt:'Checking the invitation receipt',preparing:'Preparing the invitation',approved:'Invitation approved',sending:'Sending the invitation',
  attempted:'Checking the invitation receipt',receipt_requested:'Checking the invitation receipt',failed:'Invitation stopped'};

export function invitationReview(task,ctx,refresh) {
  const people=Array.isArray(task.people)?task.people:[], current=task.invitation;
  const outcomes=Array.isArray(task.invitationOutcomes)?task.invitationOutcomes:[];
  const records=Array.isArray(task.invitationRecords)?task.invitationRecords:outcomes;
  const noteRequired=invitationNoteRequired(task.goal);
  const section=el('section',{class:'native-people linkedin-invitations','aria-label':'LinkedIn invitations'},
    el('header',{class:'native-people-title'},el('h2',{},'LinkedIn invitations'),el('span',{},String(people.length))));
  const confirmed=outcomes.filter(item=>item.status==='confirmed').length;
  const complete=confirmed>=(task.targetCount || 1);
  if(ctx.config.linkedinInvitationsEnabled!==true)section.append(muted('LinkedIn invitation execution is unavailable in this workspace. Your goal and research are preserved.'));
  if(!people.length){section.append(muted(task.status==='running'?'Researching the requested people…':'No verified invitation recipients are available yet.'));return section;}
  for(const person of people){
    const profileUrl=canonical(person.profileUrl);
    if(!profileUrl)continue;
    const invitation=current && canonical(current.profileUrl)===profileUrl?current:records.find(item=>canonical(item.profileUrl)===profileUrl);
    const checks=person.qualification?.criteria || [],evidence=person.evidence || [];
    const matched=person.qualification?.status==='matched' && checks.length>0 && checks.every(check=>check.status==='met' &&
      evidence[check.evidenceIndex]?.field===check.field && canonical(evidence[check.evidenceIndex].sourceUrl)===profileUrl);
    const card=el('article',{class:'result-person invitation-person'},el('h3',{},person.name || 'LinkedIn profile'),
      muted([person.title,person.company].filter(Boolean).join(' · ')),
      el('a',{href:profileUrl,target:'_blank',rel:'noopener noreferrer'},'View LinkedIn profile'),
      el('h4',{},matched?'Matches the requested criteria':'Match is not verified'));
    for(const proof of evidence.filter(item=>item.quote && canonical(item.sourceUrl)===profileUrl))card.append(el('blockquote',{},proof.quote));
    if(invitation){
      card.append(el('p',{role:'status'},labels[invitation.status] || 'Checking invitation state'));
      if(invitation.sourceProfileUrl)card.append(el('p',{},'Sending account · ',
        el('a',{href:canonical(invitation.sourceProfileUrl),target:'_blank',rel:'noopener noreferrer'},invitation.sourceProfileUrl)));
      if(invitation.reason)card.append(muted(invitation.reason));
      if(invitation.evidence?.observedAt)card.append(muted('LinkedIn evidence observed · '+new Date(invitation.evidence.observedAt).toLocaleString()));
    }
    const state=invitationControlState(task,invitation);
    const receipt=label=>action(label,async()=>{
      await api('/api/workspace/tasks/'+task.id+'/invitation/receipt',{method:'POST',body:{actionId:invitation.actionId},signal:ctx.signal});
      await refresh();
    },true);
    if(terminal.has(invitation?.status)){
      if(invitation.note)card.append(el('blockquote',{},invitation.note));
      else card.append(muted('Connection invitation without a note.'));
      if(invitation.status!=='confirmed')card.append(muted('This existing relationship does not count as a new invitation sent by this task.'));
      else if(!outcomes.some(item=>item.actionId===invitation.actionId) && !['queued','running'].includes(task.status))
        card.append(receipt('Refresh confirmed invitation result'));
      section.append(card);continue;
    }
    if(state==='receipt'){
      card.append(muted('Orbit will not send this invitation again while its outcome is uncertain.'),
        receipt('Check LinkedIn invitation receipt'));
      section.append(card);continue;
    }
    if(state==='busy'){card.append(muted('Wait for the current operation or check its invitation receipt before starting another.'));section.append(card);continue;}
    if(!matched || complete || ctx.config.linkedinInvitationsEnabled!==true || state==='stopped'){
      if(!matched)card.append(muted('Orbit needs evidence for every requested recipient condition before preparing an invitation.'));
      if(state==='stopped')card.append(muted('This task is stopped. An existing invitation receipt can still be checked, but no new invitation can be prepared or sent.'));
      section.append(card);continue;
    }
    const key='orbit.web.invitation-note.'+ctx.owner+'.'+task.id+'.'+profileUrl;
    const saved=readComposer(key);
    const note=area(invitation?.note ?? saved?.note ?? '',{rows:5,maxlength:300,required:noteRequired,'aria-label':'Invitation note for '+person.name});
    const status=el('p',{role:'status',class:'muted'});
    let reviewed=state==='review' && (!noteRequired || Boolean(note.value.trim())),dispatched=false;
    const recover=invitation && ['requested','queued_prepare','preparing','queued_send','approved','ready','blocked','failed'].includes(invitation.status) && !reviewed;
    if(recover)status.textContent='The last preparation is inactive. Prepare it again to review the current sender, recipient and exact note.';
    note.readOnly=reviewed;
    note.addEventListener('input',()=>writeComposer(key,{note:note.value}));
    const prepare=action(recover?'Re-prepare this LinkedIn invitation':'Prepare this LinkedIn invitation',async()=>{
      if(!note.reportValidity())return;
      if(noteRequired && !note.value.trim())throw Error('This goal requests an invitation note. Write or suggest a note before preparing it.');
      if(note.value!==note.value.trim())throw Error('Remove leading or trailing whitespace, or leave the note completely empty.');
      writeComposer(key,{note:note.value});
      await api('/api/workspace/tasks/'+task.id+'/invitation/prepare',{method:'POST',body:{profileUrl,note:note.value,
        expectedRevision:Number.isSafeInteger(invitation?.revision)?invitation.revision:0},signal:ctx.signal});
      await refresh();
    });
    prepare.hidden=reviewed;
    const suggest=action('Suggest personalized note',async()=>{
      const result=await api('/api/workspace/tasks/'+task.id+'/invitation/suggest-note',{method:'POST',body:{profileUrl},signal:ctx.signal});
      if(typeof result.note!=='string' || !result.note.trim() || result.note.length>300)throw Error('A note could not be prepared. You can write your own.');
      if(ctx.signal.aborted)return;
      note.value=result.note;writeComposer(key,{note:note.value});
      status.textContent='Review this suggested note, then prepare it on LinkedIn.';
    },true);
    suggest.hidden=reviewed;
    card.append(field(noteRequired?'Connection note (required for this goal)':'Connection note (optional)',note),
      muted(noteRequired?'This goal requests a note. Orbit keeps your exact text and stops if LinkedIn cannot accept it.':
        'Leave this empty to review a connection without a note. If you enter a note, Orbit keeps your exact text and stops if LinkedIn cannot accept it.'),status,
      el('div',{class:'actions'},suggest,prepare));
    if(reviewed){
      const consent=input('',{type:'checkbox'});
      const approval=el('section',{class:'invitation-approval'},el('h4',{},'Approve this exact LinkedIn invitation'),
        muted('Sender · '+invitation.sourceProfileUrl),muted('Recipient · '+person.name+' · '+profileUrl),
        invitation.note===''?el('p',{},'No note will be included.'):null,
        el('label',{class:'check'},consent,invitation.note===''?
          'Connect without a note from this sending account to this LinkedIn profile.':
          'Send this exact invitation note from this sending account to this LinkedIn profile.'));
      const send=action('Send this LinkedIn invitation',async()=>{
        if(!consent.checked || dispatched || !reviewed)return;
        dispatched=true;send.disabled=true;consent.disabled=true;
        status.textContent='Sending approval to Orbit. The exact sender, recipient and note are locked.';
        try{
          await api('/api/workspace/tasks/'+task.id+'/invitation/send',{method:'POST',body:{actionId:invitation.actionId,
            revision:invitation.revision,profileUrl,sourceProfileUrl:invitation.sourceProfileUrl,note:invitation.note,consent:true,requestId:crypto.randomUUID()},signal:ctx.signal});
          await refresh();
        }catch(error){
          status.textContent='The approval response was interrupted. Refresh the task to check its receipt; no automatic repeat was requested.';
          await refresh().catch(()=>{});
          throw error;
        }
      });
      send.disabled=true;
      consent.addEventListener('change',()=>{send.disabled=!consent.checked || dispatched || !reviewed;});
      const edit=action('Edit invitation note',()=>{
        reviewed=false;approval.hidden=true;note.readOnly=false;prepare.hidden=suggest.hidden=false;note.focus();
        status.textContent='Prepare the edited note again before approving Send.';
      },true);
      approval.append(el('div',{class:'actions'},send,edit));card.append(approval);
    }
    section.append(card);
  }
  return section;
}
