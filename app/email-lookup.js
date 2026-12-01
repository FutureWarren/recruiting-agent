const manual='You can enter a known work email below.';
const providerNames=new Map([['apollo','Apollo'],['reoon','Reoon'],['waterfall','Email discovery']]);
const reasons=new Map([
  ['rate_limited','rate-limited the lookup'],['timeout','timed out'],['network','could not be reached'],
  ['server_error','was temporarily unavailable'],['auth','did not authorize the lookup'],
  ['credits','reported a provider credit limit'],['provider_not_configured','is unavailable in this workspace'],
  ['invalid_response','returned an incomplete response']
]);

export function lookupOutcome(result) {
  const {status,email,lookup,failure}=result??{};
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

export function lookupRequestMessage(error){
  if(error.status===402)return 'Orbit could not authorize credits for this lookup. '+manual;
  if(error.status===401 || error.status===403)return 'This account could not access email discovery. '+manual;
  if(error.status===429)return 'Email discovery reached a request limit. '+manual;
  if(error.status===409 && /pending confirmation|already in progress/i.test(error.message))return 'Orbit is waiting for confirmation of the earlier lookup. '+manual;
  if(error.status===409 || error.status===404)return 'Orbit could not confirm the lookup for this search result. '+manual;
  return 'Orbit could not confirm the email lookup result. '+manual;
}
