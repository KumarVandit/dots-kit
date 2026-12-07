import {decodeAppearance} from './state.js';
import {GALLERY_MOTION_VERSION,galleryAnimation,galleryPreviewSide,galleryRecordingMime,type GalleryAnimation} from './gallery-animation.js';
import type {NativeCharacterHandle} from './NativeCharacter.js';
import {savedMotionStorage,type SavedMotionStorage} from './saved-motion-storage.js';
import {RemoteMotionCache} from './remote-motion-cache.js';

export type MotionAppearance={id?:string;appearance:string;animation?:GalleryAnimation};
export type GalleryClip={key:string;video:Blob;poster:string;createdAt:number};
export const MAX_CLIP_BYTES=1_200_000;
/** Bound total cached media, including lossless poster strings. */
export function galleryCacheVictims(clips:GalleryClip[]){
 let bytes=0;return [...clips].sort((a,b)=>b.createdAt-a.createdAt).filter((item,index)=>{bytes+=item.video.size+item.poster.length*2;return index>=48||bytes>24_000_000;});
}
const VERSION=`gallery-motion-v${GALLERY_MOTION_VERSION}`;
export const clipKey=(item:MotionAppearance)=>`${VERSION}:${galleryAnimation(item.animation)}:${item.appearance}`;
let database:Promise<IDBDatabase|null>|undefined;
function openDatabase(){
  return database??=new Promise<IDBDatabase|null>(resolve=>{
    if(typeof indexedDB==='undefined'){resolve(null);return;}
    try{const request=indexedDB.open('dots-kit:gallery-motion',1);request.onupgradeneeded=()=>request.result.createObjectStore('clips',{keyPath:'key'});request.onsuccess=()=>resolve(request.result);request.onerror=()=>resolve(null);request.onblocked=()=>resolve(null);}catch{resolve(null);}
  });
}
export async function readClip(key:string):Promise<GalleryClip|undefined>{
  try{const saved=await savedMotionStorage.get(key);if(saved?.video instanceof Blob&&saved.video.size<=MAX_CLIP_BYTES&&typeof saved.poster==='string')return saved;}catch{/* The expendable cache remains readable if durable storage is unavailable. */}
  try{const db=await openDatabase();if(!db)return;return await new Promise(resolve=>{const request=db.transaction('clips').objectStore('clips').get(key);request.onsuccess=()=>{const value=request.result as GalleryClip|undefined;resolve(value?.video instanceof Blob&&value.video.size<=MAX_CLIP_BYTES&&typeof value.poster==='string'?value:undefined);};request.onerror=()=>resolve(undefined);});}catch{return;}
}
async function writeClip(clip:GalleryClip){
  try{const db=await openDatabase();if(!db)return;
    await new Promise<void>((resolve,reject)=>{const tx=db.transaction('clips','readwrite');tx.objectStore('clips').put(clip);tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);});
    const all=await new Promise<GalleryClip[]>((resolve,reject)=>{const request=db.transaction('clips').objectStore('clips').getAll();request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);});
    const remove=galleryCacheVictims(all);
    if(remove.length){const tx=db.transaction('clips','readwrite');for(const item of remove)tx.objectStore('clips').delete(item.key);}
  }catch{/* A full or unavailable cache must never prevent saving a dot. */}
}
async function removeCachedClip(key:string){try{const db=await openDatabase();if(db)db.transaction('clips','readwrite').objectStore('clips').delete(key);}catch{/* Durable copies remain authoritative. */}}
export function clipDataUrl(blob:Blob):Promise<string>{return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result));reader.onerror=()=>reject(reader.error);reader.readAsDataURL(blob);});}
const abortError=()=>new DOMException('Preview interrupted','AbortError');

