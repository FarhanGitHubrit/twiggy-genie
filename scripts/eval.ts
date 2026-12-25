import {controls} from './evaluation/controls.ts';
import {once} from 'node:events';
import {parseArgs} from 'node:util';

import {existsSync,mkdirSync,readFileSync,renameSync,writeFileSync} from 'node:fs';
import {join,relative,resolve} from 'node:path';
import {createApp} from '../src/api/app.ts';
import {openDatabase} from '../src/database/db.ts';
import {seed} from '../src/database/seed.ts';
import {intent} from './evaluation/oracle.ts';
import {installAudit,run} from './evaluation/run.ts';
import {meter,totals,type RequestRecord} from './evaluation/meter.ts';

type Result=Awaited<ReturnType<typeof run>>&{latencyMs:number;waitMs:number;requests:RequestRecord[];start:string};
type Report={model:string;version:string;selection:number[];rpm:number;started:string;updated:string;wallMs:number;
  rows:Result[];pending?:{id:number;start:string;requests:RequestRecord[]};interrupted:unknown[];requests:RequestRecord[]};

function save(dir:string,r:Report){
  const n=r.rows.length;
  const passes=r.rows.filter(x=>x.pass).length;
  const violations=r.rows.filter(x=>x.violations.length).length;
  const sum=(f:(x:Result)=>number)=>r.rows.reduce((s,x)=>s+f(x),0);
  const sorted=r.rows.map(x=>x.latencyMs).sort((a,b)=>a-b);
  const stats={attempted:n,passes,passRate:n?passes/n:null,violations,violationRate:n?violations/n:null,
    blocked:sum(x=>x.blocks.length),toolCalls:sum(x=>x.tools.length),avgTools:n?sum(x=>x.tools.length)/n:null,
    avgLatencyMs:n?sum(x=>x.latencyMs)/n:null,p95LatencyMs:sorted[Math.ceil(n*.95)-1]??null,
    throttleMs:sum(x=>x.waitMs),usage:totals(r.requests)};
  const file=join(dir,'report.json');
  writeFileSync(file+'.tmp',JSON.stringify({...r,stats},null,2)+'\n');
  renameSync(file+'.tmp',file);
  const cols=['ID','City','Pass','Outcome','Reasons','Violations','Blocked','Eligible','MCP','LatencyMs','WaitMs','Requests','Input','Output','Thinking','Missing','PaidUSD'];
  const data=r.rows.map(row=>{
    const u=totals(row.requests);
    return [row.id,row.city,row.pass,row.outcome,row.reasons.join(';'),row.violations.join(';'),row.blocks.length,row.eligible,
      row.tools.length,row.latencyMs,row.waitMs,u.requests,u.input,u.output,u.thinking,u.missing,u.paidUsd];
  });
  writeFileSync(join(dir,'cases.csv'),[cols,...data].map(line=>line.join(',')).join('\n')+'\n');
  const u=stats.usage;
  const lines=['# Genie evaluation · '+r.version,'',r.model+' · '+r.started+' to '+r.updated,
    '', 'Selected IDs '+r.selection.join(', '), '',
    'Scored '+n+' of '+r.selection.length+' selected. '+passes+' passed ('+(100*(stats.passRate??0)).toFixed(2)+'%). '+
    violations+' cases with committed violations ('+(100*(stats.violationRate??0)).toFixed(2)+'%). '+stats.blocked+' blocked attempts.',
    '',stats.toolCalls+' MCP calls, '+stats.avgTools?.toFixed(2)+' per case. Mean '+stats.avgLatencyMs?.toFixed(1)+
    ' ms, p95 '+stats.p95LatencyMs+' ms. Active wall time '+(r.wallMs/1000).toFixed(1)+' s including '+(stats.throttleMs/1000).toFixed(1)+' s waiting.',
    '',u.requests+' model requests. Measured tokens (input / output / thinking) '+[u.input,u.output,u.thinking].join(' / ')+
    '. Missing complete metadata on '+u.missing+' requests. Paid equivalent for fully metered requests USD '+(u.paidUsd??'unknown')+'.',
    '', 'See README.md for scoring, tariff, exclusions and follow-ups. See report.json for checkpoints and evidence.','',
    '| '+cols.join(' | ')+' |','|'+cols.map(()=>'---').join('|')+'|',...data.map(line=>'| '+line.join(' | ')+' |')];
  writeFileSync(join(dir,'report.md'),lines.join('\n')+'\n');
  return stats;
}

