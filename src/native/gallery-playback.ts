/** Start on the poster's frame, without a second range request or an initial seek. */
export function galleryVideoReady(player:Pick<HTMLVideoElement,'readyState'|'seeking'|'currentTime'|'duration'|'buffered'>){
 if(player.readyState<2||player.seeking)return false;
 if(player.readyState>=4)return true;
 const ahead=Math.min(.6,Number.isFinite(player.duration)?Math.max(0,player.duration-player.currentTime):.6);
 for(let i=0;i<player.buffered.length;i++)if(player.buffered.start(i)<=player.currentTime+.05&&player.buffered.end(i)>=player.currentTime+ahead)return true;
 return false;
}
export function galleryVideoComplete(player:Pick<HTMLVideoElement,'duration'|'buffered'|'readyState'>){
 if(!Number.isFinite(player.duration))return player.readyState===4;
 if(player.duration<=0)return false;
 let end=0;for(let i=0;i<player.buffered.length;i++){if(player.buffered.start(i)>end+.05)return false;end=player.buffered.end(i);}
 return end>=player.duration-.05;
}

type Lease={mounted:boolean;preload:'auto'|'metadata'};
type Position={visible:boolean;warm:boolean;distance:number};
type Entry={position:Position;ready:boolean;complete:boolean;used:number;lease:Lease;notify:(lease:Lease)=>void};
const empty:Lease={mounted:false,preload:'metadata'};

/** Visible players own the bandwidth. Only a few video downloads run at once;
 * recently decoded cards stay paused in a bounded cache for reverse scrolling. */
export class GalleryVideoPool {
 private entries=new Set<Entry>();
 private scheduled=false;
 private clock=0;
 constructor(private warming=3,private retained=12){}
 watch(notify:(lease:Lease)=>void){
  const entry:Entry={position:{visible:false,warm:false,distance:Infinity},ready:false,complete:false,used:0,lease:empty,notify};
  this.entries.add(entry);
  return {
   update:(position:Position)=>{if(position.visible)entry.used=++this.clock;entry.position=position;this.schedule();},
   ready:(ready:boolean,complete=ready)=>{if(entry.ready!==ready||entry.complete!==complete){entry.ready=ready;entry.complete=complete;this.schedule();}},
   release:()=>{this.entries.delete(entry);this.schedule();},
  };
 }
 private schedule(){if(this.scheduled)return;this.scheduled=true;queueMicrotask(()=>{this.scheduled=false;this.reconcile();});}
 private reconcile(){
  const entries=[...this.entries],visible=entries.filter(entry=>entry.position.visible);
  const waiting=visible.filter(entry=>!entry.complete).sort((a,b)=>Number(b.lease.preload==='auto')-Number(a.lease.preload==='auto')||a.position.distance-b.position.distance);
  const upcoming=entries.filter(entry=>!entry.position.visible&&entry.position.warm&&!entry.complete).sort((a,b)=>a.position.distance-b.position.distance);
  const preparing=new Set([...waiting,...upcoming].slice(0,this.warming));
  const retained=new Set(entries.filter(entry=>!entry.position.visible&&entry.ready).sort((a,b)=>Number(b.position.warm)-Number(a.position.warm)||(a.position.warm?a.position.distance-b.position.distance:b.used-a.used)).slice(0,this.retained));
  for(const entry of entries){
   const loading=preparing.has(entry),mounted=loading||(entry.position.visible&&entry.ready)||retained.has(entry),preload=loading?'auto':'metadata';
   if(entry.lease.mounted===mounted&&entry.lease.preload===preload)continue;
   if(!mounted)entry.ready=entry.complete=false;
   entry.lease={mounted,preload};entry.notify(entry.lease);
  }
 }
}
