import type { DatabaseSync } from 'node:sqlite';
import { transaction } from '../database/db.ts';
import { label, privateInput } from '../agent/guards.ts';

export function chatTitle(text:string){
  const clean=text.replace(/[\p{Cc}\p{Cf}]+/gu,' ').replace(/\s+/g,' ').trim();
  const topic=clean.replace(/^(?:please )?(?:find|show|suggest|recommend|search for|look for|get)(?: me)?\s+(?:(?:a|an|some)\s+)?/i,'')
    .replace(/,\s*(?:no|without|exclude|avoid)\b.*$/i,'').replace(/[.!?]+$/,'')
    .replace(/\b(snack|dessert)\b/gi,'$1s').trim();
  const title=topic && topic!==clean ? topic.charAt(0).toUpperCase()+topic.slice(1) : clean;
  return Array.from(title||'Conversation').slice(0,80).join('');
}

// Old transcripts have only text. Resolve recognized references without inventing historical prices.
export function archive(db:DatabaseSync,user:number,id:string){
  const lookup=db.prepare('SELECT name FROM dishes WHERE id=?');
  return db.prepare('SELECT role,body FROM chat_messages WHERE user_id=? AND conversation_id=? ORDER BY id')
    .all(user,id).map(row=>{
      if(row.role!=='assistant')return row;
      const ids=new Set(String(row.body).toUpperCase().match(/\bD\d{4,}\b/g));
      const dishes=[];
      for(const dish_id of ids){
        const dish=lookup.get(dish_id);
        if(dish)dishes.push({dish_id,name:label(String(dish.name))});
      }
      return dishes.length?{...row,dishes}:row;
    });
}

// History has no executable events, MCP arguments, model context or approval state.
export function record(db:DatabaseSync,user:number,id:string,now:number,message:string,reply:string){
  const display=(text:string)=>privateInput(text)||/\b(password|passcode|secret|token|confirmation_id|acknowledgement_id|api[ _-]?key|cookie|otp)\b/i.test(text)
    ? '[Private text omitted]' : text.slice(0,6000);
  const question=display(message);
  transaction(db,()=>{
    db.prepare(`INSERT INTO conversations VALUES(?,?,?,?)
      ON CONFLICT(user_id,id) DO UPDATE SET updated_at=excluded.updated_at`)
      .run(user,id,chatTitle(question),now);
    const insert=db.prepare('INSERT INTO chat_messages(user_id,conversation_id,role,body) VALUES(?,?,?,?)');
    insert.run(user,id,'user',question);
    if(reply)insert.run(user,id,'assistant',display(reply));
  });
}
