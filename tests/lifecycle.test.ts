import assert from 'node:assert/strict';
import {test,type TestContext} from 'node:test';
import {randomUUID} from 'node:crypto';
import {once} from 'node:events';
import {DatabaseSync} from 'node:sqlite';
import {migrations} from '../src/database/migrations.ts';
import {migrate,openDatabase} from '../src/database/db.ts';
import {createApp} from '../src/api/app.ts';

async function fixture(t:TestContext){
  const db=openDatabase(':memory:');
  for(const city of ['Pune','Delhi']){
    db.prepare('INSERT INTO restaurants VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)')
      .run(city,city+' kitchen',city,'Indian','',1,1,4,'10:00-23:00',600,1380,1,2);
    db.prepare('INSERT INTO dishes VALUES (?,?,?,?,?,?,?,?,?)')
      .run(city,city,'Rice '+city,'veg',1,2,city==='Pune'?22000:219900,20,4);
  }
  const calls:string[]=[];
  const server=createApp(db,Date.now,async function*(contents){
    calls.push(JSON.stringify(contents));
    yield {text:'What would you prefer?'};
  }).listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>{server.close();db.close();});
  const address=server.address();
  assert.ok(address&&typeof address!=='string');
  const origin='http://127.0.0.1:'+address.port;
  const defaults={city:'Pune',diet:'veg',allergens:['peanut'],budget:300};
  function client(cookie='',bearer=''){
    const conversation_id=randomUUID();
    async function request(path:string,body?:object,status=200,method=body?'POST':'GET',version?:number){
      const response=await fetch(origin+'/api/'+path,{method,body:JSON.stringify(body),headers:{
        Origin:origin,'Content-Type':'application/json','X-Twiggy-Client':'browser',
        'X-Twiggy-Conversation':conversation_id,Cookie:cookie,
        ...(bearer?{Authorization:'Bearer '+bearer}:{}),
        ...(version===undefined?{}:{'If-Match':'"'+version+'"'})
      }});
      assert.equal(response.status,status,path);
      if(path==='session/signup'||path==='session/login'){
        cookie=response.headers.get('set-cookie')!.split(';')[0];
        return;
      }
      if(path==='chat')return (await response.text()).trim().split('\n').map(line=>JSON.parse(line));
      return response.json();
    }
    const cart=()=>request('cart');
    const edit=async(path:string,body:object,status=200,version?:number)=>
      request(path,body,status,'POST',version??(await cart()).version);
    const choose=(budget:number)=>edit('cart/budget',{budget});
    const add=(dish_id='Pune')=>edit('cart/items',{dish_id,quantity:1});
    const chat=(message:string,reply_to?:number)=>request('chat',{message,conversation_id,reply_to});
    const reset=()=>request('chat/reset',{conversation_id});
    return {request,cart,edit,choose,add,chat,reset};
  }
  async function sign(delhi=false){
    const user=client();
    const credentials={email:randomUUID()+'@example.org',password:randomUUID()};
    await user.request('session/signup',{...credentials,...(delhi?
      {city:'Delhi',diet:'jain',allergens:['egg'],budget:450}:defaults)},201);
    return {...user,credentials};
  }
  return {db,sign,client,calls,defaults};
}

