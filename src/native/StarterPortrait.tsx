import {createContext,memo,useContext,useEffect,useMemo,useRef,useState,type ReactNode} from 'react';
import landingPresets from '../../public/dots-kit/landing-presets.json';
import {galleryPreviewScale,isWideGalleryMotion} from './gallery-animation.js';
import {catalogMedia} from './catalog-media.js';
import {GalleryVideoPool,galleryVideoReady,galleryVideoComplete} from './gallery-playback.js';
import {GalleryViewport} from './gallery-visibility.js';
import type {LibraryTab} from './LibraryTabs.js';
import {type GalleryClip,type GalleryMotionQueue,type MotionAppearance,clipKey} from './gallery-motion.js';

const starterIds=new Set(landingPresets.map(preset=>preset.id));
const MotionContext=createContext<{allowed:boolean;queue?:GalleryMotionQueue;viewport?:GalleryViewport;players?:GalleryVideoPool}>({allowed:false});
function resumeVideo(player:HTMLVideoElement){if(!galleryVideoReady(player))return;player.muted=true;player.defaultMuted=true;player.playsInline=true;void player.play().catch(()=>{/* A trusted gallery gesture or canplay retries blocked autoplay. */});}

/** Keep the lossless poster alive on a cold connection. Transform-only motion
 * runs on the compositor; the native clip takes over without moving the card. */
function usePosterMotion(element:React.RefObject<HTMLElement|null>,identity:string,active:boolean,ready:boolean){
  const animation=useRef<Animation>(undefined);
  useEffect(()=>{
    const target=element.current;if(!target)return;
    const current=animation.current?getComputedStyle(target).transform:'none';
    animation.current?.cancel();animation.current=undefined;
    if(!active)return;
    if(ready){if(current!=='none')animation.current=target.animate([{transform:current},{transform:'none'}],{duration:240,easing:'ease-out'});return;}
    let seed=2166136261;for(let i=0;i<identity.length;i++)seed=Math.imul(seed^identity.charCodeAt(i),16777619);seed>>>=0;
    const poses=[['translateY(1px) rotate(-.5deg)','translateY(-2px) rotate(.5deg)'],['translateY(1px)','translateY(-3px)'],['rotate(-.7deg)','rotate(.7deg)']][seed%3];
    const duration=3600+seed%1800;
    const motion=target.animate([{transform:poses[0]},{transform:poses[1]},{transform:poses[0]}],{duration,iterations:Infinity,easing:'ease-in-out'});
    motion.currentTime=(Date.now()+seed)%duration;animation.current=motion;
  },[element,identity,active,ready]);
  useEffect(()=>()=>animation.current?.cancel(),[]);
}

/** A shared playback policy for each collection, with no work per video frame. */
export function MotionGallery({collection,active,moving,queue,children}:{collection:LibraryTab;active:boolean;moving:boolean;queue:GalleryMotionQueue;children:ReactNode}){
  const root=useRef<HTMLDivElement>(null);
  const [viewport]=useState(()=>new GalleryViewport());
  const [players]=useState(()=>new GalleryVideoPool());
  useEffect(()=>()=>viewport.dispose(),[viewport]);
  const [permitted,setPermitted]=useState(false);
  useEffect(()=>{const motion=matchMedia('(prefers-reduced-motion: reduce)');const update=()=>setPermitted(!motion.matches&&!document.hidden);update();motion.addEventListener('change',update);document.addEventListener('visibilitychange',update);return()=>{motion.removeEventListener('change',update);document.removeEventListener('visibilitychange',update);};},[]);
  const allowed=active&&!moving&&permitted;
  const context=useMemo(()=>({allowed,queue,viewport,players}),[allowed,queue,viewport,players]);
  useEffect(()=>{const element=root.current;if(!element||!allowed)return;const resume=()=>{for(const player of element.querySelectorAll<HTMLVideoElement>('video[data-visible="true"]'))resumeVideo(player);};element.addEventListener('pointerup',resume,{capture:true,passive:true});element.addEventListener('keydown',resume,true);return()=>{element.removeEventListener('pointerup',resume,true);element.removeEventListener('keydown',resume,true);};},[allowed]);
  return <div ref={root} className="native-library-content" id={`library-panel-${collection}`} role="tabpanel" aria-labelledby={`library-tab-${collection}`} aria-hidden={!active} inert={!active}>
    <MotionContext value={context}>{children}</MotionContext>
  </div>;
}

