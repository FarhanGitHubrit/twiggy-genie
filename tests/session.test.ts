import assert from 'node:assert/strict';
import {test,type TestContext} from 'node:test';
import {randomUUID} from 'node:crypto';
import {once} from 'node:events';
import {openDatabase} from '../src/database/db.ts';
import {seed} from '../src/database/seed.ts';
import {createApp} from '../src/api/app.ts';

async function fixture(t:TestContext){
  const db=openDatabase(':memory:');
  seed(db);
  const server=createApp(db).listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>{server.close();db.close();});
  const address=server.address();
  assert.ok(address&&typeof address!=='string');
  const origin='http://127.0.0.1:'+address.port;
  const trusted={Origin:origin,'X-Twiggy-Client':'browser'};
  const profile={city:'Bengaluru',allergens:[],diet:'veg',budget:1500};
  function request(path:string,cookie='',body?:object,headers:Record<string,string>=trusted,method=body?'POST':'GET'){
    return fetch(origin+path,{method,headers:{...headers,Cookie:cookie,
      'Content-Type':'application/json'},body:JSON.stringify(body)});
  }
  async function signup(){
    const login={email:randomUUID()+'@example.org',password:randomUUID()};
    const res=await request('/api/session/signup','',{...login,...profile});
    assert.equal(res.status,201);
    assert.deepEqual(await res.json(),{ok:true});
    const header=res.headers.get('set-cookie')!;
    assert.match(header,/HttpOnly/);
    assert.match(header,/SameSite=Strict/);
    assert.match(header,/Path=\/api/);
    assert.doesNotMatch(header,/Secure|Max-Age/i);
    return {cookie:header.split(';')[0],login};
  }
  return {db,request,signup,profile,trusted};
}

test('settings are private, session-bound and reject stale restriction edits',async t=>{
  const {request,signup,trusted}=await fixture(t);
  const a=await signup(),b=await signup();
  const read=async(cookie:string)=>(await request('/api/profile/settings',cookie)).json();
  assert.equal((await request('/api/profile/settings')).status,401);
  const first=await read(a.cookie);
  assert.deepEqual(Object.keys(first).sort(),['email','profile','revision']);
  assert.equal(first.email,a.login.email);
  assert.equal((await read(b.cookie)).email,b.login.email);
  assert.deepEqual(first.profile,await (await request('/api/profile',a.cookie)).json());
  const update=(cookie:string,allergens:string[])=>request('/api/profile',cookie,{allergens},
    {...trusted,'If-Match':first.revision},'PATCH');
  assert.equal((await update(b.cookie,['egg'])).status,412);
  assert.equal((await update(a.cookie,['milk','nuts','soya'])).status,200);
  assert.equal((await update(a.cookie,[])).status,412);
  assert.deepEqual((await read(a.cookie)).profile.allergens,['dairy','peanut','soy','tree_nut']);
  assert.deepEqual((await read(b.cookie)).profile.allergens,[]);
});

test('settings round-trip catalog allergens, exact coordinates and explicit city-only fallback',async t=>{
  const {db,request,signup,trusted}=await fixture(t);
  const {cookie}=await signup();
  const canonical=db.prepare('SELECT DISTINCT allergen FROM dish_allergens ORDER BY allergen').all().map(r=>r.allergen);
  assert.deepEqual(canonical,['dairy','egg','gluten','peanut','shellfish','soy','tree_nut']);
  const patch=(data:object)=>request('/api/profile',cookie,data,trusted,'PATCH');
  const point=await (await patch({allergens:canonical,lat:12.98,lng:77.57,address:'Example'})).json();
  assert.equal(point.locationSource,'exact');
  for(const invalid of [{budget:0},{budget:5.001},{allergens:['egg','unknown']},{lat:null},{diet:'vegan'}])
    assert.equal((await patch(invalid)).status,400);
  for(const diet of ['jain','veg','eggetarian','nonveg']){
    const next=await (await patch({diet})).json();
    assert.deepEqual(next,{...point,diet});
  }
  const city=await (await patch({lat:null,lng:null})).json();
  assert.equal(city.locationSource,'city_centroid');
  assert.equal(city.address,'Example');
  assert.deepEqual(city.allergens,canonical);
});

test('settings save blocks an existing cart and invalidates active approval without placing',async t=>{
  const {db,request,signup,trusted}=await fixture(t);
  const {cookie}=await signup();
  const dish=(await (await request('/api/restaurants',cookie)).json()).restaurants[0].dishes[0];
  await request('/api/cart/items',cookie,{dish_id:dish.id,quantity:1});
  const {confirmation_id}=await (await request('/api/orders/preview',cookie,{})).json();
  const {revision}=await (await request('/api/profile/settings',cookie)).json();
  const result=await request('/api/profile',cookie,{budget:1},{...trusted,'If-Match':revision},'PATCH');
  assert.equal(result.status,200);
  const cart=await (await request('/api/cart',cookie)).json();
  assert.equal(cart.items.length,1);
  assert.deepEqual(cart.errors,['Budget exceeded']);
  assert.equal((await request('/api/orders/place',cookie,{confirmation_id,confirmed:true})).status,409);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM orders').get()!.n,0);
});

