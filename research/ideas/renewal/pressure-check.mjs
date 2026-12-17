import {indexed,readData} from '../../books/archive.mjs';
import {quoteProblem,END,WEEK,replay,serialize} from '../../books/ledger.mjs';
import {request} from '../../books/fetch.mjs';
import {tickerAt} from '../../../world-quotes.mjs';
import {writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const rows=[];
for(const [key,up] of Object.entries(readData('pressure-check.json'))){
 const t=Number(key),r=readData('renewal-check/'+t+'.json'),side=up?'yes':'no';
 assert.equal(r.ticker,tickerAt('WXBTC15M',t*1000).ticker);
 const b=indexed(r.book,t,316),q=b[300]?.[side],five=b[305]?.[side];
 if(quoteProblem(q)||quoteProblem(five)||Math.abs(b[300].mid-.5)>.1||b[300].spread>.04||five.ask>q.ask+1e-12||five.ask-five.bid>q.ask-q.bid+1e-12)continue;
 const m=await request('https://markets-api-proxy.world-xyz.workers.dev/api/v1/market/'+r.ticker);
 assert(m.ticker===r.ticker&&m.openTime===t&&m.closeTime===t+900&&m.status==='finalized'&&['yes','no'].includes(m.result));
 rows.push({t,s:300,side,q,five,up:m.result==='yes',settled:Math.max(t+900,m.closedAt||0)+60});
}
const log=[],a=replay(rows,END,END+WEEK,{log});
console.log(a.net,log);
writeFileSync('research/ideas/renewal/pressure-check.json',serialize({windows:254,net:a.net,log}));
