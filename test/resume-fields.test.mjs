import test from 'node:test';
import assert from 'node:assert/strict';
import { resumeFields } from '../app/resume-fields.js';

test('suggest only explicit header details and a single education record',()=>{
  const text=[
    'Alex Rivera','alex+qa@example.invalid | (212) 555-0100',
    'https://linkedin.com/in/qa-user | github.com/orbit-qa',
    'Education','Example University','Bachelor of Science in Economics',
    'Expected graduation May 2028','Work Experience','Other College',
    'Recruiter <other@example.invalid>','No sponsorship needed'
  ].join('\n');
  assert.deepEqual(resumeFields(text),{
    firstName:'Alex',lastName:'Rivera',email:'alex+qa@example.invalid',
    phone:'(212) 555-0100',linkedin:'https://linkedin.com/in/qa-user',
    github:'https://github.com/orbit-qa',school:'Example University',
    degree:'Bachelor of Science',major:'Economics',graduationYear:'2028'
  });
});

test('a degree on the same line as its school is read, a state abbreviation is not',()=>{
  assert.deepEqual(resumeFields('Education\nExample University, B.S. in Economics, GPA 3.7, Expected May 2028\nExperience'),
    {school:'Example University',degree:'B.S.',major:'Economics',graduationYear:'2028'});
  assert.deepEqual(resumeFields('Education\nExample College, Boston, MA, USA\nSkills'),{school:'Example College'});
});

test('do not choose between competing schools or infer graduation from employment',()=>{
  assert.deepEqual(resumeFields('Education\nOne College\nTwo University\nBS in Physics\nGraduation 2026'),{});
  assert.deepEqual(resumeFields('Education\nOne College\n2017 – 2021\nExperience\n2025'),{school:'One College'});
  assert.deepEqual(resumeFields('Experience\nCollege Lecturer\nalex@example.invalid'),{});
});

test('ambiguous identities and qualifications stay blank',()=>{
  assert.deepEqual(resumeFields('Alex Rivera\none@example.org | two@example.org\n212-555-0100 | 212-555-0101'),{});
  for(const label of ['Software Engineer','Curriculum Vitae','University Student','Alex Jane Rivera']){
    assert.deepEqual(resumeFields(label+'\ntest@example.org'),{email:'test@example.org'});
  }
  assert.deepEqual(resumeFields('US Citizen\nAuthorized to work\nDisability disclosure\nVeteran status'),{});
  assert.deepEqual(resumeFields(''),{});
});

test('do not truncate project and lookalike URLs into profiles',()=>{
  for(const url of ['github.com/account/project','example.org/github.com/name','not-linkedin.com/in/name','me@github.com/name','linkedin.com/in/name/posts','github.com/a.b']){
    const {linkedin,github}=resumeFields(url);
    assert.equal(linkedin,undefined,url);
    assert.equal(github,undefined,url);
  }
});

test('Word separators and degree labels are preserved, sensitive headings do not become names',()=>{
  const result=resumeFields('Full Name: Lee Park | lee@example.test\nEducation\nExample University\nB.S., Economics | Expected May 2028');
  assert.deepEqual(result,{firstName:'Lee',lastName:'Park',email:'lee@example.test',school:'Example University',degree:'B.S.',major:'Economics',graduationYear:'2028'});
  for(const title of ['US Citizen','Veteran Status','Personal Details','Work Authorization']){
    assert.deepEqual(resumeFields(title+'\na@example.test'),{email:'a@example.test'});
  }
});

test('a typical finance résumé header and school line still fill',()=>{
  const text=[
    'JORDAN K. EXAMPLE','New York, NY | (212) 555-0199 | jordan@example.test | linkedin.com/in/jordan-example',
    'EDUCATION','New York University, Leonard N. Stern School of Business | New York, NY',
    'Bachelor of Science in Finance, Minor in Data Science | Expected May 2027','EXPERIENCE','Analyst'
  ].join('\n');
  assert.deepEqual(resumeFields(text),{
    firstName:'Jordan',lastName:'Example',email:'jordan@example.test',phone:'(212) 555-0199',
    linkedin:'https://linkedin.com/in/jordan-example',school:'New York University',
    degree:'Bachelor of Science',major:'Finance',graduationYear:'2027'
  });
});
