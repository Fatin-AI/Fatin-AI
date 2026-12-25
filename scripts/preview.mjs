import http from 'node:http';
import {readFile,stat} from 'node:fs/promises';
import path from 'node:path';
import handler from '../api/analyze.js';
const root=path.resolve('dist'),port=Number(process.env.PORT)||4173;
const mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.mjs':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.woff2':'font/woff2','.wasm':'application/wasm','.gz':'application/octet-stream','.json':'application/json','.bcmap':'application/octet-stream','.pfb':'application/octet-stream','.ttf':'font/ttf'};
const headers=JSON.parse(await readFile('vercel.json','utf8')).headers[0].headers;
http.createServer(async(req,res)=>{
 for(const h of headers)res.setHeader(h.key,h.value);
 const u=new URL(req.url,'http://localhost');
 if(u.pathname==='/api/analyze'){
  if(req.method==='POST'){let n=0,parts=[];for await(const p of req){n+=p.length;if(n>140000){res.writeHead(413);return res.end('Too large');}parts.push(p);}req.body=Buffer.concat(parts);}
  return handler(req,res);
 }
 try{let f=path.resolve(root,'.'+decodeURIComponent(u.pathname));if(f!==root&&!f.startsWith(root+path.sep)){res.writeHead(403);return res.end();}
  if((await stat(f)).isDirectory())f=path.join(f,'index.html');
  res.writeHead(200,{'Content-Type':mime[path.extname(f)]||'application/octet-stream'});res.end(await readFile(f));
 }catch{res.writeHead(404,{'Content-Type':'text/plain; charset=utf-8'});res.end('Not found');}
}).listen(port,'0.0.0.0',()=>console.log('Fatin preview listening on '+port));
