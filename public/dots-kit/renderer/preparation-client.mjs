import {OpeningPreparation} from './opening-preparation.mjs';
/** One CPU preparation worker, shared by the frame's presentations. */
export class PreparationClient {
  constructor({base,onProgress=()=>{},worker=new Worker(new URL('./preparation-worker.mjs',import.meta.url),{type:'module'})}){
    Object.assign(this,{worker,onProgress});this.pending=new Map();this.ready=false;this.disposed=false;this.queued=[];this.paused=false;
    worker.onmessage=({data})=>{
      if(data.type==='ready'){this.ready=true;for(const message of this.queued)this.send(message);this.queued=[];return;}
      if(data.type==='failed'){this.fail(data.error);return;}
      if(data.type==='complete'){
        const pending=this.pending.get(data.id);if(!pending)return;
        this.pending.delete(data.id);clearTimeout(pending.timer);
        if(!pending.prefetch)this.engine.orbitCompletePreparation(data.id,data.bytes??null,data.error??'',data.milliseconds??0);
        pending.resolve?.(data);
        if(data.stats){this.stats=data.stats;this.onProgress({cache:data.stats,hit:data.hit});}
      }
    };
    worker.onerror=event=>{event.preventDefault?.();this.fail('Preparation worker failed');};
    worker.onmessageerror=()=>this.fail('Invalid preparation message');
    worker.postMessage({type:'initialize',base:String(base)});
  }
  install(engine){
    this.engine=engine;
    this.opening=new OpeningPreparation({engine,client:this,onProgress:progress=>this.onProgress({...progress,cache:this.stats})});
    // Prime the metadata-only selector while the first visible scene initializes,
    // so its one-time context creation cannot interrupt preview animation.
    try{this.opening.helper();}catch{this.opening.finished=true;}
    engine.orbitPrepare=(id,appearance,quality,key,activities,readyOnly)=>{
      if(this.disposed){engine.orbitCompletePreparation(id,null,'Preparation unavailable',0);return;}
      const timer=setTimeout(()=>{if(this.pending.delete(id))engine.orbitCompletePreparation(id,null,'Preparation timed out',0);},20000);
      this.pending.set(id,{timer});this.send({type:'prepare',id,appearance,quality,key,activities,readyOnly});
    };
  }
  send(message){if(this.disposed)return;if(!this.ready){this.queued.push(message);return;}this.worker.postMessage(message);}
  warm(snapshot){if(snapshot&&this.opening?.start(snapshot))this.send({type:'begin-warm'});}
  edited(category){this.opening?.edited(category);}
  intent(category){
    if(typeof document!=='undefined'&&document.hidden)return;
    const snapshot=this.opening?.snapshot,epoch=this.opening?.epoch;
    const revision=this.intentRevision??0;
    if(category!==5||!snapshot||this.motionIntent?.epoch===epoch&&this.motionIntent.revision===revision)return;
    this.motionIntent={epoch,revision};
    this.intentRunning=(this.intentRunning??0)+1;
    void(async()=>{
      for(const readyOnly of [true,false]){
        if(this.disposed||epoch!==this.opening.epoch||revision!==(this.intentRevision??0))return;
        const result=await this.prefetch({appearance:snapshot.state,quality:snapshot.quality===1?0:1,activities:true,readyOnly,category:5,intent:true});
        if(result.cancelled||result.error)return;
      }
    })().catch(()=>{}).finally(()=>{this.intentRunning--;});
  }
  invalidate(){this.pause();this.opening?.invalidate();}
  prefetch(request){
    if(this.disposed)return Promise.resolve({error:'Disposed'});
    return new Promise(resolve=>{
      const id=`prefetch-${this.nextPrefetch=(this.nextPrefetch??0)+1}`;
      const timer=setTimeout(()=>{this.pending.delete(id);resolve({error:'Prefetch timed out'});},20000);
      this.pending.set(id,{timer,resolve,prefetch:true});this.send({type:'prefetch',id,...request});
    });
  }
  sampleFrame(now){
    if(document.hidden){this.lastFrame=undefined;return;}
    if(this.lastFrame!==undefined){
      const interval=now-this.lastFrame;
      if(interval>0&&interval<2000){
        const baseline=this.frameInterval??16.67;
        if(!this.opening?.running||this.paused||interval<baseline*1.5)this.frameInterval=baseline*.9+interval*.1;
        if(this.intentRunning||this.opening?.running&&!this.paused){
          this.frames??={count:0,long:0,max:0};this.frames.count++;this.frames.long+=interval>50?1:0;this.frames.max=Math.max(this.frames.max,interval);
          if(interval>Math.max(20,baseline*1.7)){this.pause();this.resume(500);}
        }
      }
    }
    this.lastFrame=now;
  }
  prioritize(category,value){this.opening?.prioritize(category,value);this.resume();}
  pause(){clearTimeout(this.timer);this.intentRevision=(this.intentRevision??0)+1;if(!this.paused||this.intentRunning)this.send({type:'pause'});this.paused=true;this.opening?.pause();}
  resume(delay=150){clearTimeout(this.timer);this.timer=setTimeout(()=>{this.paused=false;this.send({type:'resume'});this.opening?.resume();},delay);}
  fail(error){
    if(this.disposed)return;
    for(const[id,{timer,resolve,prefetch}]of this.pending){clearTimeout(timer);if(!prefetch)this.engine?.orbitCompletePreparation(id,null,error,0);resolve?.({error});}
    this.pending.clear();this.dispose();this.onProgress({unavailable:true,reason:error});
  }
  dispose(){this.disposed=true;clearTimeout(this.timer);for(const{timer,resolve}of this.pending.values()){clearTimeout(timer);resolve?.({error:'Disposed'});}this.pending.clear();this.queued=[];this.opening?.dispose();this.worker.postMessage({type:'dispose'});this.worker.terminate();}
}
