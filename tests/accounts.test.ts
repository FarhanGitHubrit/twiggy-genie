import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomBytes, createHash } from 'node:crypto';
import { openDatabase } from '../src/database/db.ts';
import { seed } from '../src/database/seed.ts';
import { createApp } from '../src/api/app.ts';

const base = {city:'Pune', diet:'veg', allergens:['peanut'], budget:300.29};
const evalPath = '/api/eval/token';
const profile = '/api/profile';
const signup = '/api/auth/signup';
const login = '/api/auth/login';

async function fixture(t: TestContext) {
  const db = openDatabase(':memory:');
  seed(db);
  const server = createApp(db).listen(0,'127.0.0.1');
  t.after(() => {server.close(); db.close();});
  await once(server,'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const port = address.port;
  async function call(path:string,status:number,body?:unknown,token?:string) {
    const result = await fetch('http://127.0.0.1:'+port+path,{
      method:body===undefined?'GET':path===profile?'PATCH':'POST',
      headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},
      body:typeof body==='string'?body:JSON.stringify(body)
    });
    assert.equal(result.status,status,path);
    return await result.json();
  }
  return {db,call};
}

test('signup and login normalize emails, salt hashes and reject duplicates and wrong passwords', async t => {
  const {db,call} = await fixture(t);
  const password = randomBytes(20).toString('hex');
  const creds = {email:'test@example.org',password};
  const a = await call(signup,201,{...base,password,email:' Test@Example.ORG ',address:'Lane 1',lat:18,lng:73});
  assert.deepEqual(Object.keys(a),['token']);
  await call(signup,409,{...base,...creds});
  await call(login,401,{...creds,password:password+'x'});
  await call(login,401,{...creds,email:'unknown@example.org'});
  const b = await call(login,200,creds);
  assert.ok(a.token !== b.token);
  const result = await call(profile,200,undefined,b.token);
  assert.equal(result.locationSource,'exact');
  assert.equal(result.address,'Lane 1');
  assert.equal(result.budget,300.29);
  await call(signup,201,{...base,password,email:'other@example.org'});
  const rows = db.prepare('SELECT password_hash FROM users').all();
  assert.ok(rows.length===2 && rows[0].password_hash !== rows[1].password_hash);
  assert.ok(rows.every(r=>/^[a-f0-9]{32}:[a-f0-9]{128}$/.test(String(r.password_hash))));
  assert.ok(db.prepare('SELECT 1 FROM sessions WHERE token_hash=?').get(createHash('sha256').update(a.token).digest('hex')));
});

test('bearer validation rejects missing, invalid and expired sessions', async t => {
  const {db,call} = await fixture(t);
  await call(profile,401);
  await call(profile,401,undefined,'x'.repeat(43));
  await call(profile,401,{budget:1},'bad');
  const {token} = await call(evalPath,200,base);
  const hash = createHash('sha256').update(token).digest('hex');
  db.prepare('UPDATE sessions SET expires_at=? WHERE token_hash=?').run(Date.now()-1,hash);
  await call(profile,401,undefined,token);
});

test('fresh evaluator users, scoped updates, canonical allergies and centroid fallback', async t => {
  const {db,call} = await fixture(t);
  const a = await call(evalPath,200,base);
  const b = await call(evalPath,200,base);
  assert.deepEqual(Object.keys(a),['token']);
  assert.ok(a.token !== b.token);
  assert.equal(db.prepare('SELECT count(DISTINCT user_id) AS n FROM sessions').get()?.n,2);
  const first = await call(profile,200,undefined,a.token);
  assert.equal(first.locationSource,'city_centroid');
  const center = db.prepare('SELECT avg(lat) AS lat,avg(lng) AS lng FROM restaurants WHERE city=?').get('Pune')!;
  assert.ok(Math.abs(first.lat-Number(center.lat))<1e-9 && Math.abs(first.lng-Number(center.lng))<1e-9);
  const updated = await call(profile,200,{city:'  dELHi ',address:' Road ',lat:28,lng:77,
    diet:' Eggetarian ',allergens:[' milk ','Nuts','Tree nuts','SOYA','groundnut','EGGS'],budget:0.29},a.token);
  assert.deepEqual(updated,{city:'Delhi',address:'Road',lat:28,lng:77,locationSource:'exact',
    diet:'eggetarian',allergens:['dairy','egg','peanut','soy','tree_nut'],budget:0.29});
  await call(profile,400,{user_id:2,budget:1},a.token);
  assert.deepEqual(await call(profile,200,undefined,b.token),first);
  const moved = await call(profile,200,{city:'Chennai'},a.token);
  assert.equal(moved.locationSource,'city_centroid');
  assert.equal(moved.address,null);
  assert.deepEqual(moved.allergens,updated.allergens);
  assert.deepEqual(await call(profile,200,undefined,a.token),moved);
});

test('invalid inputs reject whole request without creating users or weakening restrictions',async t => {
  const {db,call} = await fixture(t);
  await call(signup,400,{...base,email:'bad',password:'short'});
  await call(login,400,{});
  await call(evalPath,400,'{');
  await call(evalPath,400,{...base,address:'extra'});
  await call(evalPath,400,{diet:'veg',allergens:[],city:'Pune'});
  const {token} = await call(evalPath,200,base);
  for (const invalid of [{diet:'vegan'},{budget:0},{budget:-1},{budget:3.123},{budget:'300'},
      {allergens:['milk','unknown']},{allergens:'egg'},{city:'London'}]) {
    await call(evalPath,400,{...base,...invalid});
    await call(profile,400,invalid,token);
  }
  for (const invalid of [{},{lat:1},{lat:null,lng:1},{lat:91,lng:0},{lat:1,lng:-181},{address:' '}]) {
    await call(profile,400,invalid,token);
  }
  assert.equal(db.prepare('SELECT count(*) AS n FROM users').get()?.n,1);
  assert.deepEqual((await call(profile,200,undefined,token)).allergens,['peanut']);
});

