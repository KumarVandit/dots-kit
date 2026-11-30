import { defineConfig, type Plugin } from 'vite';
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
        {
          tag: 'script', injectTo: 'head-prepend',
          // Start the large downloads while React and the frame's module graph
          // load. Only preload the runtime this browser will actually use.
          children: `(()=>{const base=${JSON.stringify(engineBase)}+(crossOriginIsolated&&typeof SharedArrayBuffer!=='undefined'?'':'single-thread/');for(const ext of ['mjs','wasm','data']){const link=document.createElement('link');link.rel=ext==='mjs'?'modulepreload':'preload';if(ext!=='mjs')link.as='fetch';link.crossOrigin='anonymous';link.href=base+'orbit-characters.'+ext;document.head.append(link);}})();`,
        },
      ];
    },
    configureServer(server) {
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