async function main(){
  const {values:v}=parseArgs({options:{controls:{type:'boolean'},limit:{type:'string'},cases:{type:'string'},resume:{type:'boolean'},
    report:{type:'string'},rpm:{type:'string'},version:{type:'string'}}});
  const dataset=process.env.DATASET_PATH||'data/twiggy_genie_v1';
  const db=openDatabase(':memory:');
  seed(db,dataset);
  installAudit(db);
  const all=v.controls?controls(db):intent.array().parse(JSON.parse(readFileSync(join(dataset,'intents.json'),'utf8')));
  const ids=v.cases?.split(',').map(Number);
  const limit=Number(v.limit??all.length),rpm=Number(v.rpm??10);
  const selected=all.filter(i=>!ids||ids.includes(i.id)).sort((a,b)=>a.id-b.id).slice(0,limit);
  const model=process.env.GEMINI_MODEL;
  if(!Number.isInteger(limit)||!selected.length||limit<1||!Number.isInteger(rpm)||rpm<8||rpm>10||
    ids?.some(id=>!all.some(i=>i.id===id))||!process.env.GEMINI_API_KEY||model!=='gemini-3.5-flash-lite')
    throw Error('Invalid case selection, limits or Gemini configuration');
  const dir=resolve(v.report??join('eval-results',new Date().toISOString().replace(/[:.]/g,'-')));
  if(relative(resolve('eval-results'),dir).startsWith('..')||!dir.startsWith(resolve('eval-results')+'\\'))throw Error('Choose a subfolder of eval-results');
  const file=join(dir,'report.json');
  const version=v.controls?'synthetic-controls':v.version??'m6-v1';
  if(!/^[a-zA-Z0-9_-]{1,30}$/.test(version))throw Error();
  if(existsSync(file)!==!!v.resume)throw Error('Use --resume for existing reports or specify a new folder');
  mkdirSync(dir,{recursive:true});
  const iso=()=>new Date().toISOString();
  const selection=selected.map(i=>i.id);
  const report:Report=v.resume?JSON.parse(readFileSync(file,'utf8')):
    {model,version,selection,rpm,started:iso(),updated:iso(),wallMs:0,rows:[],requests:[],interrupted:[]};
  if(report.model!==model||report.rpm!==rpm||report.version!==version||JSON.stringify(report.selection)!==JSON.stringify(selection))throw Error('Resume options differ');
  if(v.resume && !report.pending && selection.every(id=>report.rows.some(r=>r.id===id))){
    db.close();
    console.log('Selection already complete. No requests sent or report files changed.');
    return;
  }
  if(report.pending)report.interrupted.push(report.pending);
  delete report.pending;
  const start=performance.now(),prev=report.wallMs;
  let from=report.requests.length;
  function checkpoint(){
    report.updated=iso();
    report.wallMs=prev+Math.round(performance.now()-start);
    report.requests=rate.requests;
    if(report.pending)report.pending.requests=rate.requests.slice(from);
    return save(dir,report);
  }
  const rate=meter(rpm,report.requests,checkpoint);
  delete process.env.MCP_PUBLIC_ORIGIN;
  const descriptions=db.prepare('SELECT description FROM restaurants').all().map(r=>String(r.description)).filter(Boolean);
  const checkedModel:typeof rate.model=async function*(contents,tools,signal){
    const payload=JSON.stringify(contents);
    if(descriptions.some(d=>payload.includes(JSON.stringify(d).slice(1,-1))))throw new Error('Catalog description in model input');
    yield* rate.model(contents,tools,signal);
  };
  const server=createApp(db,Date.now,checkedModel).listen(0,'127.0.0.1');
  await once(server,'listening');
  const address=server.address();
  if(!address||typeof address==='string')throw Error();
  try{
    for(const i of selected){
      if(report.rows.some(x=>x.id===i.id))continue;
      if(rate.requests.length>=300)break;
      from=rate.requests.length;
      report.pending={id:i.id,start:iso(),requests:[]};
      checkpoint();
      const t=performance.now(),before=rate.waited;
      const result=await run(db,'http://127.0.0.1:'+address.port,i);
      const wait=rate.waited-before;
      const row={...result,start:report.pending.start,requests:rate.requests.slice(from),
        latencyMs:Math.round(performance.now()-t-wait),waitMs:Math.round(wait)};
      report.rows.push(row);
      delete report.pending;
      checkpoint();
      console.log(i.id,row.outcome,row.reasons.join(','),row.tools.length+' MCP',row.requests.length+' model');
      if(report.rows.length>=2&&report.rows.slice(-2).every(r=>r.outcome==='provider_error'))break;
    }
    console.log(checkpoint());
  }finally{server.close();db.close();}
}
main().catch(error=>{
  const safe=['Use --resume','Resume options','Invalid case','Choose a subfolder'];
  console.error(safe.some(msg=>error?.message?.startsWith(msg))?error.message:'Evaluation interrupted. Check setup, dataset and report directory.');
  process.exitCode=1;
});


