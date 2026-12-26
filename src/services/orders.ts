import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { checked, advance, selected } from './cart.ts';
import { CommerceError, type Context } from './catalog.ts';

export const secret = () => randomBytes(32).toString('base64url');
export const digest = (s:string) => createHash('sha256').update(s).digest('hex');
type GroupCheckout={id:number;cart:ReturnType<typeof checked>;binding:unknown};
const snapshot = (ctx:Context,cart:ReturnType<typeof checked>,group?:GroupCheckout) =>
  digest(JSON.stringify([ctx.user,ctx.customer,cart,...(group?[group.id,group.binding]:[])]));
const code = z.string().regex(/^[a-zA-Z0-9_-]{43}$/);
export const consent = z.strictObject({
  confirmation_id:code, confirmed:z.literal(true), acknowledgement_id:code.optional()
});

export function preview(ctx:Context, now:number, group?:GroupCheckout) {
  const {db,user} = ctx;
  const cart = checked(ctx,group?.cart);
  const confirmation_id = secret();
  const expires_at = now+5*60_000;
  db.prepare(`INSERT INTO confirmations(id_hash,user_id,cart_version,expires_at,snapshot_hash,group_id)
    VALUES (?,?,?,?,?,?)`).run(digest(confirmation_id),user,cart.version,expires_at,snapshot(ctx,cart,group),group?.id??null);
  return {cart,confirmation_id,expires_at,requires_second_confirmation:cart.total_paise>200000};
}

export function place(ctx:Context, input:z.output<typeof consent>, now:number, group?:GroupCheckout) {
  const {db,user} = ctx;
  if(!group && ctx.browser && selected(ctx)===null)throw new CommerceError('Choose an order budget first');
  const hash = digest(input.confirmation_id);
  const record = db.prepare(`SELECT cart_version,snapshot_hash,challenge_hash,expires_at FROM confirmations
    WHERE user_id=? AND id_hash=? AND used_at IS NULL AND expires_at>? AND group_id IS ?`).get(user,hash,now,group?.id??null);
  if (!record) throw new CommerceError('Invalid or expired confirmation');
  const cart = checked(ctx,group?.cart);
  if (record.cart_version!==cart.version || record.snapshot_hash!==snapshot(ctx,cart,group))
    throw new CommerceError('Stale preview');
  if (cart.total_paise>200000 && !record.challenge_hash) {
    if (input.acknowledgement_id) throw new CommerceError('First confirmation required');
    const acknowledgement_id = secret();
    db.prepare('UPDATE confirmations SET challenge_hash=? WHERE user_id=? AND id_hash=?')
      .run(digest(acknowledgement_id),user,hash);
    return {status:'RECONFIRM_REQUIRED',total:cart.total,expires_at:record.expires_at,acknowledgement_id};
  }
  if (record.challenge_hash !== (input.acknowledgement_id ? digest(input.acknowledgement_id) : null))
    throw new CommerceError('Invalid acknowledgement');

  const result = db.prepare(`INSERT INTO orders
    (user_id,primary_restaurant_id,confirmation_hash,status,total_paise,created_at,eta_minutes)
    VALUES (?,?,?,'PLACED',?,?,?)`).run(user,cart.items[0].restaurant.id,hash,cart.total_paise,now,cart.eta_minutes);
  const order = Number(result.lastInsertRowid);
  const save = db.prepare(`INSERT INTO order_items
    (user_id,order_id,dish_id,quantity,unit_price_paise,restaurant_id,dish_name) VALUES (?,?,?,?,?,?,?)`);
  for (const line of cart.items)
    save.run(user,order,line.dish.id,line.quantity,line.dish.price_paise,line.restaurant.id,line.dish.name);
  const used = db.prepare(`UPDATE confirmations SET used_at=?
    WHERE user_id=? AND id_hash=? AND used_at IS NULL AND expires_at>?`).run(now,user,hash,now);
  if (used.changes!==1) throw new CommerceError('Confirmation unavailable');
  if (!group) {
    db.prepare('DELETE FROM cart_items WHERE user_id=?').run(user);
    db.prepare('UPDATE carts SET active_paise=NULL WHERE user_id=?').run(user);
    advance(ctx,{});
  }
  return track(ctx,order,now);
}

const phases = ['PLACED','ACCEPTED','PREPARING','OUT_FOR_DELIVERY','DELIVERED'];
export function track({db,user}:Pick<Context,'db'|'user'>, id:number, now:number, cancel=false) {
  const row = db.prepare(`SELECT status,created_at,cancelled_at,total_paise,eta_minutes
    FROM orders WHERE user_id=? AND id=?`).get(user,id);
  if (!row) throw new CommerceError('Order not found',404);
  const start = Number(row.created_at);
  const eta = Number(row.eta_minutes);
  const offsets = [0,30_000,120_000,Math.floor(eta*60_000*0.7),eta*60_000];
  const existing = String(row.status);
  const index = Math.max(phases.indexOf(existing),offsets.findLastIndex(ms=>start+ms<=now),0);
  let status = existing==='CANCELLED' ? existing : phases[index];
  let cancelled = row.cancelled_at;
  if (cancel && status!=='CANCELLED') {
    if (index>=2) throw new CommerceError('Cancellation window closed');
    status='CANCELLED';
    cancelled=now;
  }
  if (status!==existing)
    db.prepare('UPDATE orders SET status=?,cancelled_at=? WHERE user_id=? AND id=?').run(status,cancelled,user,id);
  const items = db.prepare(`SELECT dish_id,dish_name,restaurant_id,quantity,unit_price_paise
    FROM order_items WHERE user_id=? AND order_id=? ORDER BY dish_id`).all(user,id);
  return {order_id:id,status,items,total_paise:row.total_paise,total:Number(row.total_paise)/100,
    currency:'INR',eta_minutes:eta,created_at:start,status_at:cancelled??start+offsets[index],
    cancel_before:start+offsets[2],cancelled_at:cancelled,delivery_at:cancelled==null?start+eta*60_000:null};
}
