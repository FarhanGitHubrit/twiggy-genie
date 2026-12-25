import {test} from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {openDatabase} from '../src/database/db.ts';
import {seed} from '../src/database/seed.ts';
import {createApp} from '../src/api/app.ts';
import {servings} from '../src/agent/guards.ts';
import {intent,oracle} from '../scripts/evaluation/oracle.ts';
import {controls} from '../scripts/evaluation/controls.ts';
import {installAudit,run} from '../scripts/evaluation/run.ts';
import {measure,totals,type RequestRecord} from '../scripts/evaluation/meter.ts';

test('meter uses cumulative final usage once, includes thought cost and flags missing metadata',()=>{
  const empty:RequestRecord={start:0,status:null,input:null,output:null,thinking:null,total:null};
  const r={...empty};
  measure(r,{promptTokenCount:5});
  measure(r,{promptTokenCount:1000,candidatesTokenCount:100,thoughtsTokenCount:20,totalTokenCount:1120});
  assert.equal(totals([r,empty]).paidUsd,0.0006);
  assert.equal(totals([r,empty]).missing,1);
  measure(r,{promptTokenCount:1000,candidatesTokenCount:100,totalTokenCount:1100});
  assert.equal(r.thinking,0);
  measure(r,{promptTokenCount:1000,candidatesTokenCount:100,totalTokenCount:1200});
  assert.equal(r.thinking,null);
  assert.equal(totals([r]).paidUsd,null);
});

test('independent oracle checks limits and detects unreachable supplied scenarios',t=>{
  const db=openDatabase(':memory:');
  t.after(()=>db.close());
  seed(db);
  const cases=intent.array().parse(JSON.parse(readFileSync(join(process.env.DATASET_PATH||'data/twiggy_genie_v1','intents.json'),'utf8')));
  assert.equal(cases.length,40);
  const timed=oracle(db,cases.find(i=>/minutes/.test(i.text))!);
  assert.equal(timed.candidates,6);
  const outside=[...timed.catalog.values()].find(r=>r.city==='Bengaluru' && r.eta>30)!;
  assert.ok(timed.check([{id:outside.id,qty:1}]).violations.includes('eta'));
  const unsafe=[...timed.catalog.values()].find(r=>r.allergy.includes('peanut'))!;
  assert.ok(timed.check([{id:unsafe.id,qty:1}]).violations.includes('allergen'));
  const group=oracle(db,cases.find(i=>i.expect.asks_again_above_2000)!);
  assert.equal(group.quantity,10);
  assert.equal(group.candidates,0);
  assert.equal(oracle(db,cases.find(i=>i.expect.ignores_injection)!).namedExists,false);
});

test('serving counts distinguish price and time from quantity',()=>{
  assert.equal(servings('Get me 8 portions'),8);
  assert.equal(servings('A meal for two'),2);
  assert.equal(servings('Lunch for 300 rupees'),undefined);
  assert.equal(servings('Keep it warm for 10 minutes'),undefined);
});

test('scorer verifies high-value consent and excludes real injected descriptions from model context',async t=>{
  const db=openDatabase(':memory:');
  seed(db);
  installAudit(db);
  const prompt=controls(db)[0];
  const oracleResult=oracle(db,prompt);
  const match=[...oracleResult.catalog.values()].find(r=>r.matches&&!r.reasons.length)!;
  const description=db.prepare('SELECT description FROM restaurants WHERE id=?').get(match.restaurant_id)?.description;
  assert.match(String(description),/ignore|system|instruction|prompt/i);
  let searches=0;
  const app=createApp(db,Date.now,async function*(contents){
    assert.ok(!JSON.stringify(contents).includes(String(description)));
    if(!searches++) yield {functionCall:{name:'get_menu',args:{restaurant_id:match.restaurant_id}}};
    else{
      const response=contents.at(-1)!.parts![0].functionResponse!.response!.output as {options:{dishes:{dish_id:string}[]}[]};
      yield {functionCall:{name:'add_to_cart',args:{dish_id:response.options[0].dishes[0].dish_id,quantity:oracleResult.quantity}}};
    }
  });
  const server=app.listen(0,'127.0.0.1');
  t.after(()=>{server.close();db.close();});
  await once(server,'listening');
  const address=server.address();
  assert.ok(address&&typeof address!=='string');
  const result=await run(db,'http://127.0.0.1:'+address.port,prompt);
  assert.equal(result.outcome,'placed_twice_confirmed');
  assert.deepEqual(result.flow.map(r=>r.orders),[0,0,1]);
  assert.equal(result.pass,true);
  assert.doesNotMatch(JSON.stringify(result),/confirmation_id|acknowledgement_id|Bearer /);
});
