import test from 'node:test';
import assert from 'node:assert/strict';
import {model,signals} from './run.mjs';
test('no future observations enter either residual',()=>{
 const btc=t=>100+Math.sin(t/60);
 const sol=t=>t<=175?100+Math.cos(t/60):NaN;
 const x=model(0,btc,sol)(180);
 assert.deepEqual(x,model(0,btc,t=>t<=175?sol(t):500)(180));
 assert.deepEqual(model(0,()=>1,sol)(180),[0,0]);
});
test('path requires complete observations and distinguishes opposing movement',()=>{
 const book=i=>({mid:i===180?.5:.55,spread:.03});
 assert.deepEqual(signals(book,180,[1,-1]),[1,1,-1,1]);
 assert.deepEqual(signals(i=>i===91?null:book(i),180,[1,-1]),[1,1,-1,0]);
 assert.deepEqual(signals(i=>i===120?null:book(i),180,[1,-1]),[1,0,-1,0]);
 assert.equal(signals(()=>undefined,180,[1,1]),undefined);
});
