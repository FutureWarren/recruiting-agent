import { applyTutorialModal } from './setup-modal.js';

/** Details are asked for when somebody starts, not before. Settles once the dialog is closed, finished or not. */
export function setUpApply(ctx,before=''){
  const modal=applyTutorialModal(ctx,{before});
  const closed=new Promise(done=>modal.dialog.addEventListener('close',()=>done(),{once:true}));
  document.querySelector('#content').append(modal.dialog);modal.show();
  return closed;
}
