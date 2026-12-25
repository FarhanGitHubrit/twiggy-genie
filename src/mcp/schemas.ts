import { z } from 'zod';
import { limits, filters } from '../services/catalog.ts';

const natural = z.int().nonnegative();
const positive = z.int().positive();
const money = z.number().nonnegative();
const rating = z.number().min(0).max(5);
const id = z.string().min(1);
const credential = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const restaurant = z.strictObject({
  id, name:id, city:id, cuisine:id, rating, open_hours:id, orderable:z.boolean()
});
const dish = z.strictObject({
  id, name:id, veg_type:z.enum(['veg','egg','nonveg']), jain_friendly:z.boolean(),
  spice_level:natural.max(5), price:money, price_paise:positive, rating,
  allergens:z.array(id), prep_minutes:positive, eta_minutes:positive
});
const group = restaurant.extend({dishes:z.array(dish)});
const pagination = {page:positive,limit:positive.max(100),total:natural};
export const search = limits.omit({max_total:true}).extend({
  ...filters.pick({name:true,cuisine:true}).shape,
  q:filters.shape.q.describe('Literal substring of a dish name, restaurant name or cuisine. Omit for attribute-only requests. Use min_spice for heat and diet for dietary restrictions.'),
  page:pagination.page.optional(), limit:pagination.limit.optional()
});
export const menuInput = search.extend({restaurant_id:id.max(100)});
export const searchOutput = z.strictObject({...pagination,restaurants:z.array(group)});
export const menuOutput = group.extend(pagination);

// Use plain output types for normalized fields. Input transforms belong only on requests.
const constraints = limits.extend({
  city:id.optional(), diet:z.enum(['veg','jain','eggetarian','nonveg']).optional(),
  allergens:z.array(id).optional()
});
const totals = {total_paise:natural,total:money,currency:z.literal('INR'),eta_minutes:natural};
export const cart = z.strictObject({
  ...totals, version:natural, budget:money, profile_budget:money, constraints,
  errors:z.array(id), items:z.array(z.strictObject({
    dish,restaurant,quantity:positive,subtotal_paise:positive,subtotal:money,blocked:id.nullable()
  }))
});
export const previewOutput = z.strictObject({
  cart, confirmation_id:credential, expires_at:positive, requires_second_confirmation:z.boolean()
});
export const orderInput = z.strictObject({order_id:positive});
export const order = orderInput.extend({
  ...totals, status:z.enum(['PLACED','ACCEPTED','PREPARING','OUT_FOR_DELIVERY','DELIVERED','CANCELLED']),
  created_at:natural,status_at:natural,cancel_before:natural,cancelled_at:natural.nullable(),
  delivery_at:natural.nullable(),items:z.array(z.strictObject({
    dish_id:id,dish_name:id,restaurant_id:id,quantity:positive,unit_price_paise:positive
  }))
});
export const placement = z.union([order,z.strictObject({
  status:z.literal('RECONFIRM_REQUIRED'),total:money,expires_at:positive,acknowledgement_id:credential
})]);
export const failure = z.strictObject({
  ok:z.literal(false), error:z.strictObject({
    code:z.enum(['VALIDATION','FORBIDDEN','CLOSED','UNAVAILABLE','BUDGET','STALE_CONFIRMATION',
      'NOT_FOUND','EMPTY_CART','CONSTRAINT','CANCELLATION_CLOSED','INTERNAL']),
    message:id
  })
});

