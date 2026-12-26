import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { AjvJsonSchemaValidator } from '@modelcontextprotocol/sdk/validation/ajv';
import { CallToolResultSchema } from '@modelcontextprotocol/sdk/types.js';
import type { z } from 'zod';
import * as s from '../mcp/schemas.ts';

const schemas={
  search_restaurants:s.searchOutput,get_menu:s.menuOutput,add_to_cart:s.cart,view_cart:s.cart,
  preview_order:s.previewOutput,place_order:s.placement,track_order:s.order,cancel_order:s.order
};
export type Tool=keyof typeof schemas;
export type Cart=z.output<typeof s.cart>;
export type Emit=(event:Record<string,unknown>)=>void;
export const invalidFilters='I could not validate the search filters. Please restate the dish or cuisine and your limits.';
export class Rejected extends Error {
  code:string;
  constructor(code:string,message:string){super(message);this.code=code;}
}

export async function connect(url:URL,authorization:string,signal:AbortSignal,emit:Emit) {
  const client=new Client({name:'twiggy-genie-chat',version:'1.0.0'});
  const transport=new StreamableHTTPClientTransport(url,{
    requestInit:{headers:{Authorization:authorization},redirect:'error'},
    fetch:(input,init)=>fetch(input,{...init,redirect:'error',signal:AbortSignal.any(
      [signal,AbortSignal.timeout(8000),...(init?.signal?[init.signal]:[])])})
  });
  try {
    await client.connect(transport);
    const {tools}=await client.listTools(undefined,{signal,timeout:8000});
    if (tools.length!==8 || !Object.keys(schemas).every(name=>tools.some(t=>t.name===name&&t.outputSchema)))
      throw new Error('Unexpected tool registry');
    const validator=new AjvJsonSchemaValidator();
    const checks=new Map(tools.map(t=>[t.name,validator.getValidator(t.inputSchema)]));
    const functions=tools.filter(t=>t.name!=='place_order').map(t=>{
      const {$schema,...parametersJsonSchema}=t.inputSchema;
      return {name:t.name,description:t.description,parametersJsonSchema};
    });
    async function call<K extends Tool>(name:K,args:Record<string,unknown>={}):Promise<z.output<typeof schemas[K]>> {
      signal.throwIfAborted();
      const searching=name==='search_restaurants'||name==='get_menu';
      if (!checks.get(name)?.(args).valid) throw new Rejected('VALIDATION',
        searching?invalidFilters:name==='track_order'?'Use a positive whole order number.':'Check the requested items and quantities.');
      emit({type:'tool_start',name});
      const response=CallToolResultSchema.parse(await client.callTool({name,arguments:args},undefined,{signal,timeout:8000})
        .catch((error:unknown)=>{
          if (signal.aborted) throw error;
          const timedOut=error instanceof Error && (error.name==='TimeoutError' || ('code' in error && error.code===-32001));
          throw new Rejected(timedOut?'MCP_TIMEOUT':'MCP_CALL',
            (timedOut?'Ordering service timed out':'Ordering service failed')+' during '+name+
            (name==='track_order'?'. Check your connection and try tracking again.':'. Check current state before repeating an action.'));
        }));
      const body=response.structuredContent;
      if (response.isError || body?.ok!==true) {
        const {error}=s.failure.parse(body);
        emit({type:'tool_result',name,ok:false,summary:error.code});
        throw new Rejected(error.code,searching&&error.code==='VALIDATION'?invalidFilters:error.message);
      }
      const data=schemas[name].parse(body.data);
      const summary='restaurants' in data ? data.total+' restaurants' :
        'dishes' in data ? data.total+' eligible dishes' : 'status' in data ? data.status :
        'cart' in data ? 'Preview ready' : data.items.length+' cart lines';
      emit({type:'tool_result',name,ok:true,summary});
      return data as z.output<typeof schemas[K]>;
    }
    return {call,functions,close:()=>client.close()};
  } catch(error) {
    await client.close().catch(()=>{});
    throw error;
  }
}
export type Bridge=Awaited<ReturnType<typeof connect>>;

