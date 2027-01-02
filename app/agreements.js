import { extensionMessage } from './browser-connection.js';

// Terms, privacy notices and statements to an employer are the person's own to
// tick. Orbit for Chrome up to 0.11.20 ticked them by itself: this turns that off.
export async function leaveAgreements(ctx,status){
  const send=(type,extra={})=>extensionMessage(ctx.config.extensionId,type,{expectedAccountId:ctx.owner,...extra});
  if(!ctx.owner || !ctx.config.extensionId)return false;
  status??=await send('orbit-application-setup-status');
  // `off` is known to every version that has the switch.
  if(!Array.isArray(status?.off) || status.off.includes('agreeToTerms'))return false;
  await send('orbit-application-setup',{answers:{agreeToTerms:false}});
  return true;
}
