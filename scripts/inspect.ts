// Run with npm exec as documented. Only the read-only list and search checks are exposed.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const method = process.argv[2];
if (method !== 'list' && method !== 'search') throw new Error('Choose list or search');
const bin = execFileSync('where.exe',['inspector'],{encoding:'utf8'}).split(/\r?\n/)[0];
const root = resolve(dirname(bin),'..','@modelcontextprotocol','inspector');
const pkg = JSON.parse(readFileSync(resolve(root,'package.json'),'utf8'));
if (pkg.name !== '@modelcontextprotocol/inspector' || pkg.version !== '2.13.0')
  throw new Error('Use the pinned Inspector command in README.md');
const launcher = resolve(root,pkg.bin.inspector);
const response = await fetch('http://localhost:3000/api/eval/token',{
  method:'POST',redirect:'error',headers:{'Content-Type':'application/json'},
  body:JSON.stringify({diet:'veg',allergens:['peanut'],city:'Pune',budget:500})
});
if (!response.ok) throw new Error('Local evaluator request failed');
const {token} = await response.json();
if (typeof token !== 'string' || !token) throw new Error('Missing evaluator token');

// Invoke the package's CLI entry point in-process so no credential enters the shell or npm log.
process.argv = [process.execPath,launcher,'--cli','http://localhost:3000/mcp','--transport','http',
  '--header','Authorization: Bearer '+token,'--method',method==='list'?'tools/list':'tools/call'];
if (method==='search') process.argv.push('--tool-name','search_restaurants',
  '--tool-args-json',JSON.stringify({city:'Pune',max_price:500,limit:1}));
await import(pathToFileURL(launcher).href);
