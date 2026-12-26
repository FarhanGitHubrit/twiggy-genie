import { combine } from '../agent/guards.ts';
import type { Conversation } from '../agent/turn.ts';
import { Router, type Request } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import { transaction } from '../database/db.ts';
import { CommerceError, catalog, context, filters, type Context } from '../services/catalog.ts';
import { checked, edit, editSchema, summary } from '../services/cart.ts';
import { evaluation, toPaise } from '../services/profiles.ts';
import { consent, place, preview, track } from '../services/orders.ts';

const empty = z.strictObject({});
const orderId = z.string().regex(/^[1-9]\d*$/).transform(Number).pipe(z.int().positive());

const price=z.string().regex(/^\d+(?:\.\d{1,2})?$/).transform(Number);
const browseQuery=filters.pick({q:true,page:true}).extend({
  min:price.pipe(z.union([z.literal(0),evaluation.shape.budget])).optional(),
  max:price.pipe(evaluation.shape.budget).optional(),
  sort:z.enum(['recommended','cheap','expensive','fast']).default('recommended')
}).refine(({min,max})=>min===undefined || max===undefined || min<=max);

export function commerce(db: DatabaseSync, clock:()=>number, sessions:Map<string,Conversation>) {
  function conversation(req:Request,user:number){
    const state=sessions.get(user+'/'+req.get('X-Twiggy-Conversation'));
    return state && clock()-state.touched<=30*60_000 ? state : undefined;
  }
  function current(ctx:Context,req:Request){
    const rules=conversation(req,ctx.user)?.rules;
    return summary(ctx,saved=>rules?combine(saved,rules):saved);
  }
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
  router.get('/cart',(req,res)=>res.json(current(context(db,res.locals.user),req)));
  router.get('/cart/dishes',(req,res)=>{
    const {q,page=1,min=0,max,sort}=browseQuery.parse(req.query);
    const ctx=context(db,res.locals.user);
    const cart=current(ctx,req);
    const remaining=toPaise(cart.budget)-cart.total_paise;
    const city=ctx.customer.city;
    const conflict=(cart.constraints.city && cart.constraints.city!==city) ||
      cart.items.some(i=>i.restaurant.city!==city);
    let found=false;
    const matches=cart.errors.length || conflict ? [] :
      catalog(ctx,{...cart.constraints,city,q,limit:Number.MAX_SAFE_INTEGER},undefined,()=>{found=true;}).restaurants!
        .flatMap(r=>r.dishes.map(dish=>({restaurant:r.name,dish})));
    const lower=toPaise(min),upper=max===undefined?Infinity:toPaise(max);
    const ranged=matches.filter(({dish})=>dish.price_paise>=lower && dish.price_paise<=upper);
    const eligible=ranged.filter(({dish})=>dish.price_paise<=remaining);
    if(sort!=='recommended')eligible.sort(({dish:a},{dish:b})=>sort==='fast'?a.eta_minutes-b.eta_minutes:
      sort==='cheap'?a.price_paise-b.price_paise:b.price_paise-a.price_paise);
    const reason=cart.errors.length?'blocked':conflict?'city':q&&!found?'keyword':
      !matches.length?'unavailable':!ranged.length?'range':!eligible.length?'budget':null;
    res.json({city,budget:cart.budget,total_paise:cart.total_paise,remaining:remaining/100,reason,total:eligible.length,
      items:eligible.slice((page-1)*12,page*12)});
  });
  router.post('/cart/items',(req,res)=>{
    const data = editSchema.parse(req.body);
    const state=conversation(req,res.locals.user);
    const result=write(res.locals.user,ctx=>{
      const expected=req.get('If-Match');
      if(expected!==undefined && expected!=='"'+summary(ctx).version+'"')
        throw new CommerceError('Cart changed. Check the updated quantities.',412);
      if(state && data.quantity)
        data.constraints=combine(current(ctx,req).constraints,data.constraints??{});
      const updated=edit(ctx,data);
      if(data.quantity && updated.items.some(i=>i.restaurant.city!==ctx.customer.city))
        throw new CommerceError('Outside delivery city');
      return state?current(ctx,req):updated;
    });
    if(state)state.suggestion=undefined;
    res.json(result);
  });
  router.post('/orders/preview',(req,res)=>{
    empty.parse(req.body??{});
    res.json(write(res.locals.user,(ctx,now)=>{
      if(conversation(req,ctx.user))checked(ctx,current(ctx,req));
      return preview(ctx,now);
    }));
  });
  router.post('/orders/place',(req,res)=>{
    const data = consent.parse(req.body);
    const result = write(res.locals.user,(ctx,now)=>{
      if(conversation(req,ctx.user))checked(ctx,current(ctx,req));
      return place(ctx,data,now);
    });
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
