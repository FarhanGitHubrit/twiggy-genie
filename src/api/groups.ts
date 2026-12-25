import {Router} from 'express';
import type {DatabaseSync} from 'node:sqlite';
import {z} from 'zod';
import {transaction} from '../database/db.ts';
import {createGroup,group,joinGroup} from '../services/groups.ts';

const identifier=z.string().regex(/^[1-9]\d*$/).transform(Number).pipe(z.int().positive());
const empty=z.strictObject({});
const item=z.strictObject({dish_id:z.string().min(1).max(100),quantity:z.int().nonnegative()});
export function groups(db:DatabaseSync,clock:()=>number) {
  const router=Router();
  router.get('/',(_req,res)=>{
    res.json(db.prepare('SELECT group_id FROM group_members WHERE user_id=? ORDER BY group_id DESC').all(res.locals.user));
  });
  router.post('/',(req,res)=>{
    const {max_eta}=z.strictObject({max_eta:z.int().positive().optional()}).parse(req.body);
    res.status(201).json(transaction(db,()=>createGroup(db,res.locals.user,clock(),max_eta)));
  });
  router.post('/join',(req,res)=>{
    const {token}=z.strictObject({token:z.string().regex(/^[\w-]{43}$/)}).parse(req.body);
    res.json(transaction(db,()=>joinGroup(db,res.locals.user,clock(),token)));
  });
  router.get('/:id',(req,res)=>{
    res.json(transaction(db,()=>group(db,res.locals.user,identifier.parse(req.params.id),clock()).view()));
  });
  router.get('/:id/dishes',(req,res)=>{
    const {q}=z.strictObject({q:z.string().trim().min(1).max(120).optional()}).parse(req.query);
    res.json(transaction(db,()=>group(db,res.locals.user,identifier.parse(req.params.id),clock()).browse(q)));
  });
  router.post('/:id/:action',(req,res,next)=>{
    const {action}=req.params;
    if (!['items','invite','revoke','preview','place','cancel'].includes(action)) return next();
    const result=transaction(db,()=>{
      const g=group(db,res.locals.user,identifier.parse(req.params.id),clock());
      if (action==='items') {
        const input=item.parse(req.body);
        return g.edit(input.dish_id,input.quantity);
      }
      if (action==='place') return g.confirm(req.body);
      empty.parse(req.body);
      if (action==='preview') return g.review();
      if (action==='cancel') return g.cancel();
      return g.invite(action==='invite');
    });
    if (action==='place' && 'status' in result) res.status(result.status==='RECONFIRM_REQUIRED'?202:201);
    res.json(result);
  });
  return router;
}
