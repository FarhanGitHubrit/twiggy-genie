import type {DatabaseSync} from 'node:sqlite';
import {catalog,CommerceError,context,groupRows} from './catalog.ts';
import {readProfile} from './profiles.ts';
import {summarize} from './cart.ts';
import {consent,digest,place,preview,secret,track} from './orders.ts';

function unavailable():never {
  throw new CommerceError('Invitation expired, revoked or invalid',404);
}

export function createGroup(db:DatabaseSync,user:number,now:number,maxEta?:number) {
  const id=Number(db.prepare('INSERT INTO group_orders(host,max_eta) VALUES (?,?)').run(user,maxEta??null).lastInsertRowid);
  db.prepare('INSERT INTO group_members VALUES (?,?,1)').run(id,user);
  return group(db,user,id,now).invite(true);
}

export function joinGroup(db:DatabaseSync,user:number,now:number,token:string) {
  const row=db.prepare('SELECT id FROM group_orders WHERE invite_hash=? AND expires>? AND order_id IS NULL')
    .get(digest(token),now);
  if (!row) unavailable();
  const id=Number(row.id);
  const added=db.prepare(`INSERT INTO group_members SELECT ?,?,COUNT(*)+1 FROM group_members
    WHERE group_id=? ON CONFLICT(group_id,user_id) DO NOTHING`).run(id,user,id);
  if (added.changes) db.prepare('UPDATE group_orders SET version=version+1 WHERE id=?').run(id);
  return group(db,user,id,now).view();
}

// Each request runs inside one immediate transaction. Only projections from view()
// and the public catalog leave here, never the composite profile or private binding.
export function group(db:DatabaseSync,user:number,id:number,now:number) {
  const membership=db.prepare(`SELECT g.*,m.seat FROM group_orders g JOIN group_members m ON m.group_id=g.id
    WHERE g.id=? AND m.user_id=?`).get(id,user);
  if (!membership) throw new CommerceError('Group not found',404);
  const row=membership;
  const host=Number(row.host),is_host=user===host;
  const max_eta=row.max_eta==null?undefined:Number(row.max_eta);
  const order=Number(row.order_id);
  const members=db.prepare('SELECT user_id,seat FROM group_members WHERE group_id=? ORDER BY seat').all(id);
  const profiles=members.map(m=>readProfile(db,Number(m.user_id)));
  const ctx=context(db,host);
  const rank={nonveg:0,eggetarian:1,veg:2,jain:3};
  for (const p of profiles) {
    if (rank[p.diet]>rank[ctx.customer.diet]) ctx.customer.diet=p.diet;
  }
  ctx.customer.allergens=[...new Set(profiles.flatMap(p=>p.allergens))];
  const limits={city:ctx.customer.city,max_eta};
  function authorize(hostOnly=true) {
    if (hostOnly&&!is_host) throw new CommerceError('Host only',403);
    if (order) throw new CommerceError('Group already checked out');
  }
  function current() {
    const version=Number(db.prepare('SELECT version FROM group_orders WHERE id=?').get(id)!.version);
    const cart=summarize(ctx,groupRows(ctx,id),version,limits);
    const lines=db.prepare(`SELECT seat,dish_id,quantity FROM contributions JOIN group_members USING(group_id,user_id)
      WHERE group_id=? ORDER BY seat,dish_id`).all(id);
    return {id,cart,lines,binding:[members,profiles,lines]};
  }
  function receipt({cart,lines}:ReturnType<typeof current>) {
    const items=lines.map(line=>{
      const item=cart.items.find(i=>i.dish.id===line.dish_id)!;
      return {...line,name:item.dish.name,restaurant:item.restaurant.name,price:item.dish.price,
        subtotal:item.dish.price_paise*Number(line.quantity)/100,blocked:!!item.blocked};
    });
    return {items,total:cart.total,eta_minutes:cart.eta_minutes,version:cart.version,
      error:cart.errors.length?'Cart exceeds the host budget or contains unavailable or restricted items. Remove blocked items or reduce quantities.':null};
  }
  function view() {
    const status=order?track(ctx,order,now).status:null;
    const cart:ReturnType<typeof receipt>=order?JSON.parse(String(row.receipt)):receipt(current());
    return {id,is_host,seat:row.seat,members:members.map(m=>m.seat),max_eta,status,
      ...(is_host?{order_id:order||null,invite_expires:row.expires}:{}),cart};
  }
  function invite(active:boolean) {
    authorize();
    const token=active?secret():null, expires=active?now+3600000:null;
    db.prepare('UPDATE group_orders SET invite_hash=?,expires=? WHERE id=?').run(token?digest(token):null,expires,id);
    return {id,token,expires};
  }
  function browse(q?:string) {
    authorize(false);
    const remaining=ctx.customer.budget-current().cart.total;
    if (remaining<=0) return [];
    const data=catalog(ctx,{...limits,q,max_price:Math.round(remaining*100)/100,limit:100});
    if (!data.restaurants) throw new CommerceError('Catalog unavailable');
    return data.restaurants.flatMap(r=>r.dishes.map(d=>({
      id:d.id,name:d.name,restaurant:r.name,price:d.price,eta_minutes:d.eta_minutes
    })));
  }
  function edit(dish:string,quantity:number) {
    authorize(false);
    if (!quantity) {
      if (!db.prepare('DELETE FROM contributions WHERE group_id=? AND user_id=? AND dish_id=?')
        .run(id,user,dish).changes) throw new CommerceError('Contribution not found',404);
    } else {
      if (!db.prepare('SELECT 1 FROM dishes WHERE id=?').get(dish)) throw new CommerceError('Dish not found',404);
      db.prepare(`INSERT INTO contributions VALUES (?,?,?,?) ON CONFLICT(group_id,user_id,dish_id)
        DO UPDATE SET quantity=excluded.quantity`).run(id,user,dish,quantity);
    }
    db.prepare('UPDATE group_orders SET version=version+1 WHERE id=?').run(id);
    const result=view();
    if (quantity && result.cart.error) throw new CommerceError(result.cart.error);
    return result;
  }
  function review() {
    authorize();
    const checkout=current();
    if (checkout.cart.errors.length) throw new CommerceError('Group cart no longer eligible');
    // The confirmation ledger references the host cart owner, never its contents.
    db.prepare('INSERT INTO carts(user_id) VALUES (?) ON CONFLICT DO NOTHING').run(host);
    db.prepare('DELETE FROM confirmations WHERE group_id=? AND used_at IS NULL').run(id);
    const {cart,...approval}=preview(ctx,now,checkout);
    return {...approval,group:view()};
  }
  function confirm(body:unknown) {
    authorize();
    const checkout=current();
    if (checkout.cart.errors.length) throw new CommerceError('Group cart no longer eligible');
    const result=place(ctx,consent.parse(body),now,checkout);
    if ('acknowledgement_id' in result) return result;
    const saved=db.prepare(`UPDATE group_orders SET order_id=?,receipt=?,invite_hash=NULL,expires=NULL
      WHERE id=? AND order_id IS NULL`).run(result.order_id,JSON.stringify(receipt(checkout)),id);
    if (!saved.changes) throw new CommerceError('Group already checked out');
    return {status:result.status,order_id:result.order_id};
  }
  function cancel() {
    if (!is_host) throw new CommerceError('Host only',403);
    if (!order) throw new CommerceError('No group order');
    track(ctx,order,now,true);
    return view();
  }
  return {view,invite,browse,edit,review,confirm,cancel};
}
