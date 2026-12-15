import {PreparedCache,appearanceKey,identitySlot,identifyAssembly} from './prepared-cache.mjs';
import {storeAssembly,readAssembly} from './assembly-storage.mjs';
let engine,hits=0,compiled=0,running=false;
const cache=new PreparedCache(),versions=new Set(),modes=[],queue=[];
const stats=()=>({hits,compiled,bytes:cache.bytes,entries:cache.entries.size,versions:[...versions],modes});
function reply(data,result,bytes,hit){postMessage({type:'complete',id:data.id,error:result.error,milliseconds:result.milliseconds,bytes,hit,stats:stats()},bytes?[bytes.buffer]:[]);}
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
  if(data.type==='prefetch'&&queue.some(request=>request.type==='prepare')){queue.unshift(data);return;}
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
async function drain(){
  if(running)return;running=true;
  try{while(queue.length){
    const first=queue.findIndex(data=>data.type==='prepare');const[data]=queue.splice(first<0?0:first,1);
    try{await prepare(data);}catch(error){reply(data,{error:error.message,milliseconds:0},undefined,false);}
  }}finally{running=false;}
}
self.onmessage=async({data})=>{
  try{
    if(data.type==='initialize'){
      const base=new URL(data.base);const {default:create}=await import(new URL('orbit-characters.mjs',base));
      engine=await create({locateFile:file=>new URL(file,base).href,print:()=>{},printErr:()=>{}});
      postMessage({type:'ready'});return;
    }
    if(data.type==='begin-warm'){cache.begin();return;}
    if(['prepare','prefetch'].includes(data.type)){queue.push(data);void drain();}
  }catch(error){postMessage({type:data.type==='initialize'?'failed':'complete',id:data.id,error:error.message,milliseconds:0});}
};
