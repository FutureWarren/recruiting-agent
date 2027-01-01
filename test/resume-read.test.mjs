import test from 'node:test';
import assert from 'node:assert/strict';
import { resumeEducationStart, resumeGpa } from '../app/resume-read.js';

const resume=education=>['Avery Moreau','Education',...education,'Experience','Acme  Jun 2024 - Aug 2024'].join('\n');

test('When college started is read from the dated school that ends latest',()=>{
  assert.equal(resumeEducationStart(resume(['New York University  Sept. 2023 – Expected May 2027','GPA: 3.72/4.0','Study abroad, London  Jan 2025 - May 2025','Stuyvesant High School  Sep 2019 - Jun 2023'])),'2023-09');
  assert.equal(resumeEducationStart(resume(['New York University','August 2023 to Present'])),'2023-08');
  assert.equal(resumeGpa(resume(['New York University','GPA: 3.72/4.0'])).gpa,'3.72');
});

test('Nothing is made up where the résumé does not say',()=>{
  assert.equal(resumeEducationStart(resume(['New York University  Expected May 2027'])),'');
  assert.equal(resumeEducationStart(resume(['School A  Sep 2023 - May 2027','School B  Jan 2024 - May 2027'])),'');
  assert.equal(resumeEducationStart('Experience\nAcme  Jun 2024 - Aug 2024'),'');
});

test('A GPA that the page wraps onto the next line is still read',()=>{
  assert.equal(resumeGpa('Finance, September 2023 – May 2027 (expected) · GPA\n3.72/4.00').gpa,'3.72');
});
