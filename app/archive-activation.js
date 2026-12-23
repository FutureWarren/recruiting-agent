// Translate immutable desktop archive records into the existing Tracker contract.
// Keep the installation, campaign and prospect identity used by Desktop sync.
const clean=(value,max)=>typeof value==='string' ? value.trim().slice(0,max) : '';
const time=value=>typeof value==='string' && Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : null;

export function trackerRecord(row,campaign) {
  const url=clean(row.linkedin_url,600);
  return {
    campaignId:row.campaign_id,prospectId:row.id,name:clean(row.name,160),company:clean(row.company,200),
    title:clean(row.title,200),group:'',email:clean(row.email,320),
    linkedinUrl:/^https:\/\/(?:[a-z]{2}\.|www\.)?linkedin\.com\/in\/[^/?#]+/i.test(url) ? url.split(/[?#]/)[0] : '',
    status:row.status,createdAt:time(row.created_at),sentAt:time(row.sent_at),replyKind:row.reply_kind || null,
    repliedAt:time(row.replied_at),replyCheckedAt:time(row.reply_checked_at),hasDraft:Boolean(row.email_subject && row.email_body),
    ...(campaign ? {campaignName:campaign.name,campaignCreatedAt:campaign.createdAt} : {})
  };
}

const add=(map,value)=>map.set(value,(map.get(value) || 0)+1);
const canceled=()=>Error('The workspace changed. Reopen Desktop data to continue.');

// Two passes keep complete suppression records available before the first write,
// including for exports whose exclusion records occur after the contact pages.
export async function syncContacts(readPage,api,active,progress) {
  const gates=await api('/api/tracker/config');
  if(!gates.enabled || !gates.partialHistorySyncAvailable)throw Error('My Network must support partial desktop history sync before adding contacts.');
  const emails=new Set(), suppressedIds=new Set(), campaigns=new Map(), prospectPages=[];
  const reasons=new Map();
  let pages=1, installId='', processed=0;
  for(let i=0;i<pages;i++){
    if(!active())throw canceled();
    const page=await readPage(i);
    if(i===0){pages=page.pages;installId=page.installation;}
    if(!installId || page.installation!==installId)throw Error('This archive has an inconsistent installation identity.');
    if(page.section==='outreach_suppressions')for(const row of page.records){
      if(row.email)emails.add(clean(row.email,320).toLowerCase());
      if(Number.isSafeInteger(row.source_prospect_id))suppressedIds.add(row.source_prospect_id);
    }
    if(page.section==='campaigns')for(const row of page.records)campaigns.set(row.id,{name:clean(row.name,160),createdAt:time(row.created_at)});
    if(page.section==='prospects')prospectPages.push(i);
  }
  const report=()=>progress({processed,reasons:new Map(reasons)});
  for(const index of prospectPages){
    if(!active())throw canceled();
    const page=await readPage(index);
    const rows=[];
    for(const prospect of page.records){
      if(suppressedIds.has(prospect.id) || emails.has(clean(prospect.email,320).toLowerCase())) {
        add(reasons,'Excluded in Desktop'); continue;
      }
      if(prospect.status==='SKIPPED'){add(reasons,'Skipped in Desktop');continue;}
      rows.push(trackerRecord(prospect,campaigns.get(prospect.campaign_id)));
    }
    if(rows.length){
      if(!active())throw canceled();
      const receipt=await api('/api/tracker/sync/orbit',{method:'POST',body:{installId,rows,allowPartialResults:true}});
      if(receipt.disabled){report();throw Error('Desktop sync is disabled for this account. Your archive remains available.');}
      processed+=receipt.synced;
      for(const invalid of receipt.invalidRows || [])add(reasons,'Invalid '+invalid.fields.join(', '));
      for(const conflict of receipt.skipped || [])add(reasons,'Tracker '+conflict.reason.replaceAll('_',' '));
      const preserved=rows.length-receipt.synced-(receipt.skipped?.length||0)-(receipt.invalidRows?.length||0);
      for(let i=0;i<preserved;i++)add(reasons,'Preserved Tracker exclusions');
    }
    report();
  }
  report();
}

export async function profileProposal(readPage,active,current) {
  let pages=1,desktop=null,overflow=0;
  const goals=new Set(current.savedGoals || []), additions=[];
  for(let i=0;i<pages;i++){
    if(!active())throw canceled();
    const page=await readPage(i);
    pages=page.pages;
    if(page.section==='user_profile' && page.records.length)desktop=page.records[0];
    if(page.section==='saved_prompts')for(const row of page.records){
      const value=typeof row.text==='string' ? row.text.trim() : '';
      if(!value || goals.has(value))continue;
      if(value.length>500 || goals.size>=30){overflow++;continue;}
      goals.add(value);additions.push(value);
    }
  }
  const fields=[];
  for(const [key,label,value] of [
    ['name','Your name',desktop?.name],['preferences','Writing preferences',desktop?.style_instructions]
  ])if(!current[key] && typeof value==='string' && value.trim() && value.trim().length<=(key==='name'?160:2000))
    fields.push({key,label,value:value.trim()});
  return {fields,additions,overflow};
}
