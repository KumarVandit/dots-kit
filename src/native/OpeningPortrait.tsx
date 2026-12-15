import {useEffect,useState} from 'react';
import {catalogMedia} from './catalog-media.js';

export function catalogOpeningPortrait(id:string):string|undefined{
 return typeof catalogMedia(id)?.poster==='string'?`/editor-portraits/v1/${encodeURIComponent(id)}.png`:undefined;
}
const warmed=new Set<string>();
export function warmOpeningPortrait(id:string){
 const source=catalogOpeningPortrait(id);if(!source||warmed.has(source))return;
 warmed.add(source);const image=new Image();image.src=source;
 void image.decode().catch(()=>warmed.delete(source));
}

/** Gallery movies have a baked background. Opening previews must have alpha,
 * including older Saved/Community images that may have been captured opaque. */
export function OpeningPortrait({source,side}:{source:string;side:number}){
 const [decoded,setDecoded]=useState<string>();
 useEffect(()=>{let current=true;const image=new Image();image.src=source;
  void image.decode().then(()=>{
   const canvas=document.createElement('canvas');canvas.width=canvas.height=16;
   const context=canvas.getContext('2d');if(!context)return;
   context.drawImage(image,0,0,16,16);const pixels=context.getImageData(0,0,16,16).data;
   // Only inspect alpha; never key away dark eyes, fur, or accessories.
   for(let i=3;i<pixels.length;i+=4)if(pixels[i]<255){if(current)setDecoded(source);return;}
  }).catch(()=>{/* Keep the preview panel's own surface while the renderer loads. */});
  return()=>{current=false;};
 },[source]);
 return decoded===source?<div className="native-opening-portrait"><img src={source} style={{width:side,height:side}} alt="" draggable={false}/></div>:null;
}
