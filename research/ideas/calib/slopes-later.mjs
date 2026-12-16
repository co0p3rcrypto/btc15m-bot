// POST-HOC diagnostic after scoring: calibration slopes in the later period (no trading decision).
import {readFileSync} from 'node:fs';
const rows=JSON.parse(readFileSync('research/data/calib/rows-later.json'));
const lg=p=>Math.log(p/(1-p));
function fit(set,s){const xs=[],ys=[];for(const r of set){const p=r.pts[s];if(p&&p.mid>=.05&&p.mid<=.95){xs.push(lg(p.mid));ys.push(+r.up);}}
  let a=0,b=1,det=0,h00=0;for(let it=0;it<50;it++){let g0=0,g1=0,h01=0,h11=0;h00=0;
    for(let i=0;i<xs.length;i++){const p=1/(1+Math.exp(-(a+b*xs[i]))),w=p*(1-p),e=ys[i]-p;g0+=e;g1+=e*xs[i];h00+=w;h01+=w*xs[i];h11+=w*xs[i]*xs[i];}
    det=h00*h11-h01*h01;a+=(h11*g0-h01*g1)/det;b+=(h00*g1-h01*g0)/det;}
  return `${b.toFixed(2)}±${Math.sqrt(h00/det).toFixed(2)}(${xs.length})`;}
const wk=r=>r.dow===0||r.dow===6,quiet=r=>wk(r)||(r.v30&&r.v1d&&r.v30/r.v1d<.656);
const S={WXBTC15M:[120,240,360,480],WXBTC5M:[60,120,180],WXBTC60M:[2760,2880,3000,3120],WXSOL60M:[2760,2880,3120],WXETH60M:[2760,2880,3120],WXXRP60M:[2760,2880,3120]};
for(const [sr,secs] of Object.entries(S))for(const [k,f] of [['all',()=>true],['weekend',wk],['wkend|r30low',quiet]]){
  const sub=rows.filter(r=>r.series===sr&&f(r));console.log(sr.padEnd(9),k.padEnd(13),secs.map(s=>`${s}:${fit(sub,s)}`).join('  '));}
