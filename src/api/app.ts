import { groups } from './groups.ts';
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
import { authenticate, hashPassword, login, register } from '../services/auth.ts';
import { evaluation, paired, patch, present, profile, readProfile, updateProfile } from '../services/profiles.ts';

const credentials = z.strictObject({
  email: z.string().trim().toLowerCase().max(254).pipe(z.email()),
  password: z.string().min(8).max(128).refine(p => p.trim().length > 0)
});
const signup = credentials.extend(profile.shape).refine(paired);

export function createApp(db: DatabaseSync, clock:()=>number = Date.now, model:Model = gemini) {
  const app = express();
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

  app.post('/api/auth/signup', async (req,res) => {
    const {email,password,...data} = signup.parse(req.body);
    const result = register(db,data,{email,hash:await hashPassword(password)});
    if (!result) return res.status(409).json({error:'Email unavailable'});
    res.status(201).json(result);
  });
  app.post('/api/auth/login', async (req,res) => {
    const {email,password} = credentials.parse(req.body);
    const result = await login(db,email,password);
    if (!result) return res.status(401).json({error:'Invalid credentials'});
    res.json(result);
  });
  app.post('/api/eval/token', (req,res) => {
    const data = evaluation.parse(req.body);
    res.json(register(db,data));
  });

  app.use(['/api/groups','/api/chat','/api/profile','/api/restaurants','/api/cart','/api/orders'], (req,res,next) => {
    const user = authenticate(db,req.get('Authorization'));
    if (!user) return res.status(401).json({error:'Unauthorized'});
    res.locals.user = user;
    next();
  });
  app.get('/api/profile', (_req,res) => {
    res.json(present(db,readProfile(db,res.locals.user)));
  });
  app.patch('/api/profile', (req,res) => {
    const changes = patch.parse(req.body);
    res.json(transaction(db,() => updateProfile(db,res.locals.user,changes)));
  });

  app.post('/api/chat',chat(db,clock,model));
  app.use('/api/groups',groups(db,clock));
  app.get('/api/orders/:id/events',liveOrders(db,clock));
  app.use('/api',commerce(db,clock));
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



