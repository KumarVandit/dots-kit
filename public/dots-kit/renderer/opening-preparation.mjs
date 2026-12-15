const same=(a,b)=>Boolean(a&&b&&a.length===b.length&&a.every((byte,index)=>byte===b[index]));

/** Read native option states without rendering hidden previews. Fitting and the
 * complete motion kit are prepared by the CPU worker before tabs are opened. */
export class OpeningPreparation {
  constructor({engine,client,onProgress=()=>{},idle=()=>new Promise(resolve=>{
    if(typeof requestIdleCallback==='function')requestIdleCallback(resolve);
    else setTimeout(resolve,50);
  })}){Object.assign(this,{engine,client,onProgress,idle});this.epoch=0;this.preferred=2;this.paused=false;}
  helper(){
    if(this.character)return this.character;
    const canvas=document.createElement('canvas');canvas.id='opening-fit-options';canvas.width=canvas.height=1;canvas.hidden=true;canvas.setAttribute('aria-hidden','true');document.body.append(canvas);
    try{this.character=new this.engine.Character(`#${canvas.id}`,1,1);this.character.setActive(false);this.canvas=canvas;return this.character;}catch(error){canvas.remove();throw error;}
  }
  start(snapshot){
    if(this.disposed||!snapshot||this.snapshot?.quality===snapshot.quality&&Boolean(this.snapshot.activities)===Boolean(snapshot.activities)&&same(this.snapshot.state,snapshot.state))return;
    this.snapshot={...snapshot,state:snapshot.state.slice()};this.epoch++;this.finished=false;this.onProgress({categories:[]});this.pump();return true;
  }
  prioritize(category,value){
    if(category!==0||value!==undefined){this.preferred=category;this.followUps=false;}
    this.choice={category,value};
  }
  edited(category){
    this.choice=undefined;
    // A new shape needs its outfit and motion fits, not another pass through
    // every shape. Actual tab/option intent can override this small look-ahead.
    this.followUps=category===0;this.nextFollowUp=4;
    this.preferred=category===0?4:[2,3,4].includes(category)?5:2;
  }
  pause(){this.paused=true;}
  invalidate(){this.epoch++;this.snapshot=undefined;this.finished=false;this.pause();}
  resume(){this.paused=false;this.pump();}
  async turn(epoch){
    while(!this.disposed&&epoch===this.epoch){
      const deadline=await this.idle();
      if(this.disposed||epoch!==this.epoch)return false;
      if(!this.paused&&!document.hidden&&(!deadline?.timeRemaining||deadline.timeRemaining()>3))return true;
    }
    return false;
  }
  pump(){
    if(this.running||this.paused||this.disposed||!this.snapshot||this.finished)return;
    const epoch=this.epoch;
    this.running=this.run().catch(error=>{if(epoch===this.epoch){this.finished=true;this.onProgress({unavailable:true,reason:error.message});}}).finally(()=>{this.running=undefined;if(!this.finished&&!this.paused&&!this.disposed)this.pump();});
  }
  async run(){
    const epoch=this.epoch,snapshot=this.snapshot;
    if(this.plan?.epoch!==epoch){
      const queues=new Map();
      for(const category of [0,2,3,4,5]){
        const values=category===5?['ready-body','ready','complete']:this.engine.catalog(category).filter(item=>this.engine.isAvailable(category,item.id,snapshot.state)&&!(category===0&&item.id==='circle')).map(item=>item.id);
        if(category===4)values.push('none');queues.set(category,values);
      }
      this.plan={epoch,done:new Set(),queues};
    }
    const{done,queues}=this.plan;
    while(done.size<5){
      if(!await this.turn(epoch))return;
      const order=this.followUps?[this.nextFollowUp,4,5,2,3,0]:[this.preferred,2,4,5,3,0];
      const category=order.find(value=>[0,2,3,4,5].includes(value)&&!done.has(value));
      const motion=category===5,values=queues.get(category);
      if(this.choice?.category===category){const next=values.indexOf(this.choice.value);if(next>=0)values.unshift(...values.splice(next,1));this.choice=undefined;}
      const value=values.shift();
      if(value!==undefined){
        if(!await this.turn(epoch))return;
        let state=snapshot.state;
        if(!motion){
          const character=this.helper();
          character.setQuality(snapshot.quality);
          if(character.restore(snapshot.state))throw Error('Invalid background appearance');
          if(category===4&&value==='none'){
            for(const item of this.engine.catalog(4))if(character.isSelected(4,item.id))character.select(4,item.id);
          }else character.select(category,value);
          state=character.state();
        }
        // The native Ready handoff requests the normal body first, followed by
        // Ready-only and full activity packets. Reuse that already-fitted body.
        const modes=motion?[{activities:value!=='ready-body',readyOnly:value==='ready'}]:same(state,snapshot.state)?[]:snapshot.activities?[{activities:true,readyOnly:true},{activities:true,readyOnly:false}]:[{activities:false,readyOnly:false}];
        for(const mode of modes){
          if(!await this.turn(epoch))return;
          const result=await this.client.prefetch({appearance:state,quality:snapshot.quality===1?0:1,...mode,category});
          if(epoch!==this.epoch||this.disposed)return;
          if(result.cancelled){values.unshift(value);return;}
          if(result.error)throw Error('Background fitting unavailable');
        }
        this.onProgress({category,option:value,categories:[...done]});
        if(this.followUps&&[4,5].includes(category))this.nextFollowUp=category===4?5:4;
      }
      if(!values.length){done.add(category);this.onProgress({category,categories:[...done]});}
    }
    this.finished=true;
  }
  dispose(){this.disposed=true;this.epoch++;this.character?.delete();this.canvas?.remove();}
}
