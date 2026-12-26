import { randomInt } from 'node:crypto';
import type { RequestHandler } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import { connect, Rejected, type Bridge } from '../agent/bridge.ts';
import { transaction } from '../database/db.ts';
import { context, limits } from '../services/catalog.ts';
import { summary, selected } from '../services/cart.ts';
import { clear, remember } from '../services/drafts.ts';
import { privateInput, stated } from '../agent/guards.ts';
import { turn, type Conversation } from '../agent/turn.ts';
import type { Model } from '../agent/model.ts';
import { digest } from '../services/orders.ts';
import { preferences } from '../services/preferences.ts';
import { readProfile } from '../services/profiles.ts';

const input=z.strictObject({
  conversation_id:z.uuid(),message:z.string().trim().min(1).max(1200),
  reply_to:z.int().positive().optional()
});

export function chat(db:DatabaseSync,clock:()=>number,model:Model,sessions:Map<string,Conversation>):RequestHandler {
  const busy=new Map<number,{key:string,controller:AbortController}>();
  return async(req,res)=>{
    const user=Number(res.locals.user);
    if(req.path==='/api/chat/reset'){
      const {conversation_id}=input.pick({conversation_id:true}).parse(req.body);
      const key=user+'/'+conversation_id;
      const active=busy.get(user);
      if(active?.key===key){
        active.controller.abort();
        busy.delete(user);
      }
      const pending=sessions.get(key)?.pending;
      if(pending)db.prepare('DELETE FROM confirmations WHERE user_id=? AND id_hash=? AND group_id IS NULL AND used_at IS NULL')
        .run(user,digest(pending.id));
      if(res.locals.browser)transaction(db,()=>{
        const ctx=context(db,user,true);
        if(!summary(ctx).items.length)clear(ctx);
      });
      sessions.delete(key);
      return res.json({ok:true});
    }
    if (busy.has(user)) return res.status(409).json({error:'A turn is already running'});
    const {conversation_id,message,reply_to}=input.parse(req.body);
    const key=user+'/'+conversation_id;
    const now=clock();
    for (const [id,value] of sessions) if (now-value.touched>30*60_000) sessions.delete(id);
    const state:Conversation=sessions.get(key)??{history:[],turn:randomInt(1,2**40),touched:now,rules:{}};
    sessions.delete(key);
    state.touched=now;
    sessions.set(key,state);
    if (sessions.size>500) sessions.delete(sessions.keys().next().value!);
    const disconnected=new AbortController();
    busy.set(user,{key,controller:disconnected});
    const signal=AbortSignal.any([disconnected.signal,AbortSignal.timeout(60000)]);
    res.once('close',()=>{
      if (!res.writableFinished) {
        disconnected.abort();
        state.pending=undefined;
      }
    });
    res.set({'Content-Type':'application/x-ndjson; charset=utf-8','X-Accel-Buffering':'no','Cache-Control':'no-store, no-transform'});
    res.flushHeaders();
    const send=(event:Record<string,unknown>)=>{
      if (event.type==='display_dishes' && req.get('X-Twiggy-Client')!=='browser')return;
      if (!res.destroyed && !res.writableEnded) res.write(JSON.stringify(event)+'\n');
    };
    let bridge:Bridge|undefined;
    try {
      const profile=readProfile(db,user);
      if (privateInput(message,profile.address) || privateInput(message,profile.landmark) ||
          (profile.flat && message.toLowerCase().split(/[,\s.!?]+/).includes(profile.flat.toLowerCase())))
        throw new Rejected('PRIVATE','Keep addresses in your profile and leave credentials out of chat.');
      const browser=!!res.locals.browser;
      let needsBudget=false;
      if(browser){
        state.rules={};
        const rules=limits.safeParse(stated(message));
        if(!rules.success)throw new Rejected('VALIDATION','Choose a positive order limit with up to two decimal places.');
        needsBudget=transaction(db,()=>{
          const ctx=context(db,user,true);
          remember(ctx,rules.data);
          return selected(ctx)===null;
        });
      }
      const host=req.socket.localAddress==='::1'?'[::1]':'127.0.0.1';
      const origin=process.env.MCP_PUBLIC_ORIGIN||'http://'+host+':'+req.socket.localPort;
      bridge=await connect(new URL('/mcp',origin),res.locals.authorization,signal,send);
      await turn(state,message,reply_to,bridge,model,signal,clock,send,profile.city,profile.diet,()=>preferences(db,user),browser,needsBudget);
    } catch(error) {
      state.pending=undefined;
      const reason=error instanceof Rejected ? error :
        signal.aborted ? new Rejected('TIMEOUT','The chat time limit was reached. Check your cart or track by order number before retrying.') :
        !bridge ? new Rejected('MCP_CONNECT','Cannot connect to the ordering service. Sign in again or check the MCP endpoint.') :
        new Rejected('CHAT_ERROR','Chat could not finish this turn. Check your cart or track by order number before repeating an action.');
      send({type:'error',code:reason.code,message:reason.message});
    } finally {
      await bridge?.close().catch(()=>{});
      if(busy.get(user)?.controller===disconnected)busy.delete(user);
      send({type:'done'});
      res.end();
    }
  };
}

