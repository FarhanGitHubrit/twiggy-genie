import { Router } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import { transaction } from '../database/db.ts';
import { CommerceError, catalog, context, filters, type Context } from '../services/catalog.ts';
import { edit, editSchema, summary } from '../services/cart.ts';
import { toPaise } from '../services/profiles.ts';
import { consent, place, preview, track } from '../services/orders.ts';

const empty = z.strictObject({});
const orderId = z.string().regex(/^[1-9]\d*$/).transform(Number).pipe(z.int().positive());

export function commerce(db: DatabaseSync, clock:()=>number) {
  const router = Router();
  function write<T>(user:number, action:(ctx:Context,now:number)=>T) {
    return transaction(db,()=>action(context(db,user),clock()));
  }
  router.get('/restaurants',(req,res)=>{
    res.json(catalog(context(db,res.locals.user),filters.parse(req.query)));
  });
  router.get('/restaurants/:id/menu',(req,res)=>{
    res.json(catalog(context(db,res.locals.user),filters.parse(req.query),req.params.id));
  });
  router.get('/cart',(_req,res)=>res.json(summary(context(db,res.locals.user))));
  router.get('/cart/dishes',(req,res)=>{
    const {q,page=1}=filters.pick({q:true,page:true}).parse(req.query);
    const ctx=context(db,res.locals.user);
    const cart=summary(ctx);
    const remaining=toPaise(cart.budget)-cart.total_paise;
    const city=ctx.customer.city;
    const conflict=(cart.constraints.city && cart.constraints.city!==city) ||
      cart.items.some(i=>i.restaurant.city!==city);
    const matches=cart.errors.length || conflict ? [] :
      catalog(ctx,{...cart.constraints,city,q,limit:Number.MAX_SAFE_INTEGER}).restaurants!
        .flatMap(r=>r.dishes.map(dish=>({restaurant:r.name,dish})));
    const eligible=matches.filter(({dish})=>dish.price_paise<=remaining);
    const reason=cart.errors.length?'blocked':conflict?'city':!matches.length?'unavailable':
      !eligible.length?'budget':null;
    res.json({city,remaining:remaining/100,reason,total:eligible.length,
      items:eligible.slice((page-1)*12,page*12)});
  });
  router.post('/cart/items',(req,res)=>{
    const data = editSchema.parse(req.body);
    res.json(write(res.locals.user,ctx=>{
      const expected=req.get('If-Match');
      if(expected!==undefined && expected!=='"'+summary(ctx).version+'"')
        throw new CommerceError('Cart changed. Check the updated quantities.',412);
      const updated=edit(ctx,data);
      if(data.quantity && updated.items.some(i=>i.restaurant.city!==ctx.customer.city))
        throw new CommerceError('Outside delivery city');
      return updated;
    }));
  });
  router.post('/orders/preview',(req,res)=>{
    empty.parse(req.body??{});
    res.json(write(res.locals.user,preview));
  });
  router.post('/orders/place',(req,res)=>{
    const data = consent.parse(req.body);
    const result = write(res.locals.user,(ctx,now)=>place(ctx,data,now));
    res.status(result.status==='RECONFIRM_REQUIRED'?202:201).json(result);
  });
  router.get('/orders/:id',(req,res)=>{
    const id = orderId.parse(req.params.id);
    res.json(write(res.locals.user,(ctx,now)=>track(ctx,id,now)));
  });
  router.post('/orders/:id/cancel',(req,res)=>{
    empty.parse(req.body??{});
    const id = orderId.parse(req.params.id);
    res.json(write(res.locals.user,(ctx,now)=>track(ctx,id,now,true)));
  });
  return router;
}
