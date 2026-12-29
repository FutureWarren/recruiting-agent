import test from 'node:test';
import assert from 'node:assert/strict';
import { peopleIn } from '../app/goal-count.js';
for(const [goal,count] of [
  ['Reach out by email to one alum of NYU who works in Investment Banking.',1],['Find 12 NYU alumni in investment banking',12],['Email twenty-five people',null],['Find 3 associates at 2 banks in New York',3],
  ['Write to an analyst at Evercore',1],['Find someone at Goldman Sachs and draft an email',1],['Find NYU alumni in investment banking for coffee chats',null],['Find 2028 summer analysts at Evercore',null],
  ['Find analysts with 2 years of experience',null],['Find 10 alumni and write 10 emails',10],['Find 5 analysts and 3 associates',null],['Ask 4 alumni for a 15 minute call',4],['Email a short note to 20 bankers',20],
  ['找三位 NYU 校友',3],['帮我找10个在投行工作的校友',10],['找十二位分析师',12],['找纽约的投行校友',null],['',null]
])test('"'+goal+'" → '+count,()=>assert.equal(peopleIn(goal),count));
