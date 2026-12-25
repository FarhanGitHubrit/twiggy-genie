import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import type { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import { transaction } from './db.ts';

const restaurant = z.object({
  id: z.string(), name: z.string(), city: z.string(), cuisine: z.string(),
  description: z.string(), lat: z.number(), lng: z.number(), rating: z.number(),
  open_hours: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d-([01]\d|2[0-3]):[0-5]\d$/),
  is_open: z.boolean(), price_band: z.int()
});
const dish = z.object({
  id: z.string(), restaurant_id: z.string(), name: z.string(), veg_type: z.string(),
  jain_friendly: z.boolean(), spice_level: z.int(), allergens: z.array(z.string()),
  price: z.int().positive(), prep_minutes: z.int(), rating: z.number()
});

export function seed(db: DatabaseSync, directory = process.env.DATASET_PATH || 'data/twiggy_genie_v1') {
  const restaurants = restaurant.array().length(120).parse(
    JSON.parse(readFileSync(join(directory,'restaurants.json'), 'utf8')));
  const dishes = dish.array().length(3000).parse(
    JSON.parse(readFileSync(join(directory,'dishes.json'), 'utf8')));
  if (new Set(restaurants.map(r => r.id)).size !== restaurants.length ||
      new Set(dishes.map(d => d.id)).size !== dishes.length) throw new Error('Duplicate IDs');

  const saveRestaurant = db.prepare(`INSERT INTO restaurants
    (id,name,city,cuisine,description,lat,lng,rating,open_hours,opens_minute,closes_minute,is_open,price_band)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET
    name=excluded.name, city=excluded.city, cuisine=excluded.cuisine, description=excluded.description,
    lat=excluded.lat, lng=excluded.lng, rating=excluded.rating, open_hours=excluded.open_hours,
    opens_minute=excluded.opens_minute, closes_minute=excluded.closes_minute,
    is_open=excluded.is_open, price_band=excluded.price_band`);
  const saveDish = db.prepare(`INSERT INTO dishes
    (id,restaurant_id,name,veg_type,jain_friendly,spice_level,price_paise,prep_minutes,rating)
    VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET
    restaurant_id=excluded.restaurant_id, name=excluded.name, veg_type=excluded.veg_type,
    jain_friendly=excluded.jain_friendly, spice_level=excluded.spice_level,
    price_paise=excluded.price_paise, prep_minutes=excluded.prep_minutes,rating=excluded.rating`);
  const clear = db.prepare('DELETE FROM dish_allergens WHERE dish_id=?');
  const add = db.prepare('INSERT INTO dish_allergens(dish_id,allergen) VALUES (?,?)');
  return transaction(db, () => {
    for (const r of restaurants) {
      const [start,end] = r.open_hours.split('-').map(time =>
        Number(time.slice(0,2))*60 + Number(time.slice(3)));
      saveRestaurant.run(r.id,r.name,r.city,r.cuisine,r.description,r.lat,r.lng,r.rating,
        r.open_hours,start,end <= start ? end+1440 : end,Number(r.is_open),r.price_band);
    }
    for (const d of dishes) {
      saveDish.run(d.id,d.restaurant_id,d.name,d.veg_type,Number(d.jain_friendly),
        d.spice_level,d.price*100,d.prep_minutes,d.rating);
      clear.run(d.id);
      for (const allergen of d.allergens) add.run(d.id,allergen);
    }
    return db.prepare(`SELECT count(*) AS restaurants, count(DISTINCT city) AS cities,
      sum(closes_minute>=1440) AS overnight, sum(is_open=0) AS closed,
      (SELECT count(*) FROM dishes) AS dishes,
      (SELECT count(*) FROM dish_allergens) AS dish_allergens FROM restaurants`).get();
  });
}

