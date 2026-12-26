import { groups } from './groups.ts';
import { createHmac } from 'node:crypto';
import type { Conversation } from '../agent/turn.ts';
import { chat } from './chat.ts';
import { gemini, type Model } from '../agent/model.ts';
import { mcpHttp } from '../mcp/http.ts';
import { liveOrders } from './live.ts';
import { commerce } from './commerce.ts';
import { CommerceError } from '../services/catalog.ts';
import express from 'express';
import type { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import { transaction } from '../database/db.ts';
import { authenticate, hashPassword, login, markBrowser, browserSession, register, revoke } from '../services/auth.ts';
import { evaluation, paired, patch, present, profile, readProfile, updateProfile } from '../services/profiles.ts';

const credentials = z.strictObject({
  email: z.string().trim().toLowerCase().max(254).pipe(z.email()),
  password: z.string().min(8).max(128).refine(p => p.trim().length > 0)
});
const signup = credentials.extend(profile.shape).refine(paired);
const cookieName='twiggy_session';
function cookieToken(req:express.Request) {
  return req.get('Cookie')?.match(/(?:^|;\s*)twiggy_session=([\w-]{43})(?:;|$)/)?.[1];
}

export function createApp(db: DatabaseSync, clock:()=>number = Date.now, model:Model = gemini) {
  const app = express();
  const publicOrigin=process.env.MCP_PUBLIC_ORIGIN;
  const options=(req:express.Request)=>({
    httpOnly:true,sameSite:'strict' as const,path:'/api',secure:req.secure||!!publicOrigin
  });
  function trusted(req:express.Request) {
    const expected=publicOrigin||req.protocol+'://'+req.get('Host');
    return req.get('Origin')===expected && req.get('X-Twiggy-Client')==='browser';
  }
  function browserLogin(req:express.Request,res:express.Response,token:string) {
    const previous=cookieToken(req);
    if(previous) revoke(db,previous);
    markBrowser(db,token);
    res.cookie(cookieName,token,options(req)).json({ok:true});
  }
  app.disable('x-powered-by');
  app.all('/mcp',mcpHttp(db,clock));
  app.get('/api/health', (_req, res) => {
    try {
      const row = db.prepare('SELECT sqlite_version() AS version').get();
      res.json({ status: 'ok', sqlite: row?.version });
    } catch {
      res.status(503).json({ status: 'unavailable' });
    }
  });

  app.use('/api', (_req,res,next) => {
    res.set('Cache-Control','no-store');
    next();
  },express.json({limit:'16kb'}));

  app.use('/api/session',(req,res,next)=>{
    if(!trusted(req)) return res.status(403).json({error:'Untrusted browser request'});
    res.locals.browser=true;
    next();
  });
  app.post('/api/session/logout',(req,res)=>{
    const token=cookieToken(req);
    if(token) revoke(db,token);
    res.clearCookie(cookieName,options(req)).json({ok:true});
  });
  app.post(['/api/auth/signup','/api/session/signup'], async (req,res) => {
    const {email,password,...data} = signup.parse(req.body);
    const result = register(db,data,{email,hash:await hashPassword(password)});
    if (!result) return res.status(409).json({error:'Email unavailable'});
    res.status(201);
    if(res.locals.browser) return browserLogin(req,res,result.token);
    res.json(result);
  });
  app.post(['/api/auth/login','/api/session/login'], async (req,res) => {
    const {email,password} = credentials.parse(req.body);
    const result = await login(db,email,password);
    if (!result) return res.status(401).json({error:'Invalid credentials'});
    if(res.locals.browser) return browserLogin(req,res,result.token);
    res.json(result);
  });
  app.post('/api/eval/token', (req,res) => {
    const data = evaluation.parse(req.body);
    res.json(register(db,data));
  });

  app.use(['/api/groups','/api/chat','/api/profile','/api/restaurants','/api/cart','/api/orders'], (req,res,next) => {
    const bearer=req.get('Authorization');
    const token=bearer===undefined?cookieToken(req):undefined;
    if(token && !['GET','HEAD'].includes(req.method) && !trusted(req))
      return res.status(403).json({error:'Untrusted browser request'});
    const authorization=token?'Bearer '+token:bearer;
    const user = authenticate(db,authorization);
    if(!user && token) res.clearCookie(cookieName,options(req));
    if (!user) return res.status(401).json({error:'Unauthorized'});
    // Pre-v5 cookies can belong only to accounts with credentials. Never upgrade an evaluator token.
    if(token && !browserSession(db,authorization!)){
      if(!db.prepare('SELECT 1 FROM users WHERE id=? AND email IS NOT NULL').get(user))
        return res.status(401).json({error:'Unauthorized'});
      markBrowser(db,token);
    }
    res.locals.browser=!!token;
    res.locals.user = user;
    res.locals.authorization = authorization;
    next();
  });
  app.get('/api/profile', (_req,res) => {
    res.json(present(db,readProfile(db,res.locals.user)));
  });
  // Scope a settings draft to both its login session and its original saved values.
  const revision=(res:express.Response,data:ReturnType<typeof readProfile>)=>
    '"'+createHmac('sha256',res.locals.authorization).update(JSON.stringify(data)).digest('hex')+'"';
  app.get('/api/profile/settings', (_req,res)=>{
    const saved=readProfile(db,res.locals.user);
    const email=db.prepare('SELECT email FROM users WHERE id=?').get(res.locals.user)!.email;
    res.json({email,profile:present(db,saved),revision:revision(res,saved)});
  });
  app.patch('/api/profile', (req,res) => {
    const changes = patch.parse(req.body);
    res.json(transaction(db,()=>{
      const expected=req.get('If-Match');
      if(expected!==undefined && expected!==revision(res,readProfile(db,res.locals.user)))
        throw new CommerceError('Settings changed. Cancel and reopen Profile to review the latest values.',412);
      // Device fixes in Profile are checked only at Save. No address geocoding.
      if(req.get('X-Twiggy-Client')==='browser' && changes.lat!=null && changes.lng!=null){
        const city=changes.city??readProfile(db,res.locals.user).city;
        const nearest=db.prepare(`SELECT city FROM restaurants GROUP BY city
          ORDER BY (avg(lat)-?)*(avg(lat)-?)+(avg(lng)-?)*(avg(lng)-?) LIMIT 1`)
          .get(changes.lat,changes.lat,changes.lng,changes.lng);
        if(nearest?.city!==city)
          throw new CommerceError('Location appears closer to another catalog city. Check the selected city or choose Use city only.',422);
      }
      return updateProfile(db,res.locals.user,changes);
    }));
  });

  const conversations=new Map<string,Conversation>();
  const handleChat=chat(db,clock,model,conversations);
  app.post(['/api/chat','/api/chat/reset'],handleChat);
  app.get(['/api/chat/history','/api/chat/history/:id'],handleChat);
  app.delete('/api/chat/history/:id',handleChat);
  app.use('/api/groups',groups(db,clock));
  app.get('/api/orders/:id/events',liveOrders(db,clock));
  app.use('/api',commerce(db,clock,conversations));
  app.use(express.static('public'));
  const errorHandler: express.ErrorRequestHandler = (error,_req,res,_next) => {
    if (error instanceof CommerceError) return res.status(error.status).json({error:error.message});
    if (error instanceof z.ZodError || error.type === 'entity.parse.failed') {
      return res.status(400).json({error:'Invalid request'});
    }
    if (error.status === 413) return res.status(413).json({error:'Request too large'});
    if (error.status === 415) return res.status(415).json({error:'Unsupported encoding'});
    res.status(500).json({error:'Internal error'});
  };
  app.use(errorHandler);
  return app;
}



