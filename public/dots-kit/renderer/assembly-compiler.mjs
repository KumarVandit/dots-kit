/** One interruptible CPU fitter. Cache bytes stay with its lightweight owner. */
export class AssemblyCompiler {
  constructor({base,createWorker=()=>new Worker(new URL('./fit-worker.mjs',import.meta.url),{type:'module'}),inputBudget=80}){
    Object.assign(this,{base,createWorker,inputBudget});this.sequence=0;this.generation=0;this.spawn();
  }
  spawn(){
    if(this.disposed)return;
    const generation=++this.generation,worker=this.createWorker();this.worker=worker;
    this.ready=new Promise((resolve,reject)=>{this.resolveReady=resolve;this.rejectReady=reject;});
    // A replacement can be cancelled during startup before the next compile.
    void this.ready.catch(()=>{});
    worker.onmessage=({data})=>{
      if(this.generation!==generation||this.disposed)return;
      if(data.type==='compiled'){this.module=data.module;return;}
      if(data.type==='ready'){this.resolveReady();return;}
      if(data.type==='failed'){this.rejectReady(new Error(data.error));return;}
      if(data.type==='complete'&&this.active?.id===data.id){
        const active=this.active;this.active=undefined;clearTimeout(this.interruptTimer);active.resolve(data);
      }
    };
    worker.onerror=event=>{event.preventDefault?.();if(this.generation!==generation)return;this.rejectReady(new Error('Fitting worker unavailable'));if(this.active){this.active.resolve({error:'Fitting worker unavailable'});this.active=undefined;}};
    worker.onmessageerror=()=>worker.onerror({});
    try{worker.postMessage({type:'initialize',base:String(this.base),module:this.module});}
    catch{this.module=undefined;worker.postMessage({type:'initialize',base:String(this.base)});}
  }
  async compile(data,identity){
    if(this.disposed)return{cancelled:true};
    await this.ready;
    if(this.disposed)return{cancelled:true};
    if(this.active)throw Error('Fitting requests must be serial');
    return new Promise(resolve=>{
      const id=++this.sequence;this.active={id,identity,speculative:data.type==='prefetch',resolve};
      this.worker.postMessage({type:'prepare',id,appearance:data.appearance,quality:data.quality,key:data.key,activities:data.activities,readyOnly:data.readyOnly});
    });
  }
  foreground(identity){
    clearTimeout(this.interruptTimer);
    const active=this.active;
    if(!active?.speculative||active.identity===identity)return;
    // Short fits finish normally. A long, unrelated background fit gets at
    // most this much extra input latency before its CPU worker is replaced.
    this.interruptTimer=setTimeout(()=>{
      if(this.active!==active)return;
      this.worker.terminate();this.active=undefined;active.resolve({cancelled:true});this.spawn();
    },this.inputBudget);
  }
  dispose(){
    this.disposed=true;this.generation++;clearTimeout(this.interruptTimer);
    this.worker?.terminate();this.rejectReady?.(new Error('Disposed'));
    this.active?.resolve({cancelled:true});this.active=undefined;
  }
}
