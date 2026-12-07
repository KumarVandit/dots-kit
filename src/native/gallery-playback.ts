/** Start on the poster's frame, without a second range request or an initial seek. */
export function galleryVideoReady(player:Pick<HTMLVideoElement,'readyState'|'seeking'|'currentTime'|'duration'|'buffered'>){
 if(player.readyState<2||player.seeking)return false;
 if(player.readyState>=4)return true;
 const ahead=Math.min(.6,Number.isFinite(player.duration)?Math.max(0,player.duration-player.currentTime):.6);
 for(let i=0;i<player.buffered.length;i++)if(player.buffered.start(i)<=player.currentTime+.05&&player.buffered.end(i)>=player.currentTime+ahead)return true;
 return false;
}
type Lease={mounted:boolean;preload:'auto'|'metadata'};
type Position={visible:boolean;warm:boolean;distance:number|(()=>number)};
type Entry={position:Position;ready:boolean;used:number;lease:Lease;notify:(lease:Lease)=>void};
const empty:Lease={mounted:false,preload:'metadata'};

/** Visible players own the bandwidth. Upcoming video preparation has a fixed budget;
 * recently decoded cards stay paused in a bounded cache for reverse scrolling. */
export class GalleryVideoPool {
 private entries=new Set<Entry>();
 private scheduled=false;
 private clock=0;
 constructor(private warming=4,private retained=24){}
 watch(notify:(lease:Lease)=>void){
  const entry:Entry={position:{visible:false,warm:false,distance:Infinity},ready:false,used:0,lease:empty,notify};
  this.entries.add(entry);
  return {
   update:(position:Position)=>{if(position.visible)entry.used=++this.clock;entry.position=position;this.schedule();},
   ready:(ready:boolean)=>{if(entry.ready!==ready){entry.ready=ready;this.schedule();}},
   release:()=>{this.entries.delete(entry);this.schedule();},
  };
 }
 private schedule(){if(this.scheduled)return;this.scheduled=true;queueMicrotask(()=>{this.scheduled=false;this.reconcile();});}
 private reconcile(){
  const entries=[...this.entries],visible=entries.filter(entry=>entry.position.visible);
  const distances=new Map(entries.filter(entry=>entry.position.warm&&!entry.position.visible).map(entry=>[entry,typeof entry.position.distance==='function'?entry.position.distance():entry.position.distance]));
  const nearest=(a:Entry,b:Entry)=>(distances.get(a)??Infinity)-(distances.get(b)??Infinity);
  // Visible cards never wait behind another card's full-file download.
  const waiting=visible.some(entry=>!entry.ready);
  const upcoming=entries.filter(entry=>!entry.position.visible&&entry.position.warm).sort(nearest).slice(0,this.retained);
  const preparing=new Set(waiting?[]:upcoming.filter(entry=>!entry.ready).slice(0,this.warming));
  const retained=new Set(entries.filter(entry=>!entry.position.visible&&entry.ready).sort((a,b)=>Number(b.position.warm)-Number(a.position.warm)||(a.position.warm?nearest(a,b):b.used-a.used)).slice(0,this.retained));
  for(const entry of entries){
   const loading=entry.position.visible||preparing.has(entry),mounted=loading||retained.has(entry),preload=loading?'auto':'metadata';
   if(entry.lease.mounted===mounted&&entry.lease.preload===preload)continue;
   if(!mounted)entry.ready=false;
   entry.lease={mounted,preload};entry.notify(entry.lease);
  }
 }
}
