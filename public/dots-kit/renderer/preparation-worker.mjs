import {PreparedCache,appearanceKey,identitySlot,identifyAssembly} from './prepared-cache.mjs';
import {AssemblyCompactor,readAssembly} from './assembly-storage.mjs';
import {PreparationQueue} from './preparation-queue.mjs';
import {AssemblyCompiler} from './assembly-compiler.mjs';
let compiler,hits=0,compiled=0;
const cache=new PreparedCache(),versions=new Set(),modes=[];
const stats=()=>({hits,compiled,bytes:cache.bytes,entries:cache.entries.size,versions:[...versions],modes,packing:compactor.busy??false,fitWorkers:compiler?.generation??0});
function reply(data,result,bytes,hit){postMessage({type:'complete',id:data.id,error:result.error,cancelled:result.cancelled,milliseconds:result.milliseconds,bytes,hit,stats:stats()},bytes?[bytes.buffer]:[]);}
const queue=new PreparationQueue({run:prepare,reply});
const compactor=new AssemblyCompactor({cache,canRun:()=>!queue.paused&&!queue.foreground()&&!compiler?.active,onBusy:value=>queue.blockSpeculation(value)});
async function cachedReply(data){
  const identity=appearanceKey(data),cached=cache.get(identity),entry=cache.entries.get(identity);
  if(!cached)return false;
  if(data.type==='prefetch'){hits++;reply(data,{milliseconds:0},undefined,true);return true;}
  const bytes=identifyAssembly(await readAssembly(cached,entry.encoding),entry.slot,data.key);
  if(!bytes)return false;
  hits++;reply(data,{milliseconds:0},bytes,true);return true;
}
async function prepare(data){
  if(await cachedReply(data))return;
  const identity=appearanceKey(data);
  // Give each appearance, tier and mode a separate native compilation identity.
  const key=data.type==='prefetch'?Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(`dots-prefetch:${identity}`))),byte=>byte.toString(16).padStart(2,'0')).join(''):data.key;
  if(queue.stale(data)){reply(data,{cancelled:true});return;}
  if(data.type==='prefetch'&&queue.foreground()){queue.jobs.unshift(data);return;}
  const result=await compiler.compile({...data,key},identity);
  if(result.cancelled){reply(data,result);return;}
  if(result.bytes){compiled++;versions.add(new DataView(result.bytes.buffer,result.bytes.byteOffset,result.bytes.byteLength).getUint32(0,true));}
  if(result.bytes){
    const slot=identitySlot(result.bytes,key);
    if(slot>=0){
      const priority=data.category===5?3:[2,4].includes(data.category)?2:1;
      cache.put(identity,result.bytes,priority,slot,'raw');
      compactor.request();
    }
  }
  // Return the fit now. Cache compression never holds up the next selection.
  if(data.type==='prepare')reply(data,result,result.bytes?.slice(),false);
  if(data.type==='prefetch')reply(data,result,undefined,false);
}
self.onmessage=async({data})=>{
  try{
    if(data.type==='dispose'){compiler?.dispose();compactor.pause();queue.pause();self.close?.();return;}
    if(data.type==='initialize'){
      compiler=new AssemblyCompiler({base:data.base});await compiler.ready;
      postMessage({type:'ready'});return;
    }
    if(data.type==='begin-warm'){queue.cancelSpeculation();cache.begin();return;}
    if(data.type==='pause'){queue.pause();compactor.pause();return;}
    if(data.type==='resume'){queue.resume();compactor.request();return;}
    if(['prepare','prefetch'].includes(data.type)){
      if(data.type==='prepare'||data.intent){
        if(data.type==='prepare'){modes.push({activities:data.activities,readyOnly:data.readyOnly,quality:data.quality,keyLength:data.key?.length});if(modes.length>8)modes.shift();}
        // The cache broker remains responsive even while WASM is fitting.
        if(await cachedReply(data))return;
        compiler.foreground(appearanceKey(data));
      }
      queue.enqueue(data);
    }
  }catch(error){postMessage({type:data.type==='initialize'?'failed':'complete',id:data.id,error:error.message,milliseconds:0});}
};