test('browser session survives fresh reads, cart reload and invite join across isolated cookie jars',async t=>{
  const {request,signup}=await fixture(t);
  const a=await signup(),b=await signup();
  assert.notEqual(a.cookie,b.cookie);
  const dish=(await (await request('/api/restaurants',a.cookie)).json()).restaurants[0].dishes[0];
  assert.equal((await request('/api/cart/items',a.cookie,{dish_id:dish.id,quantity:1})).status,200);
  for(const cookie of [a.cookie,b.cookie,a.cookie]){
    assert.equal((await (await request('/api/profile',cookie)).json()).city,'Bengaluru');
    const cart=await (await request('/api/cart',cookie)).json();
    assert.equal(cart.total,cookie===a.cookie?dish.price:0);
  }
  const invite=await (await request('/api/groups',a.cookie,{})).json();
  const joined=await request('/api/groups/join',b.cookie,{token:invite.token});
  assert.equal((await joined.json()).is_host,false);
  const chat=await request('/api/chat',a.cookie,{conversation_id:randomUUID(),message:'Review cart'});
  const rows=(await chat.text()).trim().split('\n').map(line=>JSON.parse(line));
  assert.ok(rows.some(e=>e.type==='confirmation'));
});

test('cross-origin and missing anti-CSRF headers cannot mutate browser sessions or carts',async t=>{
  const {request,signup,trusted}=await fixture(t);
  const {cookie,login}=await signup();
  const untrusted:Record<string,string>[]=[{},{Origin:trusted.Origin},{...trusted,Origin:'https://other.example'},{...trusted,Origin:'null'}];
  for(const headers of untrusted){
    for(const [path,data] of [['session/login',login],['session/logout',{}],['cart/items',{}],['groups',{}]] as const){
      const result=await request('/api/'+path,cookie,data,headers);
      assert.equal(result.status,403);
      assert.equal(result.headers.has('set-cookie'),false);
    }
  }
  assert.equal((await request('/api/profile',cookie)).status,200);
});

test('logout revokes replay, login rotates credentials, expired and deleted sessions clear cookies',async t=>{
  const {db,request,signup}=await fixture(t);
  const {cookie,login}=await signup();
  const logout=await request('/api/session/logout',cookie,{});
  assert.match(logout.headers.get('set-cookie')!,/Expires=Thu, 01 Jan 1970/);
  assert.equal(db.prepare('SELECT count(*) n FROM sessions').get()!.n,0);
  assert.equal((await request('/api/profile',cookie)).status,401);
  const signIn=async(previous='')=>{
    const res=await request('/api/session/login',previous,login);
    assert.deepEqual(await res.json(),{ok:true});
    return res.headers.get('set-cookie')!.split(';')[0];
  };
  const first=await signIn(),second=await signIn(first);
  assert.notEqual(first,second);
  assert.equal((await request('/api/profile',first)).status,401);
  assert.equal((await request('/api/profile',second)).status,200);
  db.exec('UPDATE sessions SET expires_at=0');
  const expired=await request('/api/profile',second);
  assert.equal(expired.status,401);
  assert.match(expired.headers.get('set-cookie')!,/Expires=Thu, 01 Jan 1970/);
  const last=await signIn();
  db.exec('DELETE FROM sessions');
  assert.equal((await request('/api/cart',last)).status,401);
});

test('external tokens retain precedence and MCP accepts bearer only',async t=>{
  const {request,signup,profile}=await fixture(t);
  const {cookie,login}=await signup();
  for(const [path,data] of [['auth/login',login],['eval/token',{...profile,city:'Delhi'}]] as const){
    const res=await request('/api/'+path,cookie,data,{});
    assert.equal(res.headers.has('set-cookie'),false);
    const result=await res.json();
    assert.deepEqual(Object.keys(result),['token']);
    const bearer={Authorization:'Bearer '+result.token};
    const actual=await (await request('/api/profile',cookie,undefined,bearer)).json();
    assert.equal(actual.city,path==='auth/login'?'Bengaluru':'Delhi');
    assert.equal((await request('/api/groups',cookie,{},bearer)).status,201);
  }
  assert.equal((await request('/api/profile',cookie,undefined,{Authorization:'Bearer invalid'})).status,401);
  assert.equal((await request('/mcp',cookie,{})).status,401);
});

test('configured HTTPS origin requires matching origin and sets Secure cookie',async t=>{
  const old=process.env.MCP_PUBLIC_ORIGIN;
  const Origin='https://twiggy.example';
  process.env.MCP_PUBLIC_ORIGIN=Origin;
  try{
    const {request,profile,trusted}=await fixture(t);
    const body={...profile,email:'web@example.org',password:randomUUID()};
    assert.equal((await request('/api/session/signup','',body)).status,403);
    const res=await request('/api/session/signup','',body,{...trusted,Origin});
    assert.match(res.headers.get('set-cookie')!,/; Secure/);
  }finally{
    if(old===undefined)delete process.env.MCP_PUBLIC_ORIGIN;
    else process.env.MCP_PUBLIC_ORIGIN=old;
  }
});

test('browser coordinates require the selected catalog city and both location changes retire previews',async t=>{
  const {request,signup,trusted}=await fixture(t);
  const {cookie}=await signup();
  const dish=(await (await request('/api/restaurants',cookie)).json()).restaurants[0].dishes[0];
  await request('/api/cart/items',cookie,{dish_id:dish.id,quantity:1});
  const patch=(data:object)=>request('/api/profile',cookie,data,trusted,'PATCH');
  const point={lat:12.98,lng:77.57};
  assert.equal((await patch({...point,city:'Pune'})).status,422);
  assert.equal((await (await request('/api/profile',cookie)).json()).city,'Bengaluru');
  for(const change of [point,{lat:null,lng:null}]){
    const {confirmation_id}=await (await request('/api/orders/preview',cookie,{})).json();
    assert.ok(confirmation_id);
    assert.equal((await patch(change)).status,200);
    assert.equal((await request('/api/orders/place',cookie,{confirmed:true,confirmation_id})).status,409);
  }
  const reset={conversation_id:randomUUID()};
  assert.equal((await request('/api/chat/reset',cookie,reset,{})).status,403);
  assert.equal((await request('/api/chat/reset',cookie,reset)).status,200);
});
