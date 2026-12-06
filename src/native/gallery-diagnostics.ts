/** Opt-in developer measurements. Tree-shaken out of production builds. */
export function galleryDiagnostics(){
 const root=document.documentElement,seen=new WeakMap<HTMLVideoElement,{total:number;dropped:number;visible:boolean;settled:boolean}>(),settling=new WeakMap<HTMLVideoElement,number>();
 let frames=0,dropped=0,visibleFrames=0,visibleDropped=0;
 const seeking=(event:Event)=>{if(event.target instanceof HTMLVideoElement)settling.set(event.target,performance.now()+500);};document.addEventListener('seeking',seeking,true);document.addEventListener('playing',seeking,true);
 const timer=setInterval(()=>{
  const players=[...document.querySelectorAll<HTMLVideoElement>('video')];
  for(const player of players){const q=player.getVideoPlaybackQuality(),old=seen.get(player)??{total:0,dropped:0},total=Math.max(0,q.totalVideoFrames-old.total),lost=Math.max(0,q.droppedVideoFrames-old.dropped);frames+=total;dropped+=lost;
   if('visible' in old&&old.visible&&old.settled&&player.dataset.visible==='true'&&!player.paused&&!player.seeking&&performance.now()>(settling.get(player)??0)){visibleFrames+=total;visibleDropped+=lost;}
   seen.set(player,{total:q.totalVideoFrames,dropped:q.droppedVideoFrames,visible:player.dataset.visible==='true'&&!player.paused,settled:!player.seeking&&performance.now()>(settling.get(player)??0)});player.dataset.frameStats=JSON.stringify({total:q.totalVideoFrames,dropped:q.droppedVideoFrames});
  }
  root.dataset.galleryStats=JSON.stringify({frames,dropped,visibleFrames,visibleDropped,players:players.length,playing:players.filter(player=>!player.paused).length,visible:players.filter(player=>player.dataset.visible==='true').length});
 },1000);
 return()=>{clearInterval(timer);document.removeEventListener('seeking',seeking,true);document.removeEventListener('playing',seeking,true);delete root.dataset.galleryStats;};
}