/** One native character, one encoder, with immediate cancellation on interaction. */
export async function recordGalleryClip(native:NativeCharacterHandle,item:MotionAppearance,signal:AbortSignal):Promise<GalleryClip>{
  if(signal.aborted)throw abortError();
  const mime=galleryRecordingMime(type=>MediaRecorder.isTypeSupported(type));
  if(!mime)throw new Error('Video previews are unavailable.');
  const side=galleryPreviewSide(item.animation);
  const canvas=document.createElement('canvas');canvas.width=canvas.height=side;
  const context=canvas.getContext('2d',{alpha:false});if(!context)throw new Error('Preview canvas unavailable.');
  const channel=new MessageChannel(),id=`clip-${crypto.randomUUID()}`,parts:Blob[]=[];
  const stream=canvas.captureStream(20),recorder=new MediaRecorder(stream,{mimeType:mime,videoBitsPerSecond:700_000});
  const duration=galleryAnimation(item.animation)==='signature'?8000:galleryAnimation(item.animation)==='wave'?4800:6000;
  let began=0,poster='',size=0,closed=false,timer:ReturnType<typeof setTimeout>|undefined;
  let rejectRecording:(reason:unknown)=>void=()=>{};
  const stop=()=>{if(closed)return;closed=true;clearTimeout(timer);channel.port2.close();if(recorder.state!=='inactive')recorder.stop();stream.getTracks().forEach(track=>track.stop());void native.command({action:'preset-preview-stop',value:id}).catch(()=>{});};
  const cancel=()=>{rejectRecording(abortError());stop();};
  const done=new Promise<GalleryClip>((resolve,reject)=>{
    rejectRecording=reject;
    timer=setTimeout(()=>{reject(new Error('Preview recording timed out.'));stop();},25000);
    recorder.ondataavailable=event=>{if(event.data.size){size+=event.data.size;if(size>MAX_CLIP_BYTES){reject(new Error('Preview recording is too large.'));stop();}else parts.push(event.data);}};
    recorder.onerror=()=>{reject(new Error('Preview recording failed.'));stop();};
    recorder.onstop=()=>{if(!signal.aborted&&poster&&size>0&&size<=MAX_CLIP_BYTES)resolve({key:clipKey(item),video:new Blob(parts,{type:mime.split(';')[0]}),poster,createdAt:Date.now()});else reject(abortError());};
    channel.port2.onmessage=event=>{
      const image=event.data as ImageBitmap|null;if(!image){if(!closed)reject(new Error('Preview renderer stopped.'));return;}
      if(closed){image.close();return;}
      context.fillStyle='#181818';context.fillRect(0,0,side,side);context.drawImage(image,0,0);image.close();
      if(!began){
        const cover=document.createElement('canvas');cover.width=cover.height=512;cover.getContext('2d')?.drawImage(canvas,0,0,512,512);poster=cover.toDataURL('image/png');
        began=performance.now();recorder.start(500);
      }
      channel.port2.postMessage('next');
      if(performance.now()-began>=duration&&recorder.state==='recording')recorder.stop();
    };
    channel.port2.start();signal.addEventListener('abort',cancel,{once:true});
  });
  // Observe both promises immediately: aborting before first frame must never
  // leave a rejected recording promise or a live hidden renderer behind.
  const starting=native.command({action:'library-preview',value:id,state:decodeAppearance(item.appearance),animation:galleryAnimation(item.animation),port:channel.port1},[channel.port1]);
  try{const [,clip]=await Promise.all([starting,done]);return clip;}
  finally{signal.removeEventListener('abort',cancel);stop();}
}

