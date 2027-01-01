import assert from 'node:assert/strict';
import test from 'node:test';
import { datedEntries, extractResumeExperience } from '../app/resume-experience.js';

// The layout that used to come out empty: employer and place on one line, title and dates on the next.
const resume=`Sam Example
EDUCATION
Example University, New York, NY
Bachelor of Science, Expected May 2028
EXPERIENCE
Example Partners, New York, NY
Private Equity Intern, June 2025 - August 2025
• Built a model for a software deal
Sample Ventures, New York, NY
Analyst, September 2024 - May 2025
• Researched forty companies
SKILLS
Excel`;
test('Employers, titles and dates are read from a résumé, and a dated entry too many is noticed',()=>{
  const jobs=extractResumeExperience(resume);
  assert.deepEqual(jobs.map(job=>[job.employer,job.title,job.startDate,job.endDate]),[['Example Partners','Private Equity Intern','2025-06','2025-08'],['Sample Ventures','Analyst','2024-09','2025-05']]);
  assert.equal(datedEntries(resume),2);
  assert.equal(datedEntries(resume.replace('SKILLS','Campus Library — Assistant   Sep 2023 – May 2024\nSKILLS')),3);
});
