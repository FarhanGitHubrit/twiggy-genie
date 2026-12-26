import type { DatabaseSync } from 'node:sqlite';
import { transaction } from '../database/db.ts';
import { privateInput } from '../agent/guards.ts';

// History has no executable events, MCP arguments, model context or approval state.
export function record(db:DatabaseSync,user:number,id:string,now:number,message:string,reply:string){
  const display=(text:string)=>privateInput(text)||/\b(password|passcode|secret|token|confirmation_id|acknowledgement_id|api[ _-]?key|cookie|otp)\b/i.test(text)
    ? '[Private text omitted]' : text.slice(0,6000);
  const question=display(message);
  transaction(db,()=>{
    db.prepare(`INSERT INTO conversations VALUES(?,?,?,?)
      ON CONFLICT(user_id,id) DO UPDATE SET updated_at=excluded.updated_at`)
      .run(user,id,question.slice(0,64),now);
    const insert=db.prepare('INSERT INTO chat_messages(user_id,conversation_id,role,body) VALUES(?,?,?,?)');
    insert.run(user,id,'user',question);
    if(reply)insert.run(user,id,'assistant',display(reply));
  });
}
