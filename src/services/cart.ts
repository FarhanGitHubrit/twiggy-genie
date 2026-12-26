import { combine } from '../agent/guards.ts';
import { z } from 'zod';
import { cartRows, CommerceError, limits, violation, type Context, type Limits } from './catalog.ts';
import { toPaise } from './profiles.ts';

const id = z.string().trim().min(1).max(100);
export const editSchema = z.strictObject({
  dish_id:id, quantity:z.int().nonnegative(), mode:z.enum(['add','set']).default('add'),
  replace_id:id.optional(), constraints:limits.optional()
}).refine(e=>!(e.replace_id && (e.quantity===0 || e.replace_id===e.dish_id)));

export class AdditionOverBudget extends CommerceError {}

export function selected(ctx:Context){
  const amount=ctx.db.prepare('SELECT active_paise FROM carts WHERE user_id=?').get(ctx.user)?.active_paise;
  return amount==null?null:Number(amount)/100;
}

export function summary(ctx: Context, applyRules?:(saved:Limits)=>Limits) {
  const {db,user} = ctx;
  const cart = db.prepare('SELECT version,limits_json,active_paise FROM carts WHERE user_id=?').get(user);
  const constraints: Limits = JSON.parse(String(cart?.limits_json ?? '{}'));
  const active=cart?.active_paise==null?ctx.customer.budget:Number(cart.active_paise)/100;
  // A bearer login to the same account respects both ceilings. Group summaries use the host default.
  const cap=ctx.browser?active:Math.min(active,ctx.customer.budget);
  return summarize(ctx,cartRows(ctx),Number(cart?.version??0),applyRules?applyRules(constraints):constraints,cap);
}

export function summarize(ctx:Context,rows:ReturnType<typeof cartRows>,version:number,constraints:Limits,cap=ctx.customer.budget) {
  const {customer}=ctx;
  const budget = Math.min(cap,constraints.max_total??Infinity);
  let total = 0, eta = 0;
  const errors = new Set<string>();
  const items = rows.map(entry => {
    const {dish,restaurant,quantity} = entry;
    const reason = ctx.browser && restaurant.city!==customer.city?'Outside delivery city':violation(ctx,entry,constraints);
    if (reason) errors.add(reason);
    const subtotal = dish.price_paise*quantity;
    total += subtotal;
    if (!Number.isSafeInteger(quantity) || quantity<1 || !Number.isSafeInteger(total))
      throw new CommerceError('Invalid quantity');
    eta = Math.max(eta,dish.eta_minutes);
    return {dish,restaurant,quantity,subtotal_paise:subtotal,subtotal:subtotal/100,blocked:reason??null};
  });
  if (total>toPaise(budget)) errors.add('Budget exceeded');
  return {version,items,total_paise:total,total:total/100,currency:'INR',
    eta_minutes:eta,budget,profile_budget:customer.budget,constraints,errors:[...errors]};
}

export function checked(ctx: Context,cart=summary(ctx)) {
  if (!cart.items.length) throw new CommerceError('Empty cart');
  if (cart.errors.length) throw new CommerceError(cart.errors[0]);
  return cart;
}

export function advance({db,user}: Context, constraints: Limits) {
  db.prepare('UPDATE carts SET version=version+1,limits_json=? WHERE user_id=?')
    .run(JSON.stringify(constraints),user);
  db.prepare('DELETE FROM confirmations WHERE user_id=? AND group_id IS NULL AND used_at IS NULL').run(user);
}

// Caller holds BEGIN IMMEDIATE. Errors roll back both edits and invalidations.
export function edit(ctx: Context, input: z.output<typeof editSchema>) {
  const {db,user} = ctx;
  const {dish_id,quantity,mode,replace_id} = input;
  db.prepare('INSERT INTO carts(user_id) VALUES (?) ON CONFLICT DO NOTHING').run(user);
  const before = summary(ctx);
  const remove = (id:string) => {
    if (!db.prepare('DELETE FROM cart_items WHERE user_id=? AND dish_id=?').run(user,id).changes)
      throw new CommerceError('Cart item not found',404);
  };
  if (replace_id) remove(replace_id);
  if (!quantity) remove(dish_id);
  else {
    if (!db.prepare('SELECT 1 FROM dishes WHERE id=?').get(dish_id))
      throw new CommerceError('Dish not found',404);
    const current = before.items.find(i=>i.dish.id===dish_id)?.quantity ?? 0;
    const next = mode==='set' ? quantity : current+quantity;
    if (!Number.isSafeInteger(next)) throw new CommerceError('Invalid quantity');
    db.prepare(`INSERT INTO cart_items(user_id,dish_id,quantity) VALUES (?,?,?)
      ON CONFLICT(user_id,dish_id) DO UPDATE SET quantity=excluded.quantity`).run(user,dish_id,next);
  }
  const empty = !quantity && before.items.length===1;
  advance(ctx,ctx.browser||selected(ctx)!==null?combine(before.constraints,input.constraints??{}):
    empty ? {} : {...before.constraints,...input.constraints});
  const after = summary(ctx);
  if(ctx.browser && after.errors[0]==='Budget exceeded' && !before.errors.length && after.total>before.total){
    throw new AdditionOverBudget('That addition would bring the total to ₹'+after.total.toFixed(2)+
      ', above ₹'+after.budget.toFixed(2)+'. Cart unchanged at ₹'+before.total.toFixed(2)+
      ' with ₹'+(before.budget-before.total).toFixed(2)+' remaining. Try a smaller quantity or change the budget.');
  }
  // A profile change can block several existing lines. Permit removing them one at a time.
  if (after.errors.length && (quantity || input.constraints)) throw new CommerceError(after.errors[0]);
  return after;
}
