import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createApp } from '../src/api/app.ts';
import { openDatabase } from '../src/database/db.ts';

test('health reflects SQLite availability', async (t) => {
  const db = openDatabase(':memory:');
  const server = createApp(db).listen(0, '127.0.0.1');
  t.after(() => {
    server.close();
    if (db.isOpen) db.close();
  });
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const url = 'http://127.0.0.1:' + address.port + '/api/health';
  const response = await fetch(url);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.status, 'ok');
  assert.match(body.sqlite, /^\d+\.\d+/);
  db.close();
  assert.equal((await fetch(url)).status, 503);
});
