import {setTimeout as delay} from 'node:timers/promises';
import {generate,type Model,type Usage} from '../../src/agent/model.ts';
import {Rejected} from '../../src/agent/bridge.ts';

export type RequestRecord={start:number;input:number|null;output:number|null;thinking:number|null;total:number|null;status:number|null};
export function measure(row:RequestRecord,u:Usage) {
  row.input=u.promptTokenCount??null;
  row.output=u.candidatesTokenCount??null;
  row.total=u.totalTokenCount??null;
  // A zero residual proves no extra thinking tokens when the SDK omits a zero count.
  row.thinking=u.thoughtsTokenCount??(row.total!=null && row.input!=null && row.output!=null &&
    row.total===row.input+row.output ? 0 : null);
}
export function totals(rows:RequestRecord[]){
  const sum=(key:'input'|'output'|'thinking'|'total')=>rows.reduce((s,r)=>s+(r[key]??0),0);
  const priced=rows.filter(r=>r.input!=null&&r.output!=null&&r.thinking!=null);
  return {requests:rows.length,input:sum('input'),output:sum('output'),thinking:sum('thinking'),total:sum('total'),
    missing:rows.length-priced.length,paidUsd:priced.length||!rows.length?
      Number((priced.reduce((s,r)=>s+r.input!*0.3+(r.output!+r.thinking!)*2.5,0)/1e6).toFixed(8)):null};
}
export function meter(rpm:number,previous:RequestRecord[],save:()=>void){
  const requests=previous.slice();
  let waited=0;
  async function wait(ms:number,signal:AbortSignal){
    if(ms<=0)return;
    const start=performance.now();
    try{await delay(ms,undefined,{signal});}finally{waited+=performance.now()-start;}
  }
  const model:Model=async function*(contents,tools,signal){
    const reserve=Buffer.byteLength(JSON.stringify([contents,tools]))+6000;
    if(reserve>200000)throw new Rejected('TOKEN_LIMIT','Request too large.');
    for(let attempt=0;attempt<3;attempt++){
      if(requests.length>=300)throw new Rejected('CAP','Request cap reached.');
      await wait((requests.at(-1)?.start??0)+Math.ceil(60000/rpm)+100-Date.now(),signal);
      while(true){
        const recent=requests.filter(r=>Date.now()-r.start<60000);
        if(recent.reduce((s,r)=>s+(r.total??24000),reserve)<=210000)break;
        await wait(recent[0].start+60100-Date.now(),signal);
      }
      signal.throwIfAborted();
      const record:RequestRecord={start:Date.now(),input:null,output:null,thinking:null,total:null,status:null};
      requests.push(record);
      save();
      let emitted=false;
      try{
        for await(const part of generate(contents,tools,signal,u=>measure(record,u))){
          emitted=true;
          yield part;
        }
        record.status=200;
        return;
      }catch(error){
        record.status=error instanceof Error&&'status' in error?Number(error.status)||null:null;
        if(emitted||attempt===2||![429,503].includes(record.status??0)||signal.aborted)throw error;
        await wait(8000*2**attempt,signal);
      }finally{save();}
    }
  };
  return {model,requests,get waited(){return waited;}};
}
