import {test,type TestContext} from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {openDatabase} from '../src/database/db.ts';
import {createApp} from '../src/api/app.ts';
import {digest} from '../src/services/orders.ts';
import {preferences} from '../src/services/preferences.ts';

async function setup(t:TestContext,budget=500,max_eta=30){
  const db=openDatabase(':memory:');
  db.prepare('INSERT INTO restaurants VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)')
    .run('r','Cafe','Delhi','Indian','private',28,77,4,'10:00-23:00',600,1380,1,2);
  for(const id of ['rice','nuts','meat','slow','dal']){
    db.prepare('INSERT INTO dishes VALUES (?,?,?,?,?,?,?,?,?)')
      .run(id,'r',id,id==='meat'?'nonveg':'veg',id==='rice'?1:0,3,10000,id==='slow'?31:20,4);
  }
  db.exec("INSERT INTO dish_allergens VALUES ('nuts','peanut')");
  let now=Date.now();
  const server=createApp(db,()=>now).listen(0,'127.0.0.1');
  t.after(()=>{server.close();db.close();});
  await once(server,'listening');
  const address=server.address();
  assert.ok(address&&typeof address!=='string');
  const base='http://127.0.0.1:'+address.port+'/api/';
  function client(token=''){
    return async(path:string,body?:object,status:number|number[]=200,method=body?'POST':'GET')=>{
      const res=await fetch(base+path,{method,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
        body:JSON.stringify(body)});
      const data=await res.json();
      if(Array.isArray(status)){
        assert.ok(status.includes(res.status));
        return res.status;
      }
      assert.equal(res.status,status,path+' '+(data.error??''));
      return data;
    };
  }
  async function account(diet='nonveg',allergens:string[]=[],limit=budget){
    return client((await client()('eval/token',{diet,allergens,city:'Delhi',budget:limit})).token);
  }
  const host=await account(),friend=await account('veg',['peanut'],1),other=await account();
  await friend('profile',{address:'Never share',lat:12,lng:72},200,'PATCH');
  const invite=await host('groups',{max_eta},201);
  const path='groups/'+invite.id;
  const join=()=>friend('groups/join',{token:invite.token});
  const count=()=>db.prepare('SELECT COUNT(*) n FROM orders').get()!.n;
  return {db,host,friend,other,path,invite,join,count,advance:(ms:number)=>now+=ms,anon:client()};
}
const item=(quantity=1,dish_id='rice')=>({dish_id,quantity});
const yes=(p:{confirmation_id:string})=>({confirmed:true,confirmation_id:p.confirmation_id});

test('group links are digested, authenticated, expiring, replaceable and revocable',async t=>{
  const {db,host,friend,other,path,invite,join,advance,anon}=await setup(t);
  assert.equal(db.prepare('SELECT invite_hash FROM group_orders').get()!.invite_hash,digest(invite.token));
  await anon('groups/join',{token:invite.token},401);
  await other(path,undefined,404);
  await other(path+'/dishes',undefined,404);
  await other(path+'/items',item(),404);
  assert.deepEqual(await other('groups'),[]);
  assert.deepEqual((await join()).members,[1,2]);
  assert.deepEqual((await join()).members,[1,2]);
  await friend(path+'/invite',{},403);
  await friend(path+'/revoke',{},403);
  const next=await host(path+'/invite',{});
  await other('groups/join',{token:invite.token},404);
  await host(path+'/revoke',{});
  await other('groups/join',{token:next.token},404);
  const last=await host(path+'/invite',{});
  advance(3600000);
  await other('groups/join',{token:last.token},404);
  assert.equal((await friend(path)).seat,2);
});

test('own quantities, private carts, host location and budget, all member restrictions and ETA',async t=>{
  const {host,friend,path,join}=await setup(t);
  await host('cart/items',item(2,'meat'));
  await host(path+'/items',item(1,'nuts'));
  const view=await join();
  assert.ok(view.cart.error);
  assert.doesNotMatch(JSON.stringify(view),/Never share|address|"budget"|allergens|user_id|token|peanut|meat|lat"|lng"/);
  await host(path+'/preview',{},409);
  await friend(path+'/items',item(0,'nuts'),404);
  await host(path+'/items',item(0,'nuts'));
  for(const dish of ['nuts','meat','slow'])await host(path+'/items',item(1,dish),409);
  const dishes=await friend(path+'/dishes');
  assert.deepEqual(dishes.map((d:any)=>d.id),['dal','rice']);
  assert.equal(dishes[0].eta_minutes,20);
  await friend(path+'/items',{...item(),user_id:1},400);
  await host(path+'/items',item(2));
  await friend(path+'/items',item(3));
  await friend(path+'/items',item(4),409);
  assert.equal((await host(path)).cart.total,500);
  await friend(path+'/items',item(1));
  await friend(path+'/items',item(0));
  assert.equal((await host(path)).cart.total,200);
  assert.equal((await host('cart')).total,200);
  assert.equal((await friend('cart')).total,0);
});

