import assert from 'node:assert/strict';
import test from 'node:test';
import {syncContacts,profileProposal} from '../app/archive-activation.js';

const installId='8a286c12-71fa-4770-8660-50f544758eef';
const person={id:10,campaign_id:2,name:'A',company:'Co',status:'SENT',email:'a@example.test',created_at:'2026-11-01T10:00:00Z',email_subject:'Private',email_body:'Private body'};
const pages=[
  {section:'user_profile',records:[{name:'Old name',style_instructions:'Use my tone.'}]},
  {section:'campaigns',records:[{id:2,name:'Fall',created_at:person.created_at}]},
  {section:'prospects',records:[person,{...person,id:11,email:'exclude@example.test'},{...person,id:12,status:'SKIPPED'},{...person,id:13}]},
  {section:'outreach_suppressions',records:[{email:'EXCLUDE@example.test',source_prospect_id:13}]},
  {section:'saved_prompts',records:[{text:'Existing'},{text:'New goal'},{text:'New goal'}]}
];
const read=async index=>({...pages[index],pages:pages.length,installation:installId});

test('archive applies owner exclusions before contact writes and repeats the exact canonical identity',async()=>{
  const writes=[], reports=[];
  const call=async(path,options)=>{
    if(path==='/api/tracker/config')return {enabled:true,partialHistorySyncAvailable:true};
    assert.equal(path,'/api/tracker/sync/orbit');
    writes.push(options.body);
    return {synced:1,skipped:[],invalidRows:[]};
  };
  for(let i=0;i<2;i++)await syncContacts(read,call,()=>true,info=>reports.push(info));
  assert.deepEqual(writes[0],writes[1]);
  const body=writes[0];
  assert.equal(body.installId,installId);assert.equal(body.rows.length,1);
  assert.equal(body.rows[0].campaignId,2);assert.equal(body.rows[0].prospectId,10);assert.equal(body.rows[0].hasDraft,true);
  assert.ok(!JSON.stringify(body).includes('Private'));
  assert.equal(reports.at(-1).reasons.get('Excluded in Desktop'),2);
  assert.equal(reports.at(-1).reasons.get('Skipped in Desktop'),1);
});

test('archive reports conflicts and invalid rows and preserves disabled sync and account changes',async()=>{
  let outcome;
  async function run(response,active=()=>true){
    return syncContacts(read,async(path)=>path.endsWith('/config')?{enabled:true,partialHistorySyncAvailable:true}:response,active,info=>{outcome=info;});
  }
  await run({synced:0,skipped:[{reason:'identity_conflict'}],invalidRows:[]});assert.equal(outcome.reasons.get('Tracker identity conflict'),1);
  await run({synced:0,skipped:[],invalidRows:[{fields:['createdAt']}]});assert.equal(outcome.reasons.get('Invalid createdAt'),1);
  await assert.rejects(run({disabled:true,synced:0}),/disabled/);
  await assert.rejects(run({},()=>false),/workspace changed/);
});

test('profile proposals retain present values and deduplicate saved prompts before explicit confirmation',async()=>{
  const existing={name:'Current name',goal:'Existing goal',preferences:'',savedGoals:['Existing']};
  assert.deepEqual(await profileProposal(read,()=>true,existing),{fields:[{key:'preferences',label:'Writing preferences',value:'Use my tone.'}],additions:['New goal'],overflow:0});
  assert.equal(existing.preferences,'');
});
