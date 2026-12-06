import {createContext,memo,useContext,useEffect,useMemo,useRef,useState,type ReactNode} from 'react';
import landingPresets from '../../public/dots-kit/landing-presets.json';
import {galleryPreviewScale,isWideGalleryMotion} from './gallery-animation.js';
import {catalogMedia} from './catalog-media.js';
import {alignGalleryVideo} from './gallery-playback.js';
import {GalleryViewport} from './gallery-visibility.js';
import type {LibraryTab} from './LibraryTabs.js';
import {type GalleryClip,type GalleryMotionQueue,type MotionAppearance,clipKey} from './gallery-motion.js';

const starterIds=new Set(landingPresets.map(preset=>preset.id));
const MotionContext=createContext<{allowed:boolean;queue?:GalleryMotionQueue;viewport?:GalleryViewport}>({allowed:false});
function resumeVideo(player:HTMLVideoElement){if(player.readyState<2||player.seeking)return;player.muted=true;player.defaultMuted=true;player.playsInline=true;void player.play().catch(()=>{/* A trusted gallery gesture or canplay retries blocked autoplay. */});}

/** A shared playback policy for each collection, with no work per video frame. */
export function MotionGallery({collection,active,moving,queue,children}:{collection:LibraryTab;active:boolean;moving:boolean;queue:GalleryMotionQueue;children:ReactNode}){
  const root=useRef<HTMLDivElement>(null);
  const [viewport]=useState(()=>new GalleryViewport());
  useEffect(()=>()=>viewport.dispose(),[viewport]);
  const [permitted,setPermitted]=useState(false);
  useEffect(()=>{const motion=matchMedia('(prefers-reduced-motion: reduce)');const update=()=>setPermitted(!motion.matches&&!document.hidden);update();motion.addEventListener('change',update);document.addEventListener('visibilitychange',update);return()=>{motion.removeEventListener('change',update);document.removeEventListener('visibilitychange',update);};},[]);
  const allowed=active&&!moving&&permitted;
  const context=useMemo(()=>({allowed,queue,viewport}),[allowed,queue,viewport]);
  useEffect(()=>{const element=root.current;if(!element||!allowed)return;const resume=()=>{for(const player of element.querySelectorAll<HTMLVideoElement>('video[data-visible="true"]'))resumeVideo(player);};element.addEventListener('pointerup',resume,{capture:true,passive:true});element.addEventListener('keydown',resume,true);return()=>{element.removeEventListener('pointerup',resume,true);element.removeEventListener('keydown',resume,true);};},[allowed]);
  return <div ref={root} className="native-library-content" id={`library-panel-${collection}`} role="tabpanel" aria-labelledby={`library-tab-${collection}`} aria-hidden={!active} inert={!active}>
    <MotionContext value={context}>{children}</MotionContext>
  </div>;
}

/** Full-quality posters first; nearby players warm before a card enters view. */
export const GalleryPortrait=memo(function GalleryPortrait({thumbnail,starterId,item,motion,motionPoster,priority=Boolean(starterId&&starterIds.has(starterId))}:{thumbnail:string;starterId?:string;item?:MotionAppearance;motion?:string;motionPoster?:string;priority?:boolean}){
  const element=useRef<HTMLSpanElement>(null),video=useRef<HTMLVideoElement>(null);
  const {allowed,queue,viewport}=useContext(MotionContext);
  const [{visible,warm,nearby},setVisibility]=useState({visible:false,warm:false,nearby:false}),[requested,setRequested]=useState(false),[playing,setPlaying]=useState(false),[failed,setFailed]=useState(false),[clip,setClip]=useState<GalleryClip>();
  const [localUrl,setLocalUrl]=useState<string>();
  const [loadedCover,setLoadedCover]=useState('');
  const media=catalogMedia(starterId);
  const key=item?clipKey(item):media?.video??thumbnail;
  const [cover,setCover]=useState(()=>({src:media?.poster??motionPoster??thumbnail,inset:Boolean(item&&!motionPoster&&!media)}));
  useEffect(()=>{setClip(undefined);setRequested(false);setPlaying(false);setFailed(false);},[key,motion]);
  useEffect(()=>{const target=element.current;if(target&&viewport)return viewport.watch(target,setVisibility);},[viewport]);
  useEffect(()=>{if(item&&!media&&!motion&&allowed&&visible&&queue)return queue.watch(item,setClip);},[key,media?.video,motion,allowed,visible,queue]);
  useEffect(()=>{if(!clip){setLocalUrl(undefined);return;}const url=URL.createObjectURL(clip.video);setLocalUrl(url);return()=>URL.revokeObjectURL(url);},[clip]);
  const source=media?.video??motion??localUrl;
  const poster=media?.poster??clip?.poster??motionPoster??thumbnail;
  useEffect(()=>{const inset=Boolean(item&&!clip&&!motionPoster&&!media);if(poster===cover.src&&inset===cover.inset)return;if(!poster){setCover({src:'',inset});return;}let active=true;const image=new Image();image.src=poster;void image.decode().then(()=>{if(active)setCover({src:poster,inset});}).catch(()=>{});return()=>{active=false;};},[poster,key]);
  useEffect(()=>{if(!nearby){const timer=setTimeout(()=>{setRequested(false);setPlaying(false);},300);return()=>clearTimeout(timer);}if(source&&allowed&&!failed)setRequested(true);},[source,allowed,nearby,failed]);
  useEffect(()=>{const player=video.current;if(!player)return;if(allowed&&!failed){if(warm||visible)alignGalleryVideo(player,key,media?1:undefined);if(visible)resumeVideo(player);else player.pause();}else player.pause();return()=>player.pause();},[allowed,visible,warm,requested,failed,source,key]);
  return <span ref={element} data-motion-wide={item&&isWideGalleryMotion(item.animation)||undefined} className={`native-preset-portrait${source||item?' native-motion-portrait':''}`}>
    {cover.src?<img src={cover.src} style={{visibility:loadedCover===cover.src?'visible':'hidden',...(cover.inset?{transform:`scale(${galleryPreviewScale(item?.animation)})`}:{})}} onLoad={()=>setLoadedCover(cover.src)} alt="" loading={priority?'eager':'lazy'} decoding="async" draggable={false} width={512} height={512}/>:<span className="native-preset-loading"/>}
    {source&&requested&&!failed&&<video key={source} ref={video} src={source} className={playing?'is-playing':undefined} muted loop playsInline data-visible={visible} data-warm={warm} preload={visible?'auto':'metadata'} aria-hidden="true" tabIndex={-1} disablePictureInPicture draggable={false} onLoadedMetadata={event=>{if(allowed&&warm){alignGalleryVideo(event.currentTarget,key,media?1:undefined);if(visible)resumeVideo(event.currentTarget);}}} onSeeked={event=>{if(allowed&&visible)resumeVideo(event.currentTarget);}} onCanPlay={event=>{if(allowed&&visible)resumeVideo(event.currentTarget);}} onLoadedData={event=>{if(allowed&&visible)resumeVideo(event.currentTarget);}} onPlaying={()=>setPlaying(true)} onError={()=>{setPlaying(false);setFailed(true);}}/>}
  </span>;
});
