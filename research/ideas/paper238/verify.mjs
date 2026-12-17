import {readData,priceSeries,outcomes,loadBook} from '../../books/archive.mjs';
import {START} from '../../books/ledger.mjs';
import {decide,account} from './rule.mjs';
import prior from '../renewal/pressure-multi.json' with {type:'json'};
import assert from 'node:assert/strict';
const px=priceSeries(),labels=outcomes(),paths=readData('renewal-mid.json'),e=readData('pressure-entry.json'),rows=[];
for(const [i,[t,,,b,a,f]] of readData('renewal-panel.json').entries()){
 const vote=e['1/-1/-1/-1'][t]??e['5/-1/-1/-1'][t];
 const r=decide(t,px,paths[i][1],b,a,f,vote===undefined?null:loadBook('WXBTC15M',t,310,1)[0],vote);
 if(r)rows.push({...r,...labels.get(t)});
}
const x=account(rows,START,26);
assert.deepEqual(x.weekly,prior.out['5/-1/-1/-1'].a.weekly);
assert.equal(x.log.length,106);
assert.equal(x.log.filter(v=>v.win).length,77);
console.log(x.net,x.cash,x.drawdown);
