import test from 'node:test';
import assert from 'node:assert/strict';
import { startDate } from '../app/start-date.js';

const today=new Date(2026,11,29,15),me={graduationYear:'2028',graduationMonth:'5'};
const day=(title,kind='',who=me,at=today)=>startDate({title,kind},who,at);
test('a summer internship starts before the summer, an off-cycle one right away',()=>{
  assert.equal(day('2028 Investment Banking Summer Analyst at Evercore'),'2028-05-15');
  assert.equal(day('Summer Analyst, Global Markets'),'2027-05-17'); // the 15th is a Saturday
  assert.equal(day('Investment Banking Analyst at Lazard','us-finance-2028/summer-internships'),'2028-05-15');
  assert.equal(day('Software Engineering Intern'),'2027-05-17');
  assert.equal(day('Off-cycle Internship, Private Equity'),'2026-12-29');
  assert.equal(day('Off Cycle Analyst (Immediate Start)'),'2026-12-29');
  assert.equal(day('Part-time Investment Intern'),'2026-12-29');
});
test('a month or season the employer names is the start',()=>{
  assert.equal(day('Off-cycle Internship, July 2027'),'2027-07-01');
  assert.equal(day('Spring 2027 Intern'),'2027-01-15');
  assert.equal(day('Fall 2027 Co-op'),'2027-09-01');
  // Already begun: nobody can start in the past.
  assert.equal(day('Off-cycle Internship, September 2026'),'2026-12-29');
});
test('a full-time role starts after graduation, and nothing is invented without one',()=>{
  assert.equal(day('Full-Time Analyst 2028'),'2028-07-03');
  assert.equal(day('Investment Analyst'),'2028-07-03');
  assert.equal(day('Graduate Programme','uk-finance/graduate-programmes'),'2028-07-03');
  assert.equal(day('Full-time Analyst','',{graduationYear:'2025'}),'2026-12-29');
  assert.equal(day('Full-time Analyst','',{}),'');
});
test('a day in the past or on a weekend is never given',()=>{
  assert.equal(day('2026 Summer Analyst'),'2026-12-29');
  assert.equal(day('Off-cycle Intern','',me,new Date(2027,0,2,9)),'2027-01-04');
});
