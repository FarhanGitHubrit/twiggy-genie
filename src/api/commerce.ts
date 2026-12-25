import { Router } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import { transaction } from '../database/db.ts';
import { catalog, context, filters, type Context } from '../services/catalog.ts';
import { edit, editSchema, summary } from '../services/cart.ts';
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
  router.post('/cart/items',(req,res)=>{
    const data = editSchema.parse(req.body);
    res.json(write(res.locals.user,ctx=>edit(ctx,data)));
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
