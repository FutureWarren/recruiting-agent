// The website's own prices, once the server uses them: one balance for
// Networking and Apply. Null while the earlier prices are in force.
export const creditPrices=ctx=>ctx?.auth?.creditSystem?.unified || null;
export const creditsLeft=ctx=>navigator.onLine && !ctx.balanceUnavailable?.() && Number.isFinite(ctx.account?.credits?.remaining)?ctx.account.credits.remaining:null;

// How an application in Orbit for Chrome stands, for its price: filled in as
// far as Orbit can (charged once), still going, or not filled in (free).
const WAITS=/^(This site asks you|This site needs an account|Your saved Workday login|Orbit filled this Workday site|Workday sent a verification)/;
const FAILS=/^(Update your profile:|Site access is missing|Your application profile changed|The tab left this posting|The employer page did not finish|The employer requires attention after|The employer stayed on the same step|This application exceeded|Could not verify the current step|Continue did not advance|The application needs an answer or a readable form|Orbit could not (read this page|find this page)|This application opened at Review with an existing draft|You submitted this application|You submit each application yourself|[A-Za-z]*Error\b|(No|Cannot|Could not|Failed to|The (tab|page|extension|message)) )/;
export function applicationOutcome({status,reason=''}){
  if(['queued','applying','advancing'].includes(status))return 'open';
  if(status==='attention' && WAITS.test(reason))return 'open';
  // A word like "scope_changed" is the extension's own note, not a question.
  if(status==='stopped' || !reason && status==='attention' || FAILS.test(reason) || /^[a-z]+(_[a-z]+)*$/.test(reason))return 'failed';
  return 'filled';
}
