// Only this worker instantiates the CPU engine. Its owner retains the cache
// when a long speculative fit is interrupted for real input.
let engine;
self.onmessage=async({data})=>{
  try{
    if(data.type==='initialize'){
      const base=new URL(data.base),{default:create}=await import(new URL('orbit-characters.mjs',base));
      engine=await create({locateFile:file=>new URL(file,base).href,print(){},printErr(){}});
      postMessage({type:'ready'});return;
    }
    if(data.type==='prepare'){
      const result=engine.orbitPrepareAssembly(data.appearance,data.quality,data.key,data.activities,data.readyOnly);
      postMessage({type:'complete',id:data.id,...result},result.bytes?[result.bytes.buffer]:[]);
    }
  }catch(error){postMessage({type:data.type==='initialize'?'failed':'complete',id:data.id,error:error.message,milliseconds:0});}
};