test('concurrent cookie owners isolate history, saved carts, tracking and expensive consent',async t=>{
  const {sign,db}=await fixture(t);
  const [a,b]=await Promise.all([sign(),sign(true)]);
  await Promise.all([a.choose(600),b.choose(2500)]);
  await Promise.all([a.add(),b.add('Delhi')]);
  assert.equal((await a.cart()).total,220);
  assert.equal((await b.cart()).total,2199);
  await Promise.all([a,b].map(u=>u.edit('cart/save',{name:'Dinner'})));
  const [[one],[two]]=await Promise.all([a,b].map(u=>u.request('cart/saved')));
  assert.notEqual(one.id,two.id);
  assert.equal((await a.cart()).selected_budget,null);
  await a.request('cart/saved/'+two.id,undefined,404,'DELETE');
  await a.edit('cart/saved/'+two.id+'/restore',{replace:true},404);
  await Promise.all([a.choose(600),b.choose(2500)]);
  await Promise.all([a.edit('cart/saved/'+one.id+'/restore',{}),b.edit('cart/saved/'+two.id+'/restore',{})]);
  const [p,q]=await Promise.all([a,b].map(u=>u.request('orders/preview',{})));
  const consent={confirmation_id:p.confirmation_id,confirmed:true};
  await b.request('orders/place',consent,409);
  const high={...consent,confirmation_id:q.confirmation_id};
  const challenge=await b.request('orders/place',high,202);
  await b.request('orders/place',high,409);
  assert.equal((await b.request('orders')).length,0);
  const [first,second]=await Promise.all([a.request('orders/place',consent,201),
    b.request('orders/place',{...high,acknowledgement_id:challenge.acknowledgement_id},201)]);
  await a.request('orders/place',consent,409);
  await b.request('orders/'+first.order_id,undefined,404);
  await b.request('orders/'+first.order_id+'/cancel',{},404);
  await a.edit('orders/'+second.order_id+'/reorder',{},404);
  for(const [user,order] of [[a,first],[b,second]] as const){
    const history=await user.request('orders');
    assert.equal(history.length,1);
    assert.equal(history[0].order_id,order.order_id);
    assert.equal(history[0].status,'PLACED');
    assert.equal((await user.cart()).selected_budget,null);
    assert.deepEqual((await user.cart()).items,[]);
  }
  await a.choose(350);
  await a.edit('orders/'+first.order_id+'/reorder',{});
  assert.equal((await a.cart()).total,220);
  assert.equal(db.prepare('SELECT count(*) n FROM orders').get()!.n,2);
  await a.request('cart/saved/'+one.id,undefined,200,'DELETE');
  assert.deepEqual(await a.request('cart/saved'),[]);
});

test('browser limits survive chat, refresh and nonempty reset, then clear on empty reset',async t=>{
  const {sign,calls,client}=await fixture(t);
  const u=await sign();
  assert.equal((await u.cart()).selected_budget,null);
  assert.match(JSON.stringify(await u.chat('Suggest a meal for now')),/budget_required/);
  await u.chat('My budget is ₹800');
  await u.add();
  await u.chat('Make it two');
  assert.equal((await u.cart()).total,440);
  await u.chat('under ₹500');
  await u.chat('budget 900');
  await u.reset();
  await u.request('session/login',u.credentials);
  const cart=await u.cart();
  assert.equal(cart.selected_budget,800);
  assert.equal(cart.budget,499.99);
  assert.equal(cart.profile_budget,300);
  await u.edit('cart/items',{dish_id:'Pune',quantity:1},409);
  await u.edit('cart/budget',{budget:0},400);
  const api=client('',(await client().request('auth/login',u.credentials)).token);
  assert.equal((await api.cart()).budget,300);
  await u.choose(250);
  assert.equal((await api.cart()).budget,250);
  await u.choose(700);
  await u.edit('cart/clear',{},412,cart.version);
  await u.add();
  assert.equal((await u.cart()).total,660);
  await u.edit('cart/items',{dish_id:'Pune',quantity:0,mode:'set'});
  assert.equal((await u.cart()).selected_budget,700);
  await u.reset();
  assert.equal((await u.cart()).selected_budget,null);
  assert.equal(calls.length,0);
});