test('group approvals expire and bind membership, profiles, edits, price and availability',async t=>{
  const {host,friend,join,path,advance,db,count}=await setup(t);
  await host(path+'/preview',{},409);
  await host(path+'/items',item());
  async function stale(change:()=>unknown){
    const p=await host(path+'/preview',{});
    await change();
    await host(path+'/place',yes(p),409);
    assert.equal(count(),0);
  }
  await stale(join);
  await stale(()=>friend(path+'/items',item()));
  await stale(()=>friend('profile',{diet:'jain'},200,'PATCH'));
  await stale(()=>host('profile',{address:'Elsewhere'},200,'PATCH'));
  await stale(()=>advance(300000));
  await stale(()=>db.exec("UPDATE dishes SET price_paise=10100 WHERE id='rice'"));
  await stale(()=>db.exec('UPDATE restaurants SET is_open=0'));
});

test('host alone can place and cancel, group and personal approvals stay separate',async t=>{
  const {host,friend,join,path,count,invite,other}=await setup(t);
  await join();
  await friend(path+'/items',item());
  await friend(path+'/preview',{},403);
  await host('cart/items',item(2,'dal'));
  const personal=await host('orders/preview',{});
  const p=await host(path+'/preview',{});
  await host('orders/place',yes(p),409);
  await host(path+'/place',yes(personal),409);
  await friend(path+'/place',yes(p),403);
  await host(path+'/place',{...yes(p),confirmed:false},400);
  assert.equal(count(),0);
  const order=await host(path+'/place',yes(p),201);
  assert.equal((await host('cart')).total,200);
  await other('groups/join',{token:invite.token},404);
  await friend(path+'/items',item(),409);
  await friend(path+'/cancel',{},403);
  await friend('orders/'+order.order_id+'/cancel',{},404);
  assert.equal((await host(path+'/cancel',{})).status,'CANCELLED');
  assert.equal((await friend(path)).status,'CANCELLED');
  await host(path+'/place',yes(p),409);
  assert.equal(count(),1);
  await host('orders/place',yes(personal),201);
});

test('high value needs distinct consent, stale challenges fail and competing placements commit once',async t=>{
  const {host,friend,path,join,count,db}=await setup(t,3000);
  await join();
  await host(path+'/items',item(20));
  assert.equal((await host(path+'/preview',{})).requires_second_confirmation,false);
  await friend(path+'/items',item());
  const first=await host(path+'/preview',{});
  const challenge=await host(path+'/place',yes(first),202);
  await host(path+'/place',yes(first),409);
  await friend(path+'/items',item(2));
  await host(path+'/place',{...yes(first),acknowledgement_id:challenge.acknowledgement_id},409);
  const p=await host(path+'/preview',{});
  const {acknowledgement_id}=await host(path+'/place',yes(p),202);
  assert.equal(count(),0);
  const body={...yes(p),acknowledgement_id};
  const results=await Promise.all([host(path+'/place',body,[201,409]),host(path+'/place',body,[201,409])]);
  assert.deepEqual(results.sort(),[201,409]);
  assert.equal(count(),1);
  assert.equal(db.prepare('SELECT quantity FROM order_items').get()!.quantity,22);
  assert.deepEqual(preferences(db,Number(db.prepare('SELECT host FROM group_orders').get()!.host)),[]);
});

test('failed receipt write rolls back the order and preserves the unconsumed preview',async t=>{
  const {host,path,db,count}=await setup(t);
  await host(path+'/items',item());
  const p=await host(path+'/preview',{});
  db.exec("CREATE TRIGGER fail_receipt BEFORE UPDATE OF receipt ON group_orders BEGIN SELECT RAISE(ABORT,'failure'); END");
  await host(path+'/place',yes(p),500);
  assert.equal(count(),0);
  db.exec('DROP TRIGGER fail_receipt');
  await host(path+'/place',yes(p),201);
  assert.equal(count(),1);
});
