import http from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve,extname} from 'node:path';
const root=resolve(import.meta.dirname,'..');
const types={'.html':'text/html','.mjs':'text/javascript','.js':'text/javascript','.json':'application/json','.wasm':'application/wasm','.png':'image/png','.webp':'image/webp'};
http.createServer(async(req,res)=>{try{const path=decodeURIComponent(new URL(req.url,'http://localhost').pathname),file=resolve(root,path.startsWith('/dots-kit/')?'public'+path:path==='/'?'scripts/render-gallery.html':'.'+path);if(!file.startsWith(root+'/'))throw Error('Invalid path');const data=await readFile(file);res.setHeader('Content-Type',types[extname(file)]??'application/octet-stream');res.setHeader('Cross-Origin-Opener-Policy','same-origin');res.setHeader('Cross-Origin-Embedder-Policy','require-corp');res.end(data);}catch{res.statusCode=404;res.end('Not found');}}).listen(3432,'127.0.0.1',()=>console.log('Gallery asset renderer: http://127.0.0.1:3432/'));