test('saved drafts reprice atomically and reject unavailable, restricted or excessive items',async t=>{
  const {sign,db}=await fixture(t);
  const u=await sign();
  await u.choose(600);
  await u.edit('cart/items',{dish_id:'Pune',quantity:2,constraints:{max_eta:30}});
  await u.edit('cart/save',{name:'Lunch'});
  const path='cart/saved/1/restore';
  await u.choose(500);
  await u.add();
  await u.edit(path,{},409);
  db.exec("UPDATE dishes SET price_paise=26000 WHERE id='Pune'");
  await u.edit(path,{replace:true},409);
  await u.choose(600);
  for(const [change,reason,undo] of [
    ['UPDATE dishes SET prep_minutes=40','ETA','UPDATE dishes SET prep_minutes=20'],
    ['UPDATE restaurants SET is_open=0','closed','UPDATE restaurants SET is_open=1'],
    ["UPDATE dishes SET veg_type='egg'",'Diet',"UPDATE dishes SET veg_type='veg'"],
    ["INSERT INTO dish_allergens VALUES ('Pune','peanut')",'Allergen','DELETE FROM dish_allergens'],
    ["UPDATE restaurants SET city='Delhi' WHERE id='Pune'",'city',"UPDATE restaurants SET city='Pune' WHERE id='Pune'"]
  ]){
    db.exec(change);
    if(reason==='city')db.exec("UPDATE restaurants SET city='Pune' WHERE id='Delhi'");
    const result=await u.edit(path,{replace:true},409);
    assert.match(result.error,new RegExp('Rice Pune.*'+reason));
    db.exec(undo);
    assert.equal((await u.cart()).items[0].quantity,1);
  }
  const restored=await u.edit(path,{replace:true});
  assert.deepEqual(restored.repriced,['Rice Pune']);
  assert.equal(restored.cart.total,520);
  assert.deepEqual(await u.request('orders'),[]);
});

test('address and budget edits invalidate consent and delivery details stay out of model context',async t=>{
  const {sign,calls}=await fixture(t);
  const u=await sign();
  await u.add();
  const preview=async()=>({confirmation_id:(await u.request('orders/preview',{})).confirmation_id,confirmed:true});
  await u.request('orders/place',await preview(),409);
  await u.choose(450);
  const before=await preview();
  await u.choose(400);
  await u.request('orders/place',before,409);
  const old=await preview();
  await u.request('profile',{address:'Sample Building',flat:'F-401',landmark:'Synthetic Tower'},200,'PATCH');
  await u.request('orders/place',old,409);
  await u.chat('Find me something');
  assert.equal(calls.length,1);
  assert.doesNotMatch(calls[0],/Sample Building|F-401|Synthetic Tower/);
  assert.deepEqual(await u.request('orders'),[]);
});

test('evaluator tokens cannot select a browser override or exceed the profile ceiling',async t=>{
  const {defaults,client}=await fixture(t);
  const {token}=await client().request('eval/token',defaults);
  const user=client('',token);
  await user.edit('cart/budget',{budget:1000},403);
  await client('twiggy_session='+token).request('cart/budget',{budget:1000},401);
  await user.edit('cart/items',{dish_id:'Pune',quantity:2,constraints:{max_total:1000}},409);
  assert.equal((await user.cart()).budget,300);
});


test('group host and member share only the group cart and use the host default',async t=>{
  const {sign,client,defaults}=await fixture(t);
  const [host,member]=await Promise.all([sign(),sign(true)]);
  await Promise.all([host.choose(1000),member.choose(2500)]);
  await member.add('Delhi');
  const {id,token}=await host.request('groups',{},201);
  const path='groups/'+id;
  await member.request(path,undefined,404);
  const joined=await member.request('groups/join',{token});
  assert.equal(joined.is_host,false);
  assert.equal(joined.order_id,undefined);
  const outsider=client('',(await client().request('eval/token',defaults)).token);
  await outsider.request(path+'/items',{dish_id:'Pune',quantity:1},404);
  await member.request(path+'/items',{dish_id:'Pune',quantity:1});
  await host.request(path+'/items',{dish_id:'Pune',quantity:1},409);
  await member.request(path+'/preview',{},403);
  const preview=await host.request(path+'/preview',{});
  assert.equal(preview.group.cart.total,220);
  assert.equal((await member.cart()).total,2199);
  assert.equal((await host.cart()).total,0);
  assert.equal((await host.cart()).selected_budget,1000);
});