type Job={item:MotionAppearance;listeners:Set<(clip:GalleryClip)=>void>;keep:boolean;};
/** Cache first. Missing previews share a single, interruptible background queue. */
export class GalleryMotionQueue{
  clips=new Map<string,GalleryClip>();
  remote=new RemoteMotionCache();
  private jobs=new Map<string,Job>();
  private failed=new Set<string>();
  private retained=new Map<string,string>();
  private controller?:AbortController;
  private running?:string;
  private timer?:ReturnType<typeof setTimeout>;
  private allowed=false;
  private ready=false;
  private disposed=false;
  private capturing?:Promise<GalleryClip>;
  private reading=new Map<string,Promise<GalleryClip|undefined>>();
  private saving=Promise.resolve();
  constructor(private options:{needRenderer(item:MotionAppearance):void;render(item:MotionAppearance,signal:AbortSignal):Promise<GalleryClip>;complete?(item:MotionAppearance,clip:GalleryClip):void;savedStorage?:SavedMotionStorage;read?:(key:string)=>Promise<GalleryClip|undefined>}){}
  private get storage(){return this.options.savedStorage??savedMotionStorage;}
  async cached(item:MotionAppearance){
    const key=clipKey(item),memory=this.clips.get(key);if(memory)return memory;
    let pending=this.reading.get(key);if(!pending){pending=(async()=>{const clip=await this.storage.get(key).catch(()=>undefined)??await(this.options.read??readClip)(key);if(clip)this.cache(clip);return clip;})().finally(()=>this.reading.delete(key));this.reading.set(key,pending);}return pending;
  }
  syncSaved(items:MotionAppearance[]){
    const next=new Map(items.filter(item=>item.id).map(item=>[item.id!,clipKey(item)]));
    for(const id of this.retained.keys())if(!next.has(id)||next.get(id)!==this.retained.get(id))this.release(id);
    this.retained=next;const keys=new Set(next.values());
    this.saving=this.saving.catch(()=>{}).then(async()=>{
      const current=new Set(this.retained.values());await this.storage.retain(current);
      for(const key of keys){if(!current.has(key))continue;if(await(this.storage.has?this.storage.has(key):this.storage.get(key))){void removeCachedClip(key);continue;}const cached=this.clips.get(key)??await(this.options.read??readClip)(key);if(cached&&[...this.retained.values()].includes(key)){await this.storage.put(cached);void removeCachedClip(key);}}
    }).catch(()=>{/* Private character data remains intact if media storage is full. */});
    return this.saving;
  }
  async rememberSaved(item:MotionAppearance,clip:GalleryClip){
    if(clip.key!==clipKey(item))throw new Error('The animation belongs to a different character.');
    if(item.id)this.retained.set(item.id,clip.key);this.publish(clip.key,clip);
    await this.saving;await this.storage.put(clip);void removeCachedClip(clip.key);
  }
  async waitForSaved(item:MotionAppearance):Promise<GalleryClip>{
    const cached=await this.cached(item);if(cached){await this.rememberSaved(item,cached);return cached;}
    this.failed.delete(clipKey(item));
    this.retain(item);
    return new Promise((resolve,reject)=>{let off=()=>{};const timer=setTimeout(()=>{off();reject(new Error('The animation could not finish preparing. Please try again.'));},45_000);off=this.watch(item,clip=>{clearTimeout(timer);off();void this.rememberSaved(item,clip).then(()=>resolve(clip),reject);});});
  }
  async pauseCaptures(){this.interrupt();await this.capturing?.catch(()=>{});}
  watch(item:MotionAppearance,listener:(clip:GalleryClip)=>void,keep=false){
    const key=clipKey(item);let subscribed=true;
    const cached=this.clips.get(key);if(cached){listener(cached);this.options.complete?.(item,cached);return()=>{};}
    let job=this.jobs.get(key);if(!job){job={item:{...item},listeners:new Set(),keep};this.jobs.set(key,job);void this.cached(item).then(clip=>{if(this.disposed||!clip)return;this.publish(key,clip);});}
    job.listeners.add(listener);job.keep||=keep;this.schedule();
    return()=>{if(!subscribed)return;subscribed=false;job!.listeners.delete(listener);if(!job!.keep&&!job!.listeners.size&&this.jobs.get(key)===job){this.jobs.delete(key);if(this.running===key)this.controller?.abort();}};
  }
  retain(item:MotionAppearance){
    if(item.id){if(this.retained.get(item.id)!==clipKey(item))this.release(item.id);this.retained.set(item.id,clipKey(item));}
    const unsubscribe=this.watch(item,()=>{},true);unsubscribe();
  }
  release(id:string){
    const key=this.retained.get(id);this.retained.delete(id);if(!key||[...this.retained.values()].includes(key))return;
    const job=this.jobs.get(key);if(!job)return;job.keep=false;if(!job.listeners.size){this.jobs.delete(key);if(this.running===key)this.controller?.abort();}
  }
  configure(allowed:boolean,ready:boolean){this.allowed=allowed;this.ready=ready;if(!allowed)this.controller?.abort();this.schedule();}
  interrupt(){this.allowed=false;clearTimeout(this.timer);this.controller?.abort();}
  private cache(clip:GalleryClip){this.clips.set(clip.key,clip);if(this.clips.size>48){const removable=[...this.clips.keys()].find(candidate=>![...this.retained.values()].includes(candidate));if(removable)this.clips.delete(removable);}}
  private publish(key:string,clip:GalleryClip){
    this.cache(clip);
    const job=this.jobs.get(key);this.jobs.delete(key);job?.listeners.forEach(listener=>listener(clip));if(job)this.options.complete?.(job.item,clip);
  }
  private schedule(){clearTimeout(this.timer);if(!this.disposed&&this.allowed&&!this.running)this.timer=setTimeout(()=>void this.pump(),700);}
  private async pump(){
    if(this.disposed||!this.allowed||this.running)return;
    const entry=[...this.jobs].find(([key])=>!this.failed.has(key));if(!entry)return;
    const [key,job]=entry;
    const cached=await this.cached(job.item);if(this.disposed||!this.allowed||!this.jobs.has(key))return;
    if(cached){this.publish(key,cached);this.schedule();return;}
    if(!this.ready){this.options.needRenderer(job.item);return;}
    this.running=key;const controller=this.controller=new AbortController();
    try{this.capturing=this.options.render(job.item,controller.signal);const clip=await this.capturing;if(!controller.signal.aborted&&!this.disposed){let durable=false;if([...this.retained.values()].includes(key))try{await this.storage.put(clip);durable=true;}catch{}this.publish(key,clip);if(durable)void removeCachedClip(key);else void writeClip(clip);}}
    catch(error){if(!controller.signal.aborted)this.failed.add(key);}
    finally{this.running=undefined;this.controller=undefined;this.capturing=undefined;this.schedule();}
  }
  dispose(){this.disposed=true;clearTimeout(this.timer);this.controller?.abort();this.remote.clear();this.jobs.clear();this.retained.clear();this.clips.clear();}
}
