import type { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';

const cities = ['Bengaluru','Mumbai','Delhi','Hyderabad','Chennai','Pune'];
const aliases = new Map<string,string[]>([
  ['peanut',['peanut']], ['peanuts',['peanut']], ['groundnut',['peanut']], ['groundnuts',['peanut']],
  ['treenut',['tree_nut']], ['treenuts',['tree_nut']], ['cashew',['tree_nut']], ['cashews',['tree_nut']],
  ['almond',['tree_nut']], ['almonds',['tree_nut']], ['walnut',['tree_nut']], ['walnuts',['tree_nut']],
  ['nuts',['peanut','tree_nut']], ['nut',['peanut','tree_nut']],
  ['dairy',['dairy']], ['milk',['dairy']], ['lactose',['dairy']],
  ['soy',['soy']], ['soya',['soy']], ['soybean',['soy']], ['soybeans',['soy']],
  ['gluten',['gluten']], ['wheat',['gluten']], ['egg',['egg']], ['eggs',['egg']],
  ['shellfish',['shellfish']], ['shrimp',['shellfish']], ['prawn',['shellfish']], ['prawns',['shellfish']]
]);
const allergen = z.string().max(64).transform((value,ctx) => {
  const names = aliases.get(value.toLowerCase().replace(/[\s_-]+/g,''));
  if (names) return names;
  ctx.addIssue({code:'custom', message:'Unknown allergen'});
  return z.NEVER;
});

export const evaluation = z.strictObject({
  city: z.string().trim().toLowerCase().transform((value,ctx) => {
    const city = cities.find(c => c.toLowerCase() === value);
    if (city) return city;
    ctx.addIssue({code:'custom', message:'Unsupported city'});
    return z.NEVER;
  }),
  diet: z.string().trim().toLowerCase().pipe(z.enum(['veg','jain','eggetarian','nonveg'])),
  allergens: z.array(allergen).transform(values => [...new Set(values.flat())].sort()),
  budget: z.number().positive().refine(value => {
    const [whole, fraction=''] = String(value).split('.');
    return /^\d+$/.test(whole) && /^\d{0,2}$/.test(fraction) &&
      Number.isSafeInteger(toPaise(value)) && toPaise(value) <= 2 ** 52;
  })
});

export function toPaise(value: number) {
  const [whole, fraction=''] = String(value).split('.');
  return Number(whole + fraction.padEnd(2,'0'));
}

const coordinates = {
  lat: z.number().min(-90).max(90).nullable().optional(),
  lng: z.number().min(-180).max(180).nullable().optional()
};
export const profile = evaluation.extend({
  flat:z.string().trim().min(1).max(120).nullable().optional(),
  landmark:z.string().trim().min(1).max(180).nullable().optional(),
  address: z.string().trim().min(1).max(500).nullable().optional(), ...coordinates
});
type Profile = z.output<typeof profile>;

export function paired(p: Partial<Profile>) {
  return (p.lat === undefined) === (p.lng === undefined) && (p.lat === null) === (p.lng === null);
}
export const patch = profile.partial().refine(p => Object.keys(p).length > 0 && paired(p));

// Called inside the account creation or update transaction.
export function saveProfile(db: DatabaseSync, user: number, p: Profile) {
  db.prepare(`INSERT INTO profiles(user_id,address,city,lat,lng,diet,budget_paise,flat,landmark)
    VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET
    flat=excluded.flat,landmark=excluded.landmark,address=excluded.address,city=excluded.city,lat=excluded.lat,lng=excluded.lng,
    diet=excluded.diet,budget_paise=excluded.budget_paise`)
    .run(user,p.address ?? null,p.city,p.lat ?? null,p.lng ?? null,p.diet,toPaise(p.budget),p.flat??null,p.landmark??null);
  db.prepare('DELETE FROM profile_allergens WHERE user_id=?').run(user);
  const add = db.prepare('INSERT INTO profile_allergens(user_id,allergen) VALUES (?,?)');
  for (const name of p.allergens) add.run(user,name);
}

export function readProfile(db: DatabaseSync, user: number): Profile {
  const row = db.prepare('SELECT flat,landmark,address,city,lat,lng,diet,budget_paise FROM profiles WHERE user_id=?').get(user);
  if (!row) throw new Error('Missing profile');
  const allergens = db.prepare('SELECT allergen FROM profile_allergens WHERE user_id=? ORDER BY allergen')
    .all(user).map(r => String(r.allergen));
  return { ...(row.flat?{flat:String(row.flat)}:{}),...(row.landmark?{landmark:String(row.landmark)}:{}),
    address: row.address as string|null, city: String(row.city),
    lat: row.lat as number|null, lng: row.lng as number|null,
    diet: row.diet as Profile['diet'], budget: Number(row.budget_paise)/100, allergens };
}

export function present(db: DatabaseSync, p: Profile) {
  if (p.lat != null) return {...p, locationSource:'exact'};
  const center = db.prepare(`SELECT avg(lat ORDER BY id) AS lat, avg(lng ORDER BY id) AS lng
    FROM restaurants WHERE city=?`).get(p.city);
  if (center?.lat == null) throw new Error('Missing city data');
  return {...p, lat:center.lat, lng:center.lng, locationSource:'city_centroid'};
}

export function updateProfile(db: DatabaseSync, user: number, changes: Partial<Profile>) {
  const previous = readProfile(db,user);
  const next = {...previous,...changes};
  if(next.city!==previous.city){
    if(changes.flat===undefined)next.flat=null;
    if(changes.landmark===undefined)next.landmark=null;
  }
  if (next.city !== previous.city && changes.address === undefined) next.address = null;
  if ((next.city !== previous.city || next.address !== previous.address) && changes.lat === undefined) {
    next.lat = next.lng = null;
  }
  saveProfile(db,user,next);
  db.prepare('DELETE FROM confirmations WHERE user_id=? AND used_at IS NULL').run(user);
  return present(db,readProfile(db,user));
}

