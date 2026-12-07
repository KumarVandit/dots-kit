const MAX_BYTES=1_200_000;
type Listener={priority:number;receive:(blob:Blob)=>void;error?:()=>void};
type Entry={source:string;listeners:Set<Listener>;blob?:Blob;expires:number;used:number;controller?:AbortController};

/** Fetch a shared movie once instead of repeating private-store reads for media
 * probes and seeks. Background warm-up leaves a slot for visible characters. */
export class RemoteMotionCache {
 private entries=new Map<string,Entry>();
 private running=0;
 private clock=0;
 private scheduled=false;
 constructor(private load:((source:string,signal:AbortSignal)=>Promise<Blob>)=async(source,signal)=>{
  const response=await fetch(source,{signal,cache:'default',priority:'low'});
  if(!response.ok)throw new Error('Animation unavailable.');
  if(Number(response.headers.get('content-length'))>MAX_BYTES)throw new Error('Animation too large.');
  const blob=await response.blob();if(!blob.size||blob.size>MAX_BYTES||!/^video\/(mp4|webm)(;|$)/.test(blob.type))throw new Error('Invalid animation.');return blob;
 }){}
 watch(source:string,receive:(blob:Blob)=>void,priority=1,error?:()=>void){
  let entry=this.entries.get(source);
  if(entry?.blob&&!entry.listeners.size&&entry.expires<Date.now()){this.entries.delete(source);entry=undefined;}
  if(!entry){entry={source,listeners:new Set(),expires:0,used:++this.clock};this.entries.set(source,entry);}
  const listener={priority,receive,error};entry.listeners.add(listener);entry.used=++this.clock;
  if(entry.blob)receive(entry.blob);else this.schedule();
  let released=false;
  const release=()=>{if(released)return;released=true;entry!.listeners.delete(listener);if(!entry!.listeners.size&&!entry!.blob){entry!.controller?.abort();if(this.entries.get(source)===entry)this.entries.delete(source);}this.trim();};
  return Object.assign(release,{prioritize:(value:number)=>{listener.priority=value;this.schedule();}});
 }
 private priority(entry:Entry){return Math.min(...[...entry.listeners].map(listener=>listener.priority));}
 private schedule(){if(this.scheduled)return;this.scheduled=true;queueMicrotask(()=>{this.scheduled=false;this.pump();});}
 private pump(){
  const pending=[...this.entries.values()].filter(entry=>entry.listeners.size&&!entry.blob&&!entry.controller).sort((a,b)=>this.priority(a)-this.priority(b)||a.used-b.used);
  let background=[...this.entries.values()].filter(entry=>entry.controller&&this.priority(entry)>0).length;
  for(const entry of pending){const priority=this.priority(entry);if(this.running>=3||priority>0&&background>=2)break;if(priority>0)background++;
   const controller=entry.controller=new AbortController();this.running++;
   void this.load(entry.source,controller.signal).then(blob=>{
    if(controller.signal.aborted||this.entries.get(entry.source)!==entry)return;
    entry.blob=blob;entry.expires=Date.now()+30_000;entry.used=++this.clock;for(const listener of entry.listeners)listener.receive(blob);
   }).catch(()=>{if(controller.signal.aborted)return;this.entries.delete(entry.source);for(const listener of entry.listeners)listener.error?.();}).finally(()=>{this.running--;entry.controller=undefined;this.trim();this.schedule();});
  }
 }
 private trim(){let bytes=0,count=0;for(const entry of [...this.entries.values()].filter(entry=>entry.blob).sort((a,b)=>b.used-a.used)){bytes+=entry.blob!.size;count++;if((bytes>24_000_000||count>48)&&!entry.listeners.size)this.entries.delete(entry.source);}}
 clear(){for(const entry of this.entries.values())entry.controller?.abort();this.entries.clear();}
}