/** Full-quality posters first; nearby players warm before a card enters view. */
export const GalleryPortrait=memo(function GalleryPortrait({thumbnail,starterId,item,motion,motionPoster,priority=Boolean(starterId&&starterIds.has(starterId))}:{thumbnail:string;starterId?:string;item?:MotionAppearance;motion?:string;motionPoster?:string;priority?:boolean}){
  const element=useRef<HTMLSpanElement>(null),video=useRef<HTMLVideoElement>(null);
  const {allowed,queue,viewport,players}=useContext(MotionContext);
  const [{visible,warm},setVisibility]=useState({visible:false,warm:false}),[lease,setLease]=useState<{mounted:boolean;preload:'auto'|'metadata'}>({mounted:false,preload:'metadata'}),[playing,setPlaying]=useState(false),[running,setRunning]=useState(false),[failed,setFailed]=useState(false),[clip,setClip]=useState<GalleryClip>();
  const registration=useRef<ReturnType<GalleryVideoPool['watch']>>(undefined);
  const [localUrl,setLocalUrl]=useState<string>();
  const [loadedCover,setLoadedCover]=useState('');
  const media=catalogMedia(starterId);
  const key=item?clipKey(item):media?.video??thumbnail;
  const [cover,setCover]=useState(()=>({src:media?.poster??motionPoster??thumbnail,inset:Boolean(item&&!motionPoster&&!media)}));
  useEffect(()=>{setClip(undefined);setPlaying(false);setRunning(false);setFailed(false);},[key,motion]);
  // Observe the static card, so poster motion cannot toggle visibility at an edge.
  useEffect(()=>{const target=element.current?.parentElement;if(target&&viewport)return viewport.watch(target,setVisibility);},[viewport]);
  useEffect(()=>{if(item&&!media&&!motion&&allowed&&warm&&queue)return queue.watch(item,setClip);},[key,media?.video,motion,allowed,warm,queue]);
  useEffect(()=>{if(!clip){setLocalUrl(undefined);return;}const url=URL.createObjectURL(clip.video);setLocalUrl(url);return()=>URL.revokeObjectURL(url);},[clip]);
  const source=media?.video??motion??localUrl;
  usePosterMotion(element,key,allowed&&(visible||warm),running);
  const poster=media?.poster??clip?.poster??motionPoster??thumbnail;
  useEffect(()=>{const inset=Boolean(item&&!clip&&!motionPoster&&!media);if(poster===cover.src&&inset===cover.inset)return;if(!poster){setCover({src:'',inset});return;}let active=true;const image=new Image();image.src=poster;void image.decode().then(()=>{if(active)setCover({src:poster,inset});}).catch(()=>{});return()=>{active=false;};},[poster,key]);
  useEffect(()=>{if(!source||!players||failed)return;const handle=players.watch(setLease);registration.current=handle;return()=>{handle.release();registration.current=undefined;setLease({mounted:false,preload:'metadata'});};},[players,source,failed]);
  useEffect(()=>{const target=element.current,root=target?.closest('.native-library-content');const bounds=target?.getBoundingClientRect(),viewport=root?.getBoundingClientRect();const distance=bounds&&viewport?Math.max(0,viewport.top-bounds.bottom,bounds.top-viewport.bottom):Infinity;registration.current?.update({visible:allowed&&visible,warm:allowed&&warm,distance});},[allowed,visible,warm,source,failed]);
  useEffect(()=>{if(!lease.mounted){setPlaying(false);setRunning(false);}const player=video.current;if(!player)return;if(allowed&&visible&&!failed)resumeVideo(player);else player.pause();return()=>player.pause();},[allowed,visible,lease.mounted,failed,source]);
  const prepare=(player:HTMLVideoElement)=>{const ready=galleryVideoReady(player);registration.current?.ready(ready,galleryVideoComplete(player));if(ready&&allowed&&visible)resumeVideo(player);};
  return <span ref={element} data-motion-ready={playing||undefined} data-motion-wide={item&&isWideGalleryMotion(item.animation)||undefined} className={`native-preset-portrait${source||item?' native-motion-portrait':''}`}>
    {cover.src?<img src={cover.src} style={{visibility:loadedCover===cover.src?'visible':'hidden',...(cover.inset?{transform:`scale(${galleryPreviewScale(item?.animation)})`}:{})}} onLoad={()=>setLoadedCover(cover.src)} alt="" loading={priority||warm?'eager':'lazy'} fetchPriority={priority||warm?'high':'low'} decoding="async" draggable={false} width={512} height={512}/>:<span className="native-preset-loading"/>}
    {source&&lease.mounted&&!failed&&<video key={source} ref={video} src={source} className={playing?'is-playing':undefined} muted loop playsInline data-visible={visible&&allowed} data-warm={warm} preload={lease.preload} aria-hidden="true" tabIndex={-1} disablePictureInPicture draggable={false} onCanPlay={event=>prepare(event.currentTarget)} onProgress={event=>prepare(event.currentTarget)} onLoadedData={event=>prepare(event.currentTarget)} onPlaying={()=>{setPlaying(true);setRunning(true);}} onPause={()=>setRunning(false)} onWaiting={()=>setRunning(false)} onError={()=>{setPlaying(false);setRunning(false);setFailed(true);}}/>}
  </span>;
});
