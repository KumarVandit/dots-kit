import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PreparedCache,appearanceKey,identitySlot,identifyAssembly} from '../public/dots-kit/renderer/prepared-cache.mjs';
import {AssemblyCompactor,readAssembly} from '../public/dots-kit/renderer/assembly-storage.mjs';
import {PreparationQueue} from '../public/dots-kit/renderer/preparation-queue.mjs';

function packet(key){
  const bytes=new Uint8Array(120),view=new DataView(bytes.buffer);view.setUint32(0,3,true);view.setUint32(8,key.length,true);
  bytes.set(new TextEncoder().encode(key),12);return bytes;
}
async function until(predicate){for(let n=0;n<100&&!predicate();n++)await new Promise(resolve=>setImmediate(resolve));assert.ok(predicate());}

test('the real cache broker returns a cached choice while a CPU fit is still unresolved',async()=>{
  const messages=[],fits=[],self={};
  class AssemblyCompiler{
    ready=Promise.resolve();compile(data){this.active=true;return new Promise(resolve=>fits.push({data,resolve:result=>{this.active=false;resolve(result);}}));}foreground(){}dispose(){}
  }
  const source=(await readFile(new URL('../public/dots-kit/renderer/preparation-worker.mjs',import.meta.url),'utf8')).replace(/^import .*;\n/gm,'');
  const run=new Function('PreparedCache','appearanceKey','identitySlot','identifyAssembly','AssemblyCompactor','readAssembly','PreparationQueue','AssemblyCompiler','self','postMessage',source+'\nreturn {cache,compactor,receive:self.onmessage};');
  const broker=run(PreparedCache,appearanceKey,identitySlot,identifyAssembly,AssemblyCompactor,readAssembly,PreparationQueue,AssemblyCompiler,self,message=>messages.push(message));
  await broker.receive({data:{type:'initialize',base:'https://example.test/'}});
  const base={quality:1,activities:false,readyOnly:false};
  const cached={...base,appearance:Uint8Array.of(1)};const bytes=packet('p'.repeat(64));
  broker.cache.put(appearanceKey(cached),bytes,2,12);
  await broker.receive({data:{...base,type:'prefetch',id:'background',appearance:Uint8Array.of(2),category:4}});
  await until(()=>fits.length===1);
  await broker.compactor.run();assert.equal(Boolean(broker.compactor.busy),false,'background compression does not compete with a CPU fit');
  await broker.receive({data:{...cached,type:'prepare',id:9,key:'k'.repeat(72)}});
  const reply=messages.find(message=>message.id===9);
  assert.ok(reply);assert.equal(reply.hit,true);assert.equal(reply.milliseconds,0);assert.equal(fits.length,1);
  assert.equal(messages.some(message=>message.id==='background'),false,'the expensive background fit is still running');
  assert.equal(new TextDecoder().decode(reply.bytes.subarray(12,84)),'k'.repeat(72));
  assert.deepEqual(broker.cache.get(appearanceKey(cached)),bytes,'returning another identity preserves shared cache bytes');
  fits[0].resolve({bytes:packet(fits[0].data.key),milliseconds:20});await until(()=>messages.some(message=>message.id==='background'));
  await broker.receive({data:{type:'dispose'}});
});
