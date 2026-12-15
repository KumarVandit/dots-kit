/** Tiny frames from Felipe's existing loop; no video player or 3D renderer. */
export function animateTabIcon(){
 const icon=document.querySelector<HTMLLinkElement>('#tab-icon');
 if(!icon)return()=>{};
 const original=icon.href,originalSize=icon.sizes.value;
 const reduced=matchMedia('(prefers-reduced-motion: reduce)');
 let loaded=document.readyState==='complete',disposed=false,revision=0;
 let timer:ReturnType<typeof setInterval>|undefined,frames:Promise<string[]>|undefined;
 const allowed=()=>loaded&&!disposed&&!document.hidden&&!reduced.matches;
 const prepare=()=>frames??=(async()=>{
  const sheet=new Image();sheet.src='/felipe-tab-motion-v2.png';await sheet.decode();
  const canvas=document.createElement('canvas');canvas.width=canvas.height=32;
  const context=canvas.getContext('2d');if(!context)throw new Error('Icon canvas unavailable.');
  context.imageSmoothingQuality='high';
  return Array.from({length:72},(_,index)=>{
   context.clearRect(0,0,32,32);
   context.drawImage(sheet,(index%12)*48,Math.floor(index/12)*48,48,48,0,0,32,32);
   return canvas.toDataURL('image/png');
  });
 })();
 function pause(){revision++;clearInterval(timer);timer=undefined;icon!.href=original;icon!.sizes.value=originalSize;}
 async function update(){
  pause();if(!allowed())return;const current=revision;
  try{
   const images=await prepare();if(current!==revision||!allowed())return;
   const start=performance.now();let previous=-1;icon!.sizes.value='32x32';
   const paint=()=>{const frame=Math.floor((performance.now()-start)*12/1000)%images.length;if(frame!==previous){icon!.href=images[frame];previous=frame;}};
   paint();timer=setInterval(paint,1000/12);
  }catch{/* Browsers that cannot update tab icons keep the static Felipe icon. */}
 }
 const resume=()=>{loaded=true;void update();};
 const changed=()=>void update();
 window.addEventListener('load',resume,{once:true});
 window.addEventListener('pagehide',pause);window.addEventListener('pageshow',changed);
 document.addEventListener('visibilitychange',changed);reduced.addEventListener('change',changed);
 // Let the gallery finish its initial load before preparing these small frames.
 if(loaded)void update();
 return()=>{disposed=true;pause();window.removeEventListener('load',resume);window.removeEventListener('pagehide',pause);window.removeEventListener('pageshow',changed);document.removeEventListener('visibilitychange',changed);reduced.removeEventListener('change',changed);};
}
