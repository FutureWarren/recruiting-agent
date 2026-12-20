import { api } from './api.js';
import { action, announce, el, field, input, muted } from './ui.js';

const types = {
  pdf: 'application/pdf', doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
};

export function resumeEditor(ctx, { application = false } = {}) {
  const state = muted('Reading your resume status…');
  state.setAttribute('role', 'status');
  const file = input('', { type: 'file', accept: '.pdf,.doc,.docx', 'aria-describedby': 'resume-writing-help' });
  const help = el('p', { id: 'resume-writing-help', class: 'muted' }, application
    ? 'Orbit can attach the resume on file to an employer form you authorize.'
    : ctx.config.desktopOutreachEnabled===true?'Review “Attach my current résumé” in email preferences before starting outreach.'
    : 'For personalized drafts, choose a PDF with selectable text or a DOCX with typed text. Orbit keeps image-only scans and older DOC files on file and writes from your profile. Orbit can attach it on an authorized employer form. Web outreach drafts use it for writing, with no email attachment.');
  async function load() {
    const { resume } = await api('/api/profile/resume', { signal: ctx.signal });
    if (ctx.signal.aborted) return;
    state.textContent = resume ? 'On file · ' + resume.filename : 'No resume on file.';
  }
  const loaded = load().catch(error => {
    if (!ctx.signal.aborted) state.textContent = error.message;
  });

  let uploading=false;
  async function uploadSelected() {
    if(uploading)return;
    uploading=true;file.disabled=true;
    try{return await upload();}
    finally{uploading=false;file.disabled=false;}
  }
  async function upload() {
    const selected = file.files[0];
    if (!selected || !selected.size || selected.size > 5 * 1024 * 1024) throw Error('Choose a PDF or Word document up to 5 MB.');
    const contentType = types[selected.name.split('.').pop().toLowerCase()];
    if (!contentType) throw Error('Choose a PDF or Word document.');
    const dataBase64 = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result.split(',')[1]);
      reader.onerror = () => reject(Error('The file could not be read.'));
      reader.readAsDataURL(selected);
    });
    await loaded;
    if (ctx.signal.aborted) return;
    const body = { filename: selected.name, contentType, dataBase64, attachToOutreach: 'preserve' };
    const { resume } = await api('/api/profile/resume', { method: 'PUT', body, signal: ctx.signal });
    if(!resume?.filename)throw Error('Upload not confirmed. Check your résumé before trying again.');
    if (ctx.signal.aborted) return;
    state.textContent = 'On file · ' + resume.filename;
    file.value = '';
    return resume;
  }

  const fields = [state, field('PDF or Word document · up to 5 MB', file), help];
  if (!application) fields.push(action('Upload resume', async () => {
    if (await uploadSelected()) announce('Resume uploaded.');
  }, true));
  return { fields, file, uploadSelected };
}
