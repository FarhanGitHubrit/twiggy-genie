import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { transaction } from '../database/db.ts';
import { saveProfile } from './profiles.ts';

function derive(password: string, salt: string) {
  return new Promise<Buffer>((resolve,reject) => {
    scrypt(password,salt,64,{N:32768,r:8,p:3,maxmem:64*1024*1024},
      (error,key) => error ? reject(error) : resolve(key));
  });
}

export async function hashPassword(password: string) {
  const salt = randomBytes(16).toString('hex');
  return salt + ':' + (await derive(password,salt)).toString('hex');
}

function digest(token: string) {
  return createHash('sha256').update(token).digest('hex');
}

export function markBrowser(db:DatabaseSync,token:string){
  db.prepare('UPDATE sessions SET browser=1 WHERE token_hash=? AND browser=0').run(digest(token));
}

export function browserSession(db:DatabaseSync,header:string){
  return db.prepare('SELECT browser FROM sessions WHERE token_hash=?').get(digest(header.slice(7)))?.browser===1;
}

export function revoke(db:DatabaseSync,token:string) {
  db.prepare('DELETE FROM sessions WHERE token_hash=?').run(digest(token));
}

function issue(db: DatabaseSync, user: number) {
  const token = randomBytes(32).toString('base64url');
  db.prepare('INSERT INTO sessions(token_hash,user_id,expires_at) VALUES (?,?,?)')
    .run(digest(token),user,Date.now()+24*60*60*1000);
  return {token};
}

export function authenticate(db: DatabaseSync, header?: string) {
  const match = /^Bearer ([a-z0-9_-]{43})$/i.exec(header ?? '');
  if (!match) return;
  const row = db.prepare('SELECT user_id FROM sessions WHERE token_hash=? AND expires_at>?')
    .get(digest(match[1]),Date.now());
  if (row) return Number(row.user_id);
}

export function register(db: DatabaseSync, profile: Parameters<typeof saveProfile>[2],
                         credentials?: {email:string, hash:string}) {
  return transaction(db, () => {
    const row = db.prepare(`INSERT INTO users(email,password_hash) VALUES (?,?)
      ON CONFLICT(email) DO NOTHING RETURNING id`)
      .get(credentials?.email ?? null,credentials?.hash ?? null);
    if (!row) return;
    const user = Number(row.id);
    saveProfile(db,user,profile);
    return issue(db,user);
  });
}

export async function login(db: DatabaseSync, email: string, password: string) {
  const row = db.prepare('SELECT id,password_hash FROM users WHERE email=?').get(email);
  const [salt,hash] = String(row?.password_hash ?? '00000000000000000000000000000000:').split(':');
  const key = await derive(password,salt);
  if (row && timingSafeEqual(key,Buffer.from(hash,'hex'))) return issue(db,Number(row.id));
}
