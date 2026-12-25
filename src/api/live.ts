import type { RequestHandler, Response } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import { authenticate } from '../services/auth.ts';
import { track } from '../services/orders.ts';
import { transaction } from '../database/db.ts';

export function liveOrders(db:DatabaseSync,clock:()=>number):RequestHandler {
  const active=new Map<number,Response>();
  return (req,res)=>{
    const user=Number(res.locals.user);
    const id=z.string().regex(/^[1-9]\d*$/).transform(Number).pipe(z.int().positive()).parse(req.params.id);
    const read=()=>transaction(db,()=>track({db,user},id,clock()));
    const initial=read(); // Ownership must succeed before replacing a stream or committing headers.
    active.get(user)?.end('event: replaced\ndata: {}\n\n');
    active.set(user,res);
    res.set({'Content-Type':'text/event-stream','Cache-Control':'no-store, no-transform','X-Accel-Buffering':'no'});
    let last=req.get('Last-Event-ID');
    let ticks=0;
    function emit({order_id,status,status_at,delivery_at}:ReturnType<typeof read>) {
      const key=order_id+'-'+status;
      if (last!==key) {
        last=key;
        res.write('id: '+key+'\nevent: status\ndata: '+JSON.stringify({order_id,status,status_at,delivery_at})+'\n\n');
      }
      if (status==='DELIVERED'||status==='CANCELLED') res.end();
    }
    const poll=setInterval(()=>{
      try {
        if (res.destroyed||res.writableEnded) return cleanup();
        if (authenticate(db,req.get('Authorization'))!==user) return res.end();
        emit(read());
        if (!res.writableEnded && ++ticks%15===0 && !res.write(': keepalive\n\n')) res.end();
      } catch { res.end(); }
    },1000);
    function cleanup() {
      clearInterval(poll);
      if (active.get(user)===res) active.delete(user);
    }
    res.once('close',cleanup);
    res.once('finish',cleanup);
    res.flushHeaders();
    emit(initial);
  };
}
