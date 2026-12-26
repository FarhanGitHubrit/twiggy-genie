// Append only. Each migration advances user_version in the same transaction.
export const migrations = [`
CREATE TABLE users (
 id INTEGER PRIMARY KEY,
 email TEXT UNIQUE COLLATE NOCASE,
 password_hash TEXT,
 CHECK ((email IS NULL) = (password_hash IS NULL)),
 CHECK (email IS NULL OR (length(email)>0 AND email=trim(email)))
) STRICT;
CREATE TABLE profiles (
 user_id INTEGER PRIMARY KEY REFERENCES users ON DELETE CASCADE,
 address TEXT,
 city TEXT NOT NULL CHECK(city IN ('Bengaluru','Delhi','Mumbai','Hyderabad','Chennai','Pune')),
 lat REAL CHECK(lat BETWEEN -90 AND 90),
 lng REAL CHECK(lng BETWEEN -180 AND 180),
 diet TEXT NOT NULL CHECK(diet IN ('veg','jain','eggetarian','nonveg')),
 budget_paise INTEGER NOT NULL CHECK(budget_paise>0),
 CHECK ((lat IS NULL) = (lng IS NULL))
) STRICT;
CREATE TABLE sessions (
 token_hash TEXT PRIMARY KEY CHECK(length(token_hash)=64),
 user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE,
 expires_at INTEGER NOT NULL
) STRICT;
CREATE INDEX sessions_user ON sessions(user_id);
CREATE INDEX sessions_expiry ON sessions(expires_at);
CREATE TABLE allergens (
 name TEXT PRIMARY KEY
) STRICT;
INSERT INTO allergens VALUES ('peanut'),('tree_nut'),('dairy'),('soy'),('gluten'),('egg'),('shellfish');
CREATE TABLE profile_allergens (
 user_id INTEGER REFERENCES profiles ON DELETE CASCADE,
 allergen TEXT REFERENCES allergens,
 PRIMARY KEY(user_id, allergen)
) STRICT;
CREATE TABLE restaurants (
 id TEXT PRIMARY KEY, name TEXT NOT NULL, city TEXT NOT NULL, cuisine TEXT NOT NULL,
 description TEXT NOT NULL, lat REAL NOT NULL CHECK(lat BETWEEN -90 AND 90),
 lng REAL NOT NULL CHECK(lng BETWEEN -180 AND 180),
 rating REAL NOT NULL CHECK(rating BETWEEN 0 AND 5),
 open_hours TEXT NOT NULL, opens_minute INTEGER NOT NULL CHECK(opens_minute BETWEEN 0 AND 1439),
 closes_minute INTEGER NOT NULL CHECK(closes_minute>opens_minute AND closes_minute<=opens_minute+1440),
 is_open INTEGER NOT NULL CHECK(is_open IN (0,1)),
 price_band INTEGER NOT NULL CHECK(price_band BETWEEN 1 AND 4)
) STRICT;
CREATE INDEX restaurants_city ON restaurants(city,cuisine);
CREATE TABLE dishes (
 id TEXT PRIMARY KEY, restaurant_id TEXT NOT NULL REFERENCES restaurants,
 name TEXT NOT NULL, veg_type TEXT NOT NULL CHECK(veg_type IN ('veg','egg','nonveg')),
 jain_friendly INTEGER NOT NULL CHECK(jain_friendly IN (0,1)),
 spice_level INTEGER NOT NULL CHECK(spice_level BETWEEN 0 AND 5),
 price_paise INTEGER NOT NULL CHECK(price_paise>0),
 prep_minutes INTEGER NOT NULL CHECK(prep_minutes>0),
 rating REAL NOT NULL CHECK(rating BETWEEN 0 AND 5)
) STRICT;
CREATE INDEX dishes_menu ON dishes(restaurant_id,veg_type);
CREATE TABLE dish_allergens (
 dish_id TEXT REFERENCES dishes ON DELETE CASCADE,
 allergen TEXT REFERENCES allergens,
 PRIMARY KEY(dish_id,allergen)
) STRICT;
PRAGMA user_version=1;
`, `
CREATE TABLE carts (
 user_id INTEGER PRIMARY KEY REFERENCES users ON DELETE CASCADE,
 version INTEGER NOT NULL DEFAULT 0 CHECK(version>=0)
) STRICT;
CREATE TABLE cart_items (
 user_id INTEGER REFERENCES carts ON DELETE CASCADE,
 dish_id TEXT REFERENCES dishes,
 quantity INTEGER NOT NULL CHECK(quantity>0),
 PRIMARY KEY(user_id,dish_id)
) STRICT;
CREATE TABLE confirmations (
 id_hash TEXT PRIMARY KEY CHECK(length(id_hash)=64),
 user_id INTEGER NOT NULL REFERENCES carts ON DELETE CASCADE,
 cart_version INTEGER NOT NULL CHECK(cart_version>=0),
 expires_at INTEGER NOT NULL, used_at INTEGER,
 CHECK(used_at IS NULL OR used_at<expires_at),
 UNIQUE(user_id,id_hash)
) STRICT;
CREATE INDEX confirmations_cart ON confirmations(user_id,cart_version);
CREATE TABLE orders (
 id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users,
 restaurant_id TEXT NOT NULL REFERENCES restaurants,
 confirmation_hash TEXT NOT NULL UNIQUE,
 status TEXT NOT NULL CHECK(length(status)>0),
 total_paise INTEGER NOT NULL CHECK(total_paise>=0), created_at INTEGER NOT NULL,
 UNIQUE(user_id,id),
 FOREIGN KEY(user_id,confirmation_hash) REFERENCES confirmations(user_id,id_hash)
) STRICT;
CREATE INDEX orders_user ON orders(user_id,created_at);
CREATE TABLE order_items (
 user_id INTEGER NOT NULL, order_id INTEGER NOT NULL, dish_id TEXT REFERENCES dishes,
 quantity INTEGER NOT NULL CHECK(quantity>0),
 unit_price_paise INTEGER NOT NULL CHECK(unit_price_paise>0),
 PRIMARY KEY(user_id,order_id,dish_id),
 FOREIGN KEY(user_id,order_id) REFERENCES orders(user_id,id)
) STRICT;
PRAGMA user_version=2;
`, `
ALTER TABLE carts ADD COLUMN limits_json TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(limits_json));
ALTER TABLE confirmations ADD COLUMN snapshot_hash TEXT;
ALTER TABLE confirmations ADD COLUMN challenge_hash TEXT;
ALTER TABLE orders RENAME COLUMN restaurant_id TO primary_restaurant_id;
ALTER TABLE orders ADD COLUMN cancelled_at INTEGER;
ALTER TABLE orders ADD COLUMN eta_minutes INTEGER;
ALTER TABLE order_items ADD COLUMN restaurant_id TEXT REFERENCES restaurants;
ALTER TABLE order_items ADD COLUMN dish_name TEXT;
PRAGMA user_version=3;
`, `
CREATE TABLE group_orders (
 id INTEGER PRIMARY KEY, host INTEGER NOT NULL REFERENCES users,
 version INTEGER NOT NULL DEFAULT 0, invite_hash TEXT UNIQUE, expires INTEGER,
 max_eta INTEGER CHECK(max_eta>0), order_id INTEGER UNIQUE, receipt TEXT,
 FOREIGN KEY(host,order_id) REFERENCES orders(user_id,id)
) STRICT;
CREATE TABLE group_members (
 group_id INTEGER REFERENCES group_orders, user_id INTEGER REFERENCES users,
 seat INTEGER NOT NULL, PRIMARY KEY(group_id,user_id), UNIQUE(group_id,seat)
) STRICT;
CREATE INDEX memberships ON group_members(user_id);
CREATE TABLE contributions (
 group_id INTEGER, user_id INTEGER, dish_id TEXT REFERENCES dishes,
 quantity INTEGER NOT NULL CHECK(quantity>0),
 PRIMARY KEY(group_id,user_id,dish_id),
 FOREIGN KEY(group_id,user_id) REFERENCES group_members(group_id,user_id)
) STRICT;
ALTER TABLE confirmations ADD COLUMN group_id INTEGER REFERENCES group_orders;
CREATE TRIGGER group_profile_change AFTER UPDATE ON profiles BEGIN
 UPDATE group_orders SET version=version+1 WHERE order_id IS NULL AND id IN
 (SELECT group_id FROM group_members WHERE user_id=NEW.user_id);
END;
PRAGMA user_version=4;
`, `
ALTER TABLE carts ADD COLUMN active_paise INTEGER CHECK(active_paise>0);
ALTER TABLE sessions ADD COLUMN browser INTEGER NOT NULL DEFAULT 0 CHECK(browser IN (0,1));
ALTER TABLE profiles ADD COLUMN flat TEXT;
ALTER TABLE profiles ADD COLUMN landmark TEXT;
CREATE TABLE saved_carts (
 id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE,
 name TEXT NOT NULL, saved_at INTEGER NOT NULL, city TEXT NOT NULL,
 budget_paise INTEGER NOT NULL CHECK(budget_paise>0),
 limits_json TEXT NOT NULL CHECK(json_valid(limits_json)),
 items_json TEXT NOT NULL CHECK(json_valid(items_json))
) STRICT;
CREATE INDEX saved_owner ON saved_carts(user_id,saved_at);
PRAGMA user_version=5;
`, `
CREATE TABLE conversations (
 user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE,
 id TEXT NOT NULL, title TEXT NOT NULL, updated_at INTEGER NOT NULL,
 PRIMARY KEY(user_id,id)
) STRICT;
CREATE INDEX recent_chats ON conversations(user_id,updated_at DESC);
CREATE TABLE chat_messages (
 id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, conversation_id TEXT NOT NULL,
 role TEXT NOT NULL CHECK(role IN ('user','assistant')), body TEXT NOT NULL,
 FOREIGN KEY(user_id,conversation_id) REFERENCES conversations(user_id,id) ON DELETE CASCADE
) STRICT;
CREATE INDEX chat_order ON chat_messages(user_id,conversation_id,id);
PRAGMA user_version=6;
`];
