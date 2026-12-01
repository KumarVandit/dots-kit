import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const runtimeDirectory = new URL('./public/dots-kit/runtime/', import.meta.url);
// The manifest pins every engine byte. A new bundle gets a fresh browser cache.
const runtimeVersion = createHash('sha256').update(readFileSync(new URL('bundle.json', runtimeDirectory))).digest('hex').slice(0, 16);
const engineBase = `/dots-kit/engine/${runtimeVersion}/`;
const isolationHeaders = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
};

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

export default defineConfig({
  plugins: [react(), engineDelivery()],
  server: { headers: isolationHeaders },
  preview: { headers: isolationHeaders },
});
