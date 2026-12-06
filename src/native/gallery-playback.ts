/** Stable phase offsets and a shared clock keep cards from restarting together. */
export function galleryPlaybackPosition(identity:string,duration:number,now=Date.now()){
 if(!Number.isFinite(duration)||duration<=0)return 0;
 let hash=2166136261;for(let i=0;i<identity.length;i++)hash=Math.imul(hash^identity.charCodeAt(i),16777619);
 return (now/1000+(hash>>>0)/4294967296*duration)%duration;
}
const alignedPlayers=new WeakSet<HTMLVideoElement>();
export function alignGalleryVideo(player:HTMLVideoElement,identity:string,keyframeStep?:number){
 if(alignedPlayers.has(player)||player.readyState<1||!Number.isFinite(player.duration)||player.duration<=0)return;
 alignedPlayers.add(player);
 const timeline=galleryPlaybackPosition(identity,player.duration),position=keyframeStep?Math.floor(timeline/keyframeStep)*keyframeStep:timeline,difference=Math.abs(player.currentTime-position);
 if(Math.min(difference,player.duration-difference)>.25)player.currentTime=position;
}
