import type {PhotoMatch} from './photo-match.js';

/** Only a resized in-memory bitmap crosses into the local worker. */
export async function matchPhoto(image:HTMLImageElement,signal:AbortSignal,onStage:(stage:string)=>void):Promise<PhotoMatch>{
 if(signal.aborted)throw new DOMException('Cancelled','AbortError');
 if(typeof createImageBitmap!=='function'||typeof Worker!=='function')throw new Error('Photo matching is unavailable in this browser. Try a recent Chrome, Safari, or Firefox.');
 const scale=Math.min(1,768/Math.max(image.naturalWidth,image.naturalHeight));
 const bitmap=await createImageBitmap(image,{resizeWidth:Math.max(1,Math.round(image.naturalWidth*scale)),resizeHeight:Math.max(1,Math.round(image.naturalHeight*scale)),resizeQuality:'high'});
 if(signal.aborted){bitmap.close();throw new DOMException('Cancelled','AbortError');}
 let worker:Worker;
 try{worker=new Worker(new URL('./photo-match.worker.ts',import.meta.url));}catch{bitmap.close();throw new Error('Photo matching is unavailable in this browser.');}
 return new Promise((resolve,reject)=>{
  let finished=false;
  const finish=(error?:Error,match?:PhotoMatch)=>{if(finished)return;finished=true;clearTimeout(timer);signal.removeEventListener('abort',abort);worker.terminate();if(error)reject(error);else resolve(match!);};
  const abort=()=>finish(new DOMException('Cancelled','AbortError'));
  const timer=setTimeout(()=>finish(new Error('The photo matcher took too long to load. Check your connection and try again.')),60000);
  signal.addEventListener('abort',abort,{once:true});
  worker.onmessage=event=>{if(finished)return;const value=event.data;if(value.stage)onStage(value.stage);else if(value.error)finish(new Error(value.error));else if(value.match)finish(undefined,value.match);};
  worker.onerror=()=>finish(new Error('Could not start the photo matcher. Try another browser or create a dot manually.'));
  try{worker.postMessage({image:bitmap},[bitmap]);}catch{bitmap.close();finish(new Error('Could not read this photo. Try another image.'));}
 });
}
