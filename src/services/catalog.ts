import { matchesQuery } from './meals.ts';
import type { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import { evaluation, present, readProfile, toPaise } from './profiles.ts';

export class CommerceError extends Error {
  status: number;
  constructor(message: string, status = 409) {
    super(message);
    this.status = status;
  }
}

export function context(db: DatabaseSync, user: number,browser=false) {
  return {db,user,browser,customer:present(db,readProfile(db,user))};
}
export type Context = ReturnType<typeof context>;

export function available(open: number, start: number, end: number, minute = 19*60) {
  const current = minute < start ? minute+1440 : minute;
  return open === 1 && current >= start && current < end;
}

export function travelMinutes(lat: number, lng: number, destLat: number, destLng: number) {
  const rad = Math.PI/180;
  const a = Math.sin((destLat-lat)*rad/2)**2 +
    Math.cos(lat*rad)*Math.cos(destLat*rad)*Math.sin((destLng-lng)*rad/2)**2;
  const km = 2*6371*Math.asin(Math.sqrt(Math.min(1,a)));
  return Math.ceil(km*60/20);
}

const {city,diet,allergens,budget} = evaluation.shape;
const rating = z.number().min(0).max(5);
export const limits = z.strictObject({
  city, diet, allergens, max_price:budget, min_rating:rating, min_dish_rating:rating,
  min_spice:z.int().min(0).max(5), max_spice:z.int().min(0).max(5),
  max_eta:z.int().positive(), max_total:budget
}).partial();
export type Limits = z.output<typeof limits>;

const text = z.string().trim().min(1).max(120);
const decimal = z.string().regex(/^\d+(?:\.\d+)?$/).transform(Number);
export const filters = limits.omit({max_total:true}).extend({
  name:text.optional(), cuisine:text.optional(), q:text.optional(),
  allergens:z.union([z.string().transform(s=>s.split(',')),z.array(z.string())]).pipe(allergens).optional(),
  max_price:decimal.pipe(budget).optional(), min_rating:decimal.pipe(rating).optional(),
  min_dish_rating:decimal.pipe(rating).optional(),
  min_spice:decimal.pipe(z.int().min(0).max(5)).optional(),
  max_spice:decimal.pipe(z.int().min(0).max(5)).optional(),
  max_eta:decimal.pipe(z.int().positive()).optional(),
  page:decimal.pipe(z.int().positive()).optional(),
  limit:decimal.pipe(z.int().min(1).max(100)).optional()
});

type Row = {
  restaurant_id:string; restaurant_name:string; city:string; cuisine:string; restaurant_rating:number;
  lat:number; lng:number; open_hours:string; is_open:number; opens_minute:number; closes_minute:number;
  id:string; name:string; veg_type:string; jain_friendly:number; spice_level:number;
  price_paise:number; prep_minutes:number; rating:number; allergens:string; quantity:number;
};

// Both catalog and checkout use this allowlist. Descriptions never enter the projection.
const projection = `SELECT r.id restaurant_id,r.name restaurant_name,r.city,r.cuisine,
  r.rating restaurant_rating,r.lat,r.lng,r.open_hours,r.is_open,r.opens_minute,r.closes_minute,
  d.id,d.name,d.veg_type,d.jain_friendly,d.spice_level,d.price_paise,d.prep_minutes,d.rating,
  (SELECT json_group_array(allergen ORDER BY allergen) FROM dish_allergens WHERE dish_id=d.id) allergens`;
const source = ' FROM dishes d JOIN restaurants r ON r.id=d.restaurant_id ';

function describe({customer}: Context, row: Row) {
  const restaurant = {
    id:row.restaurant_id,name:row.restaurant_name,city:row.city,cuisine:row.cuisine,
    rating:row.restaurant_rating,open_hours:row.open_hours,
    orderable:available(row.is_open,row.opens_minute,row.closes_minute)
  };
  const dish = {
    id:row.id,name:row.name,veg_type:row.veg_type,jain_friendly:!!row.jain_friendly,
    spice_level:row.spice_level,price:row.price_paise/100,price_paise:row.price_paise,
    rating:row.rating,allergens:JSON.parse(row.allergens) as string[],prep_minutes:row.prep_minutes,
    eta_minutes:row.prep_minutes+travelMinutes(Number(customer.lat),Number(customer.lng),row.lat,row.lng)
  };
  return {restaurant,dish,quantity:row.quantity};
}
type Entry = ReturnType<typeof describe>;

export function cartRows(ctx: Context) {
  const rows = ctx.db.prepare(projection+',i.quantity'+source+
    'JOIN cart_items i ON i.dish_id=d.id WHERE i.user_id=? ORDER BY d.id').all(ctx.user);
  return rows.map(row=>describe(ctx,row as Row));
}

export function groupRows(ctx:Context,id:number) {
  const rows=ctx.db.prepare(projection+',i.quantity'+source+`
    JOIN (SELECT dish_id,SUM(quantity) quantity FROM contributions
      WHERE group_id=? GROUP BY dish_id) i ON i.dish_id=d.id ORDER BY d.id`).all(id);
  return rows.map(row=>describe(ctx,row as Row));
}

function permits(diet: string, dish: Entry['dish']) {
  if (diet === 'nonveg') return true;
  if (diet === 'eggetarian' && dish.veg_type === 'egg') return true;
  return dish.veg_type === 'veg' && (diet !== 'jain' || dish.jain_friendly);
}

export function violation({customer}: Context, {restaurant:r,dish:d}: Entry, f: Limits) {
  if (!r.orderable) return 'Restaurant closed';
  if (!permits(customer.diet,d) || (f.diet && !permits(f.diet,d))) return 'Diet restriction';
  const excluded = [...customer.allergens,...(f.allergens ?? [])];
  if (excluded.some(a=>d.allergens.includes(a) || (a==='egg' && d.veg_type==='egg'))) return 'Allergen restriction';
  if (f.city && r.city !== f.city) return 'City constraint';
  if (f.max_price && d.price_paise > toPaise(f.max_price)) return 'Price constraint';
  if (r.rating < (f.min_rating ?? 0) || d.rating < (f.min_dish_rating ?? 0)) return 'Rating constraint';
  if (d.spice_level < (f.min_spice ?? 0) || d.spice_level > (f.max_spice ?? 5)) return 'Spice constraint';
  if (f.max_eta && d.eta_minutes > f.max_eta) return 'ETA constraint';
}

export function catalog(ctx: Context, f: z.output<typeof filters>, id?: string, onMatch?:()=>void) {
  const rows = ctx.db.prepare(projection+source+`
    WHERE (? IS NULL OR r.id=?) AND (? IS NULL OR r.city=?)
    AND instr(lower(r.name),lower(?)) AND instr(lower(r.cuisine),lower(?))
    ORDER BY r.rating DESC,r.id,d.rating DESC,d.id`)
    .all(id??null,id??null,f.city??(id?null:ctx.customer.city),f.city??ctx.customer.city,
      f.name??'',f.cuisine??'');
  if (id && !rows.length) throw new CommerceError('Restaurant not found',404);
  const matches=matchesQuery(f.q??'');
  const groups = new Map<string,Entry['restaurant'] & {dishes:Entry['dish'][]}>();
  for (const row of rows) {
    const entry = describe(ctx,row as Row);
    const {restaurant:r,dish:d} = entry;
    if (id && !groups.has(r.id)) groups.set(r.id,{...r,dishes:[]});
    if (!matches(d.name,r.name,r.cuisine)) continue;
    onMatch?.();
    if (violation(ctx,entry,f)) continue;
    if (!groups.has(r.id)) groups.set(r.id,{...r,dishes:[]});
    groups.get(r.id)!.dishes.push(d);
  }
  const page = f.page ?? 1, limit = f.limit ?? (id?25:10);
  const pageOf = <T>(values:T[]) => values.slice((page-1)*limit,page*limit);
  if (id) {
    const group = groups.get(id)!;
    return {...group,total:group.dishes.length,page,limit,dishes:pageOf(group.dishes)};
  }
  return {page,limit,total:groups.size,restaurants:pageOf([...groups.values()])};
}
