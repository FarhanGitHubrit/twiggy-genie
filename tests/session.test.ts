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
  function request(path:string,cookie='',body?:object,headers:Record<string,string>=trusted){
    return fetch(origin+path,{method:body?'POST':'GET',headers:{...headers,Cookie:cookie,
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
