import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import type { Database } from '../../../packages/storage/src/database.ts';
import { openDatabase } from '../../../packages/storage/src/database.ts';
import { routeApi } from './router.ts';
import { json,sendError } from './http.ts';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

const assets: Record<string,[string,string]> = {
  '/':['index.html','text/html; charset=utf-8'],
  '/app.js':['app.js','text/javascript; charset=utf-8'],
  '/client.js':['client.js','text/javascript; charset=utf-8'],
  '/style.css':['style.css','text/css; charset=utf-8']
};
export function buildServer(db: Database) {
  return createServer(async(req,res)=>{
    try {
      const url=new URL(req.url??'/','http://localhost');
      if(url.pathname==='/api'||url.pathname.startsWith('/api/')) return await routeApi(db,req,res,url);
      const asset=assets[url.pathname];
      if(req.method==='GET'&&Object.hasOwn(assets,url.pathname)&&asset) {
        const body=await readFile(new URL('../../dashboard/src/'+asset[0],import.meta.url));
        res.writeHead(200,{'Content-Type':asset[1],'X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",'Cache-Control':'no-cache'});
        return res.end(body);
      }
      json(res,404,{error:{code:'NOT_FOUND',message:'Page not found'}});
    } catch(error) { sendError(res,error); }
  });
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href) {
  const db=openDatabase();
  const server=buildServer(db);
  const port=Number(process.env.PORT||4173);
  server.listen(port,'127.0.0.1',()=>console.log('FulfillOps listening at http://127.0.0.1:'+port));
  function stop(){server.close(()=>db.close());}
  process.on('SIGINT',stop);process.on('SIGTERM',stop);
}
