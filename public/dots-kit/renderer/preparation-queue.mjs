/** Serial CPU jobs: input can stop queued speculation, never foreground fits. */
export class PreparationQueue {
  constructor({run,reply,yieldTurn=()=>new Promise(resolve=>setTimeout(resolve,0))}){
    Object.assign(this,{run,reply,yieldTurn});this.jobs=[];this.paused=false;this.epoch=0;
  }
  enqueue(data){
    if(data.type==='prefetch'&&!data.intent&&this.paused){this.reply(data,{cancelled:true});return;}
    this.jobs.push({...data,epoch:this.epoch});void this.drain();
  }
  cancelSpeculation(){
    this.epoch++;
    this.jobs=this.jobs.filter(data=>{
      if(data.type!=='prefetch')return true;
      this.reply(data,{cancelled:true});return false;
    });
  }
  pause(){this.paused=true;this.cancelSpeculation();}
  resume(){this.paused=false;void this.drain();}
  blockSpeculation(value){this.blocked=value;if(!value)void this.drain();}
  speculative(data){return data.type==='prefetch';}
  stale(data){return this.speculative(data)&&((this.paused&&!data.intent)||data.epoch!==this.epoch);}
  foreground(){return this.jobs.some(data=>data.type==='prepare'||data.intent);}
  async drain(){
    if(this.running)return;this.running=true;
    try{while(this.jobs.length){
      if(this.blocked&&!this.foreground())break;
      // Let pause/new-selection messages land between compilations, including
      // all-cache-hit turns which otherwise form an uninterrupted microtask loop.
      if(!this.foreground())await this.yieldTurn();
      if(this.blocked&&!this.foreground())break;
      let index=this.jobs.findIndex(data=>data.type==='prepare');
      if(index<0)index=this.jobs.findIndex(data=>data.intent);
      const[data]=this.jobs.splice(index<0?0:index,1);if(!data)continue;
      if(this.stale(data)){this.reply(data,{cancelled:true});continue;}
      try{await this.run(data);}catch(error){this.reply(data,{error:error.message,milliseconds:0});}
    }}finally{this.running=false;}
  }
}
