// Direction-only futures observations. No outcomes or market labels are read.
import {readFileSync} from 'node:fs';
import {START, END, intent} from './ledger.mjs';

const groups=['oi-low','oi-high','positions','peers'];
export function positioningTape(){
  const bytes=readFileSync('research/data/um/positioning.i8');
  const tape=new Int8Array(bytes.buffer,bytes.byteOffset,bytes.length);
  if(tape.length!==(END-START)/900*16||tape.some(v=>v<-1||v>1))throw Error('Invalid signed positioning tape');
  return t=>{
    const index=(t-START)/900*16;
    if(t%900||t<START||t>=END)throw Error('Out of sample index');
    return tape.subarray(index,index+16);
  };
}

export function positioningSignals(book,tape,slower=false){
  if(tape.length!==16)throw Error('Incomplete positioning market');
  const entries={};
  for(const [k,s] of [60,360].entries()){
    const usable=book[s]?.spread<=.02+1e-12;
    for(const [j,name] of groups.entries()){
      const d=tape[k*8+(slower?4:0)+j];
      for(const sign of [1,-1]){
        const key=name+'-'+s+(sign>0?'-follow':'-fade');
        entries[key]=usable&&d?intent(book,s,d*sign>0?'yes':'no'):null;
      }
    }
  }
  return entries;
}
