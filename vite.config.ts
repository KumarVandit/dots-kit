import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const runtimeDirectory = new URL('./public/dots-kit/runtime/', import.meta.url);
// The manifest pins every engine byte. A new bundle gets a fresh browser cache.
const runtimeVersion = createHash('sha256').update(readFileSync(new URL('bundle.json', runtimeDirectory))).digest('hex').slice(0, 16);
const engineBase = `/dots-kit/engine/${runtimeVersion}/`;
const isolationHeaders = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
};

/** The photo experiment and its model files are available only in opt-in dev.
 * Nothing here copies experiment assets into a production build. */
function localPhotoExperiment():Plugin {
  return {
    name:'local-photo-experiment',
    configureServer(server){
      if(server.config.mode!=='photo-experiment')return;
      const assets=new URL('./experiments/photo-dot/assets/',import.meta.url);
      const files=new Set(readdirSync(assets));
      let worker:Promise<Uint8Array>|undefined;
      server.watcher.on('change',()=>{worker=undefined;});
      server.middlewares.use('/photo-match',async(request,response)=>{
        try{
          for(const [name,value] of Object.entries(isolationHeaders))response.setHeader(name,value);
          const path=new URL(request.url??'/','http://localhost').pathname;
          if(request.method!=='GET'&&request.method!=='HEAD'){response.statusCode=405;response.end();return;}
          if(path==='/experiment-worker.js'){
            // Bundle a classic worker in dev, matching the tested WASM loader.
            worker??=import('esbuild').then(async({build})=>{
              const result=await build({entryPoints:[fileURLToPath(new URL('./experiments/photo-dot/photo-match.worker.ts',import.meta.url))],bundle:true,format:'iife',platform:'browser',target:'es2022',write:false});
              return result.outputFiles[0].contents;
            }).catch(error=>{worker=undefined;throw error;});
            const code=await worker;
            response.setHeader('Content-Type','text/javascript');response.setHeader('Cache-Control','no-store');response.end(request.method==='HEAD'?undefined:code);return;
          }
          const filename=path.startsWith('/v1/')?path.slice(4):'';
          if(!files.has(filename)){response.statusCode=404;response.end('Not found');return;}
          response.setHeader('Content-Type',filename.endsWith('.wasm')?'application/wasm':filename.endsWith('.js')?'text/javascript':filename.endsWith('.json')?'application/json':'application/octet-stream');
          response.setHeader('Cache-Control','public, max-age=3600');response.end(request.method==='HEAD'?undefined:await readFile(new URL(filename,assets)));
        }catch{response.statusCode=500;response.end('Photo experiment unavailable.');}
      });
    },
  };
}

function engineDelivery(): Plugin {
  return {
    name: 'dots-engine-delivery',
    transformIndexHtml() {
      return [
        { tag: 'meta', attrs: { name: 'dots-runtime', content: runtimeVersion }, injectTo: 'head-prepend' },
        { tag: 'link', attrs: { rel: 'modulepreload', href: '/dots-kit/renderer/frame.mjs', crossorigin: 'anonymous' }, injectTo: 'head-prepend' },
      ];
    },
    configureServer(server) {
      const env=loadEnv('development',process.cwd(),'');
      for(const key of ['BLOB_STORE_ID','VERCEL_OIDC_TOKEN','BLOB_READ_WRITE_TOKEN'])if(env[key])process.env[key]=env[key];
      server.middlewares.use('/api/community',async(request,response)=>{
        try{const {default:handler}=await import('./server/community.js');await handler(request,response);}catch{response.statusCode=503;response.end(JSON.stringify({error:'Community sharing is temporarily unavailable.'}));}
      });
      server.middlewares.use((request, _response, next) => {
        if (request.url?.startsWith(engineBase)) request.url = request.url.replace(engineBase, '/dots-kit/runtime/');
        next();
      });
    },
    generateBundle() {
      // Keep the SDK's stable asset URLs, and publish content-versioned engine
      // payloads for the hosted studio. Vendor files are copied byte-for-byte.
      for (const directory of ['', 'single-thread/']) {
        for (const filename of readdirSync(new URL(directory, runtimeDirectory))) {
          if (!/\.(mjs|wasm|data)$/.test(filename)) continue;
          this.emitFile({ type: 'asset', fileName: `${engineBase.slice(1)}${directory}${filename}`, source: readFileSync(fileURLToPath(new URL(directory + filename, runtimeDirectory))) });
        }
      }
    },
  };
}

export default defineConfig(({command,mode})=>({
  define:{__PHOTO_DOT_EXPERIMENT__:command==='serve'&&mode==='photo-experiment'},
  plugins: [react(), engineDelivery(),localPhotoExperiment()],
  server: { headers: isolationHeaders },
  preview: { headers: isolationHeaders },
}));
