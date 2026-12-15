import {PreparedCache,appearanceKey,identitySlot,identifyAssembly} from './prepared-cache.mjs';
import {storeAssembly,readAssembly} from './assembly-storage.mjs';
import {PreparationQueue} from './preparation-queue.mjs';
let engine,hits=0,compiled=0;
const cache=new PreparedCache(),versions=new Set(),modes=[];
const stats=()=>({hits,compiled,bytes:cache.bytes,entries:cache.entries.size,versions:[...versions],modes});
function reply(data,result,bytes,hit){postMessage({type:'complete',id:data.id,error:result.error,cancelled:result.cancelled,milliseconds:result.milliseconds,bytes,hit,stats:stats()},bytes?[bytes.buffer]:[]);}
const queue=new PreparationQueue({run:prepare,reply});
async function prepare(data){
  if(data.type==='prepare'){modes.push({activities:data.activities,readyOnly:data.readyOnly,quality:data.quality,keyLength:data.key?.length});if(modes.length>8)modes.shift();}
  const identity=appearanceKey(data),cached=cache.get(identity),entry=cache.entries.get(identity);
  if(cached){
    if(data.type==='prefetch'){hits++;reply(data,{milliseconds:0},undefined,true);return;}
    const bytes=identifyAssembly(await readAssembly(cached,entry.encoding),entry.slot,data.key);
    if(bytes){hits++;reply(data,{milliseconds:0},bytes,true);return;}
  }
  // Give each appearance, tier and mode a separate native compilation identity.
  const key=data.type==='prefetch'?Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(`dots-prefetch:${identity}`))),byte=>byte.toString(16).padStart(2,'0')).join(''):data.key;
  if(queue.stale(data)){reply(data,{cancelled:true});return;}
  if(data.type==='prefetch'&&queue.foreground()){queue.jobs.unshift(data);return;}
  const result=engine.orbitPrepareAssembly(data.appearance,data.quality,key,data.activities,data.readyOnly);
  if(result.bytes){compiled++;versions.add(new DataView(result.bytes.buffer,result.bytes.byteOffset,result.bytes.byteLength).getUint32(0,true));}
  // Show foreground results before compressing cache storage.
  if(data.type==='prepare')reply(data,result,result.bytes?.slice(),false);
  if(result.bytes){
    const slot=identitySlot(result.bytes,key);
    if(slot>=0){
      const packed=await storeAssembly(result.bytes);
      const priority=data.category===5?3:[2,4].includes(data.category)?2:1;
      cache.put(identity,packed.bytes,priority,slot,packed.encoding);
    }
  }
  if(data.type==='prefetch')reply(data,result,undefined,false);
}
self.onmessage=async({data})=>{
  try{
    if(data.type==='initialize'){
      const base=new URL(data.base);const {default:create}=await import(new URL('orbit-characters.mjs',base));
      engine=await create({locateFile:file=>new URL(file,base).href,print:()=>{},printErr:()=>{}});
      postMessage({type:'ready'});return;
    }
    if(data.type==='begin-warm'){queue.cancelSpeculation();cache.begin();return;}
    if(data.type==='pause'){queue.pause();return;}
    if(data.type==='resume'){queue.resume();return;}
    if(['prepare','prefetch'].includes(data.type))queue.enqueue(data);
  }catch(error){postMessage({type:data.type==='initialize'?'failed':'complete',id:data.id,error:error.message,milliseconds:0});}
};
