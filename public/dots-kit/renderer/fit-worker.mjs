// Only this worker instantiates the CPU engine. Its owner retains the cache
// when a long speculative fit is interrupted for real input.
let engine;
self.onmessage=async({data})=>{
  try{
    if(data.type==='initialize'){
      const base=new URL(data.base),{default:create}=await import(new URL('orbit-characters.mjs',base));
      engine=await create({locateFile:file=>new URL(file,base).href,print(){},printErr(){},
        instantiateWasm(imports,receive){
          // Preserve the compiled module across an interrupted fitter. New
          // instances get fresh memory while reusing already-compiled code.
          void(async()=>{
            let module=data.module;
            if(!module){
              const response=await fetch(new URL('orbit-characters.wasm',base));
              if(!response.ok)throw Error('Could not load the fitting engine');
              module=await WebAssembly.compile(await response.arrayBuffer());
            }
            const instance=await WebAssembly.instantiate(module,imports);
            try{postMessage({type:'compiled',module});}catch{ /* Older hosts can still fit without sharing the compiled module. */ }
            receive(instance);
          })().catch(error=>postMessage({type:'failed',error:error.message}));
        },
      });
      postMessage({type:'ready'});return;
    }
    if(data.type==='prepare'){
      const result=engine.orbitPrepareAssembly(data.appearance,data.quality,data.key,data.activities,data.readyOnly);
      postMessage({type:'complete',id:data.id,...result},result.bytes?[result.bytes.buffer]:[]);
    }
  }catch(error){postMessage({type:data.type==='initialize'?'failed':'complete',id:data.id,error:error.message,milliseconds:0});}
};