test('browser suggestions draft only, reset invalidates consent and placement retires order limits',async t=>{
  const {sign,calls}=await fixture(t);
  const u=await sign();
  await u.chat('under ₹500');
  const suggestion=await u.chat('Suggest a meal for now');
  assert.match(JSON.stringify(suggestion),/suggestion/);
  const added=await u.chat('Yes');
  assert.doesNotMatch(JSON.stringify(added),/"type":"confirmation"/);
  assert.equal((await u.cart()).total,220);
  async function review(){
    const events=await u.chat('Review cart');
    const confirmation=events.find((event:{type:string})=>event.type==='confirmation');
    assert.equal(confirmation.stage,1);
    return confirmation.turn;
  }
  const turn=await review();
  await u.reset();
  await u.chat('Yes',turn);
  assert.deepEqual(await u.request('orders'),[]);
  assert.equal((await u.cart()).budget,499.99);
  const fresh=await review();
  await u.chat('Yes',fresh);
  await u.chat('Yes',fresh);
  assert.equal((await u.request('orders')).length,1);
  assert.equal((await u.cart()).selected_budget,null);
  assert.equal(calls.length,0);
});

test('v5 migration retains the previous profile, cart revision and strict limit without selecting a budget',t=>{
  const db=new DatabaseSync(':memory:');
  t.after(()=>db.close());
  for(const sql of migrations.slice(0,4))db.exec(sql);
  db.exec(`INSERT INTO users(id) VALUES (1);
    INSERT INTO profiles(user_id,address,city,diet,budget_paise) VALUES(1,'Old street','Pune','veg',60000);
    INSERT INTO carts(user_id,version,limits_json) VALUES(1,3,'{"max_total":499.99}')`);
  migrate(db);
  migrate(db);
  const profile=db.prepare('SELECT * FROM profiles').get()!;
  assert.equal(profile.address,'Old street');
  assert.equal(profile.flat,null);
  const cart=db.prepare('SELECT * FROM carts').get()!;
  assert.equal(cart.active_paise,null);
  assert.equal(cart.version,3);
  assert.equal(JSON.parse(String(cart.limits_json)).max_total,499.99);
  assert.deepEqual(db.prepare('SELECT * FROM saved_carts').all(),[]);
});

test('fresh draft budget replaces historical cap and failed increases leave the valid cart intact',async t=>{
  const {db,sign}=await fixture(t);
  db.exec("UPDATE dishes SET price_paise=9200 WHERE id='Pune'");
  const u=await sign();
  await u.chat('under ₹200');
  await u.edit('cart/items',{dish_id:'Pune',quantity:2});
  const before=await u.cart();
  const failure=await u.edit('cart/items',{dish_id:'Pune',quantity:1},409);
  assert.deepEqual(await u.cart(),before);
  const chat=await u.chat('Make it three');
  await u.edit('cart/save',{name:'Evening snacks'});
  const drafts=await u.request('cart/saved');
  const restore='cart/saved/'+drafts[0].id+'/restore';
  await u.choose(150);
  await u.add();
  const current=await u.cart();
  await u.edit(restore,{replace:true},409);
  assert.deepEqual(await u.cart(),current);
  await u.choose(250);
  const {cart}=await u.edit(restore,{replace:true});
  assert.deepEqual([cart.total,cart.budget,cart.budget-cart.total],[184,250,66]);
  assert.deepEqual(await u.request('cart/saved'),drafts);
  assert.deepEqual(await u.request('orders'),[]);
  for(const result of [failure,chat])assert.match(JSON.stringify(result),/276\.00.*184\.00.*15\.99/);
});

test('chat archive isolates owners, survives another login and contains only display text',async t=>{
  const {sign,client}=await fixture(t);
  const [a,b]=await Promise.all([sign(),sign()]);
  await Promise.all([a.chat('budget 500'),b.chat('budget 800')]);
  await a.add();
  await a.chat('Review cart');
  await a.reset();
  const fresh=client();
  await fresh.request('session/login',a.credentials);
  const [entry]=await fresh.request('chat/history');
  assert.equal(entry.title,'budget 500');
  const path='chat/history/'+entry.id;
  await b.request(path,undefined,404);
  await b.request(path,undefined,404,'DELETE');
  const cart=await fresh.cart();
  const messages=await fresh.request(path);
  assert.equal(messages.length,4);
  assert.deepEqual(Object.keys(messages[0]),['role','body']);
  assert.doesNotMatch(JSON.stringify(messages),/confirmation_id|reply_to|bearer|tool_result/i);
  assert.deepEqual(await fresh.cart(),cart);
  assert.deepEqual(await fresh.request('orders'),[]);
  await fresh.request(path,undefined,200,'DELETE');
  assert.deepEqual(await a.request('chat/history'),[]);
  assert.equal((await b.request('chat/history')).length,1);
});

