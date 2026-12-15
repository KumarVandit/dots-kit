const sameBytes=(a,b)=>Boolean(a&&b&&a.length===b.length&&a.every((byte,index)=>byte===b[index]));
const settled=character=>!character.preparationStats().pending&&!character.hasPendingUpdate();

/** Warm the actual editor's instance-local cache behind an interactive 3D preview. */
export class OptionPreparation {
  constructor({getCharacter,createPreview,getState,getQuality,getSelected,getSelections,canRun,canReveal=()=>true,onProgress=()=>{},now=()=>performance.now(),wait=()=>new Promise(resolve=>setTimeout(resolve,25))}) {
    Object.assign(this,{getCharacter,createPreview,getState,getQuality,getSelected,getSelections,canRun,canReveal,onProgress,now,wait});
    this.queue=[];this.done=new Set();this.known=new Set();this.generation=0;this.paused=false;this.disposed=false;this.covered=false;this.foreground=false;
  }
  get displayCharacter(){return this.covered?this.resource?.character:undefined;}
  get readCharacter(){return this.covered&&!this.foreground?this.resource?.character:this.getCharacter();}
  request(category,values,priority) {
    if(this.disposed)return;
    this.lastRequest=[category,values,priority];
    if(this.foreground){this.nextRequest=[category,values,priority];return;}
    const state=this.covered?this.state:this.getState(),quality=this.getQuality();
    if(!state)return;
    if(this.category!==category||this.quality!==quality||!sameBytes(this.state,state)){
      this.cancelJob();this.state=state.slice();this.category=category;this.quality=quality;
      this.queue=[];this.done.clear();this.known.clear();this.baseSelected=this.getSelected(category);
      this.baseSelections=this.getSelections?.(category)??(this.baseSelected?[this.baseSelected]:[]);
      // Selected accessories are toggles: removing one needs its own fitted
      // appearance. "None" removes the entire outfit, including multiple slots.
      if(category===4){if(!this.baseSelections.length)this.known.add('none');}
      else if(this.baseSelected)this.known.add(this.baseSelected);
      this.readyAfter=this.now()+150;
    }
    for(const value of [...new Set([...(priority?[priority]:[]),...values])].reverse()){
      if(this.done.has(value)||this.known.has(value)||this.active?.value===value)continue;
      this.queue=this.queue.filter(item=>item!==value);this.queue.unshift(value);
    }
    this.report();this.pump();
  }
  report(){this.onProgress({category:this.category,completed:this.done.size,pending:this.queue.length+(this.active?1:0),active:this.active?.value??null,covered:this.covered});}
  cancelJob(){this.generation++;if(this.covered&&!this.foreground&&this.state){try{this.getCharacter().restore(this.state);}catch{}}}
  interrupt(){
    if(this.foreground)return;
    this.paused=true;this.cancelJob();this.foreground=true;
    if(!this.covered){this.resource?.dispose();this.resource=undefined;}
  }
  async beforeEdit(category,value,readOnly=false){
    this.lastEditCategory=category;this.lastEditReadOnly=readOnly;this.paused=true;
    if(this.active&&this.category===category&&this.active.value===value)await this.active.promise;
    this.interrupt();
  }
  resume(){
    if(this.disposed)return;
    this.reveal();this.foreground=false;this.paused=false;
    // Eyes and glasses are exclusive choices. Accessory toggles can combine
    // across slots, so a new outfit needs alternatives fitted against that outfit.
    if(this.invalidateAfter){this.state=undefined;this.queue=[];this.invalidateAfter=false;}
    else if(this.lastEditCategory===this.category&&this.category!==4){this.state=this.getState().slice();this.baseSelected=this.getSelected(this.category);if(this.baseSelected)this.known.add(this.baseSelected);}
    else if(!this.lastEditReadOnly){this.state=undefined;this.queue=[];}
    this.lastEditCategory=undefined;this.lastEditReadOnly=undefined;
    const next=this.nextRequest??this.lastRequest;this.nextRequest=undefined;
    if(next)this.request(...next);else this.pump();
  }
  invalidate(){this.invalidateAfter=true;this.interrupt();}
  stop(){this.queue=[];this.lastRequest=this.nextRequest=undefined;if(!this.foreground){this.lastEditReadOnly=true;this.interrupt();}}
  holdPreview(){this.holdUntil=this.now()+3500;}
  reveal(){this.covered=false;this.resource?.dispose();this.resource=undefined;this.previewSubmitted=false;this.report();}
  render(seconds){
    if(this.resource){this.previewSubmitted=Boolean(this.resource.character.render(seconds))||this.previewSubmitted;}
    if(this.covered&&!this.foreground){this.getCharacter().render(seconds);return true;}
    return false;
  }
  pump(){
    if(this.running||this.disposed||this.paused||!this.queue.length)return;
    this.running=this.run().catch(()=>{this.queue=[];this.interrupt();}).finally(()=>{this.running=undefined;if(!this.disposed&&!this.paused&&this.queue.length)this.pump();});
  }
  async run(){
    while(!this.disposed&&!this.paused&&this.queue.length){
      if(!this.canRun()||this.now()<this.readyAfter){await this.wait();continue;}
      const generation=this.generation;
      if(!this.resource){this.resource=this.createPreview(this.state);this.previewSubmitted=false;}
      // Keep the original renderer live until the duplicate is fully prepared.
      const previewDeadline=this.now()+6000;
      while(!this.disposed&&!this.paused&&generation===this.generation&&(!this.previewSubmitted||!settled(this.resource.character))){
        if(this.now()>previewDeadline)throw new Error('Preview preparation timed out');
        await this.wait();
      }
      if(this.disposed||this.paused)break;
      if(generation!==this.generation)continue;
      this.resource.show();this.covered=true;
      const value=this.queue.shift(),state=this.state.slice(),category=this.category,quality=this.quality;
      let finish;const promise=new Promise(resolve=>{finish=resolve;});this.active={value,promise};this.report();
      try{
        const character=this.getCharacter();character.setQuality(quality);
        if(character.restore(state))continue;
        const targets=category===4&&value==='none'?this.baseSelections:[value];
        if(!targets.length||targets.some(target=>!target||!character.select(category,target))){this.done.add(value);continue;}
        const deadline=this.now()+6000;
        do{
          await this.wait();
          if(this.disposed||generation!==this.generation)break;
          const preparation=character.preparationStats();
          if(preparation.failed)break;
          if(settled(character)){this.done.add(value);break;}
        }while(this.now()<deadline);
      }finally{this.active=undefined;finish();this.report();}
    }
    if(!this.disposed&&!this.paused&&this.covered){
      const generation=this.generation;this.getCharacter().restore(this.state);
      do{await this.wait();if(this.disposed||this.paused||generation!==this.generation)return;}while(!settled(this.getCharacter()));
      await this.wait();if(this.disposed||this.paused||generation!==this.generation)return;
      while(this.now()<(this.holdUntil??0)||!this.canReveal()){await this.wait();if(this.disposed||this.paused||generation!==this.generation)return;}
      this.reveal();
    }
  }
  dispose(){
    if(this.disposed)return;
    this.paused=true;this.cancelJob();this.disposed=true;this.queue=[];this.reveal();
  }
}
