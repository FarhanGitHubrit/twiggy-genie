import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { migrate, openDatabase, transaction } from '../src/database/db.ts';
import { migrations } from '../src/database/migrations.ts';
import { seed } from '../src/database/seed.ts';

test('v1 upgrade, repeat migration, foreign keys and rollback', t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec(migrations[0]);
  db.exec('INSERT INTO users DEFAULT VALUES');
  migrate(db);
  migrate(db);
  assert.equal(db.prepare('PRAGMA user_version').get()?.user_version,migrations.length);
  assert.equal(db.prepare('PRAGMA foreign_keys').get()?.foreign_keys,1);
  assert.equal(db.prepare('SELECT count(*) AS n FROM users').get()?.n,1);
  assert.throws(() => transaction(db, () => {
    db.prepare('INSERT INTO carts(user_id) VALUES (?)').run(1);
    db.prepare('INSERT INTO carts(user_id) VALUES (?)').run(999);
  }), /FOREIGN KEY/);
  assert.equal(db.prepare('SELECT count(*) AS n FROM carts').get()?.n,0);
});

test('official seed preserves IDs, exact prices, overnight hours, constraints and users', t => {
  const db = openDatabase(':memory:');
  t.after(() => db.close());
  const counts = seed(db);
  assert.deepEqual({...counts},{restaurants:120,cities:6,overnight:12,closed:9,dishes:3000,dish_allergens:3133});
  db.exec('INSERT INTO users DEFAULT VALUES');
  db.prepare('INSERT INTO profiles(user_id,city,diet,budget_paise) VALUES (?,?,?,?)').run(1,'Pune','jain',12345);
  assert.deepEqual(seed(db),counts);
  assert.equal(db.prepare('SELECT budget_paise FROM profiles WHERE user_id=?').get(1)?.budget_paise,12345);
  assert.equal(db.prepare('SELECT count(*) AS n FROM dishes WHERE spice_level=0').get()?.n,430);
  assert.equal(db.prepare('SELECT count(*) AS n FROM restaurants WHERE opens_minute=1080 AND closes_minute=1560').get()?.n,12);
  assert.equal(db.prepare('SELECT price_paise FROM dishes WHERE id=? AND restaurant_id=?').get('D0001','R001')?.price_paise,34300);
  assert.equal(db.prepare('SELECT count(*) AS n FROM (SELECT restaurant_id FROM dishes GROUP BY restaurant_id HAVING count(*)=25)').get()?.n,120);
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[]);
});