test('browser search leaves populated cart alone and chat amounts require positive paise',async t=>{
  const {sign}=await fixture(t);
  const u=await sign();
  for(const bad of ['budget 0','₹-250','₹250.999']){
    await u.chat(bad);
    assert.equal((await u.cart()).selected_budget,null);
  }
  for(const amount of [250,1000,2000,5000,315.75]){
    await u.chat(String(amount));
    assert.equal((await u.cart()).budget,amount);
    await u.reset();
  }
  await u.choose(500);
  await u.add();
  const before=await u.cart();
  await u.chat('Find a vegetarian dessert under ₹100, no dairy');
  assert.deepEqual(await u.cart(),before);
  assert.deepEqual(await u.request('orders'),[]);
});

test('only final consent emits the placement event and tracking cannot replay it',async t=>{
  const {sign}=await fixture(t);
  const u=await sign(true);
  await u.choose(5000);
  await u.add('Delhi');
  const review=await u.chat('Review cart');
  const consent=(rows:{type:string,turn:number}[])=>rows.find(e=>e.type==='confirmation')!.turn;
  const first=await u.chat('Yes',consent(review));
  const second=await u.chat('Yes',consent(first));
  const again=await u.chat('Yes',consent(first));
  const tracked=await u.chat('Track order #1');
  const placed=(rows:{type:string}[])=>rows.filter(e=>e.type==='placed');
  assert.deepEqual(placed([...review,...first,...again,...tracked]),[]);
  assert.deepEqual(placed(second),[{type:'placed',order_id:1,total:2199,eta_minutes:20}]);
  assert.equal((await u.cart()).selected_budget,null);
  assert.equal((await u.cart()).items.length,0);
});

test('private prompts are excluded and recent conversations are bounded and inert',async t=>{
  const {sign,db}=await fixture(t);
  const u=await sign();
  await u.chat('My password is sample');
  await u.chat('Bearer '+randomUUID());
  assert.deepEqual(await u.request('chat/history'),[]);
  const id=Number(db.prepare('SELECT id FROM users').get()!.id);
  for(let i=0;i<33;i++)db.prepare('INSERT INTO conversations VALUES(?,?,?,?)').run(id,randomUUID(),'Previous '+i,i);
  const recent=await u.request('chat/history');
  assert.equal(recent.length,30);
  assert.equal((await u.request('chat/history?offset=30')).length,3);
  assert.equal(recent[0].title,'Previous 32');
  assert.deepEqual(await u.request('orders'),[]);
});

test('chat titles summarize the first prompt and old rows retain their text',async t=>{
  const {sign,db}=await fixture(t);
  const u=await sign();
  const message='Find me a vegetarian snack under ₹200, no peanuts';
  await u.chat(message);
  const [entry]=await u.request('chat/history');
  assert.equal(entry.title,'Vegetarian snacks under ₹200');
  db.prepare('UPDATE conversations SET title=?').run(message);
  await u.chat('budget 200');
  assert.equal((await u.request('chat/history'))[0].title,entry.title);
  assert.equal((await u.request('chat/history/'+entry.id))[0].body,message);
});

test('budget rejection is archived as the assistant outcome with cart unchanged',async t=>{
  const {sign}=await fixture(t);
  const u=await sign();
  await u.choose(300);
  await u.add();
  const before=await u.cart();
  await u.chat('Make it two');
  const [entry]=await u.request('chat/history');
  const rows=await u.request('chat/history/'+entry.id);
  assert.equal(rows[1].role,'assistant');
  assert.match(rows[1].body,/440.00.*220.00.*80.00/);
  assert.deepEqual(await u.cart(),before);
});
