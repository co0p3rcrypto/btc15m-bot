import test from 'node:test';
import assert from 'node:assert/strict';
import {callHistory} from './call-history.mjs';
import results from './world-legacy-results.json' with {type:'json'};
test('World regrades old calls without duplicating live windows or exposing journal data',()=>{
 const winId=+Object.keys(results)[0],armMs=winId*900000+600000;
 const r={winId,armMs,source:'bot',grade:'A',entryShareCents:70,predictedDir:results[winId]==='yes'?'LONG':'SHORT',win:false};
 const rows=[r,r,{...r,winId:1}];
 assert.equal(callHistory(rows,[]).recorded.length,1);
 assert.equal(callHistory(rows,[]).recorded[0][3],'Win');
 for(const change of [{armMs:armMs+1},{source:'browser'},{grade:'B'},{entryShareCents:71}])
  assert.equal(callHistory([{...r,...change}],[]).recorded.length,0);
 assert.deepEqual(callHistory(rows,[{t:winId*900,at:armMs,side:'yes',worst:.6,result:null}]).recorded,[[armMs/1000,'yes',60,'Pending','Scanner']]);
});
test('replay has separate standard and scalp observations within documented range',()=>{
 const {rows,start,end,recorded}=callHistory([],[]);
 assert.equal(recorded.length,0);
 const ids=new Set();
 for(const [at,side,c,result] of rows){
  assert(at>=start&&at<end&&at%900<=600&&['yes','no'].includes(side));
  const scalp=['Target hit','Miss'].includes(result);
  assert(c>0&&c<=(scalp?50:70));
  const id=Math.floor(at/900)+':'+scalp;
  assert(!ids.has(id));ids.add(id);
 }
});
test('Scalp stays pending until close and scores independently from direction',()=>{
 const row={entry:1000000,t:900,at:990000,side:'yes',result:'no',cost:.49,worst:.6};
 assert.equal(callHistory([],[row],1799999).scalpCalls[0][3],'Pending');
 assert.equal(callHistory([],[row],1800000).scalpCalls[0][3],'Miss');
 const h=callHistory([],[{...row,hit:1111000}]);
 assert.equal(h.scalpCalls[0][3],'Target hit');
 assert.equal(h.recorded[0][3],'Loss');
});
