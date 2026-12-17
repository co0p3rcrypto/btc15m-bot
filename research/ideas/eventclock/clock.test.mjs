import {receivedBook,schedule} from './clock.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
const q={ts:180,slotId:1,bid:.41,ask:.43};
const row={received:181500,book:{yes:q,no:q}};
test('no early, late, mismatched or replacement quote',()=>{
 assert(!receivedBook([row],0,181499)(180));
 assert(!receivedBook([row],0,181500)(181));
 assert(!receivedBook([{...row,received:180900}],0,181500)(180));
 assert(!receivedBook([{...row,book:{yes:q,no:{...q,slotId:2}}}],0,181500)(180));
 assert.equal(receivedBook([{...row,received:182000},row],0,182000)(180).received,181500);
});
test('delayed receipt changes arrival only and expires after five seconds',()=>{
 const o={t:0,s:185,wait:5,q,limit:.43,trigger:{ts:185,ask:.43}};
 assert.equal(schedule(o,186001).wait,6);
 assert.equal(schedule(o,191000).wait,10);
 assert(!schedule(o,191001));assert(!schedule(o,185999));
 assert(!schedule({...o,trigger:{ts:185,ask:.43000001}},186001));
 assert(!schedule({...o,s:595,trigger:{ts:595,ask:.43}},596000));
});
