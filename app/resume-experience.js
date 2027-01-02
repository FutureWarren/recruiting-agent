// One reader for the website and Orbit for Chrome. A second copy here fell
// behind once, and work history stayed empty in every form.
import { extractResumeExperience } from './panel/resume-experience.mjs';
export { extractResumeExperience };

const monthNames=['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'];
const graduation=/\b(?:expected graduation|graduation(?: date| year)?|anticipated graduation|expected)\s*:?\s*([A-Za-z]+)\.?\s+20\d{2}\b/i;
/** The month on an explicit graduation line, as '1' to '12', or ''. */
export function resumeGraduationMonth(text){
  const index=monthNames.indexOf(String(text || '').slice(0,200000).match(graduation)?.[1]?.slice(0,3).toLowerCase());
  return index<0?'':String(index+1);
}
