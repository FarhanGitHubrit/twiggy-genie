import type { RequestHandler } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { authenticate, browserSession } from '../services/auth.ts';
import { createMcpServer } from './tools.ts';

export function mcpHttp(db:DatabaseSync,clock:()=>number,publicOrigin=process.env.MCP_PUBLIC_ORIGIN):RequestHandler {
  const external = publicOrigin ? new URL(publicOrigin) : undefined;
  if (external && (external.protocol!=='https:' || external.origin!==publicOrigin))
    throw new Error('MCP_PUBLIC_ORIGIN must be an HTTPS origin without a trailing slash');

  return async (req,res) => {
    res.set('Cache-Control','no-store');
    const user = authenticate(db,req.get('Authorization'));
    if (!user) {
      res.set('WWW-Authenticate','Bearer realm="twiggy-genie"');
      return res.status(401).json({error:'Unauthorized'});
    }
    const host = req.get('Host')?.toLowerCase();
    const origin = req.get('Origin');
    const hosts = external ? [external.host] :
      ['localhost','127.0.0.1','[::1]'].map(h=>h+':'+req.socket.localPort);
    if (!host || !hosts.includes(host) || (origin!==undefined && origin!==(external?.origin??'http://'+host)))
      return res.status(403).json({error:'Untrusted host or origin'});
    if (req.method!=='POST') {
      res.set('Allow','POST');
      return res.sendStatus(405);
    }
    const server = createMcpServer(db,user,clock,browserSession(db,req.get('Authorization')!));
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator:undefined,enableJsonResponse:true,maxRequestBodySize:64*1024
    });
    res.once('close',()=>{void server.close().catch(()=>{});});
    try {
      await server.connect(transport);
      await transport.handleRequest(req,res);
    } catch {
      await server.close().catch(()=>{});
      if (!res.headersSent) res.status(500).json({error:'MCP request failed'});
      else res.end();
    }
  };
}

