const manual='You can enter a known work email below.';
export const withheldMessage='The email provider withheld this address because of a privacy request.';
const providerNames=new Map([['apollo','Apollo'],['reoon','Reoon'],['waterfall','Email discovery']]);
const reasons=new Map([
  ['rate_limited','rate-limited the lookup'],['timeout','timed out'],['network','could not be reached'],
  ['server_error','was temporarily unavailable'],['auth','did not authorize the lookup'],
  ['credits','reported a provider credit limit'],['provider_not_configured','is unavailable in this workspace'],
  ['invalid_response','returned an incomplete response']
]);

export function lookupOutcome(result) {
  const {status,email,lookup,failure}=result??{};
  if(failure?.kind==='claimed_email')return {withheld:true,message:withheldMessage};
  if(status==='lookup_error'){
    const provider=providerNames.get(failure?.provider)??'The email provider';
    const reason=reasons.get(failure?.kind)??'could not complete the lookup';
    return {message:`${provider} ${reason}. ${manual}`};
  }
  if(lookup?.affiliationMismatch)return {message:'The returned address could not be matched to the current employer. '+manual};
  if(status==='not_found' && !email)return {message:'The lookup found no matching work email. '+manual};
  // Only accepted mailbox results can populate a draft; keep an existing manual entry on every other outcome.
  if(['verified','guessed'].includes(status) && lookup?.accepted!==false && typeof email==='string' && email.length<=320 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)){
    return {email,message:status==='verified'?'Provider result · verified':'Provider result · guessed. Verify this address before approving outreach.'};
  }
  return {message:'Email discovery returned an inconclusive result. '+manual};
}

export function preparationEmailMessage(preparation) {
  if(!['failed','uncertain'].includes(preparation.status))return '';
  switch(preparation.emailOutcome) {
    case 'provider_opt_out': return withheldMessage;
    case 'employer_mismatch': return 'The returned address could not be matched to the current employer.';
    case 'not_found': return 'The lookup found no matching work email.';
    case 'provider_error': return 'The email provider '+(reasons.get(preparation.failureKind) || 'could not complete the lookup')+'.';
    case 'inconclusive': return 'Email discovery returned an inconclusive result.';
  }
  if(!/^((The )?email lookup|Email discovery)/i.test(preparation.reason||''))return '';
  return preparation.status==='uncertain'?'The email lookup is awaiting provider confirmation.':'The saved lookup did not confirm a usable work email.';
}

export function lookupRequestMessage(error){
  if(error.status===402)return 'You don’t have enough credits for this lookup. A found address uses 3 credits; a lookup that finds nothing is free. Add credits in Settings. '+manual;
  if(error.status===401 || error.status===403)return 'This account could not access email discovery. '+manual;
  if(error.status===429)return 'Email discovery reached a request limit. '+manual;
  if(error.status===409 && /pending confirmation|already in progress/i.test(error.message))return 'Orbit is waiting for confirmation of the earlier lookup. '+manual;
  if(error.status===409 || error.status===404)return 'Orbit could not confirm the lookup for this search result. '+manual;
  return 'Orbit could not confirm the email lookup result. '+manual;
}
