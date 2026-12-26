import { z } from 'zod';
import { combine } from '../agent/guards.ts';
import { CommerceError, limits, type Context, type Limits } from './catalog.ts';
import { advance, selected, summary } from './cart.ts';
import { track } from './orders.ts';
import { toPaise } from './profiles.ts';

function ensureCart({db,user}:Context){
  db.prepare('INSERT INTO carts(user_id) VALUES (?) ON CONFLICT DO NOTHING').run(user);
}

export function clear(ctx:Context){
  ensureCart(ctx);
  ctx.db.prepare('DELETE FROM cart_items WHERE user_id=?').run(ctx.user);
  ctx.db.prepare('UPDATE carts SET active_paise=NULL WHERE user_id=?').run(ctx.user);
  advance(ctx,{});
}

// Only an explicit budget form submission can replace an existing, tighter limit.
export function choose(ctx:Context,amount:number){
  ensureCart(ctx);
  const {max_total,...keep}=summary(ctx).constraints;
  ctx.db.prepare('UPDATE carts SET active_paise=? WHERE user_id=?').run(toPaise(amount),ctx.user);
  advance(ctx,keep);
}

export function remember(ctx:Context,rules:Limits){
  const cart=summary(ctx);
  const initial=selected(ctx)===null?rules.max_total:undefined;
  const merged=combine(cart.constraints,rules);
  if(initial!=null || JSON.stringify(merged)!==JSON.stringify(cart.constraints)){
    ensureCart(ctx);
    if(initial!=null)ctx.db.prepare('UPDATE carts SET active_paise=? WHERE user_id=?').run(toPaise(initial),ctx.user);
    advance(ctx,merged);
  }
}

export function save(ctx:Context,name:string,now:number){
  const cart=summary(ctx);
  if(!cart.items.length)throw new CommerceError('Cart is empty');
  if(selected(ctx)===null)throw new CommerceError('Choose an order budget first');
  const lines=cart.items.map(({dish,restaurant,quantity})=>({
    dish_id:dish.id,dish_name:dish.name,restaurant:restaurant.name,quantity,unit_price_paise:dish.price_paise
  }));
  ctx.db.prepare(`INSERT INTO saved_carts(user_id,name,saved_at,city,budget_paise,limits_json,items_json)
    VALUES(?,?,?,?,?,?,?)`).run(ctx.user,name,now,ctx.customer.city,toPaise(cart.budget),
      JSON.stringify(cart.constraints),JSON.stringify(lines));
  clear(ctx);
}

const lines=z.array(z.object({dish_id:z.string(),dish_name:z.string(),quantity:z.int().positive(),
  restaurant:z.string(),unit_price_paise:z.int().positive()})).min(1);
export function saved({db,user}:Context,id?:number){
  return db.prepare(`SELECT * FROM saved_carts WHERE user_id=? AND (? IS NULL OR id=?)
    ORDER BY saved_at DESC,id DESC`).all(user,id??null,id??null).map(row=>({
    id:Number(row.id),name:String(row.name),city:String(row.city),saved_at:Number(row.saved_at),
    budget:Number(row.budget_paise)/100,items:lines.parse(JSON.parse(String(row.items_json))),
    constraints:limits.parse(JSON.parse(String(row.limits_json)))
  }));
}

export function history(ctx:Context,now:number){
  return ctx.db.prepare('SELECT id FROM orders WHERE user_id=? ORDER BY created_at DESC,id DESC').all(ctx.user)
    .map(row=>track(ctx,Number(row.id),now));
}

// Called inside BEGIN IMMEDIATE. Reject the entire change on any missing or blocked line.
export function restore(ctx:Context,id:number,fromOrder:boolean,replace:boolean,now:number){
  const {db,user}=ctx;
  const source=fromOrder?track(ctx,id,now):saved(ctx,id)[0];
  if(!source)throw new CommerceError('Saved cart not found',404);
  const before=summary(ctx);
  if(before.items.length&&!replace)throw new CommerceError('Confirm replacement of the current cart first');
  if(selected(ctx)===null)throw new CommerceError('Choose an order budget first');
  // A draft carries eligibility restrictions, but its previous order ceiling is historical.
  const {max_total,...eligibility}='constraints' in source?source.constraints:{};
  const constraints=combine(before.constraints,eligibility);
  db.prepare('DELETE FROM cart_items WHERE user_id=?').run(user);
  const insert=db.prepare(`INSERT INTO cart_items(user_id,dish_id,quantity)
    SELECT ?,id,? FROM dishes WHERE id=?`);
  const problems:string[]=[];
  for(const line of source.items){
    if(!insert.run(user,line.quantity,line.dish_id).changes)problems.push(line.dish_name+' is unavailable');
  }
  advance(ctx,constraints);
  const current=summary(ctx);
  for(const item of current.items)if(item.blocked)problems.push(item.dish.name+' — '+item.blocked);
  if(current.total_paise>toPaise(current.budget))
    problems.push('Current total ₹'+current.total.toFixed(2)+' exceeds the ₹'+current.budget.toFixed(2)+' order limit');
  if(problems.length)throw new CommerceError(problems.join('. ')+'. Your cart was kept.');
  return current.items.filter(item=>source.items.some(line=>line.dish_id===item.dish.id &&
    line.unit_price_paise!==item.dish.price_paise)).map(item=>item.dish.name);
}
