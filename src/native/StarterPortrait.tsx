import {createContext,memo,useContext,useEffect,useLayoutEffect,useMemo,useRef,useState,type ReactNode} from 'react';
import landingPresets from '../../public/dots-kit/landing-presets.json';
import {galleryPreviewScale,isWideGalleryMotion} from './gallery-animation.js';
import {catalogMedia,galleryDeliverySide} from './catalog-media.js';
import {GalleryVideoPool,galleryVideoReady} from './gallery-playback.js';
import {GalleryViewport} from './gallery-visibility.js';
import type {LibraryTab} from './LibraryTabs.js';
import {type GalleryClip,type GalleryMotionQueue,type MotionAppearance,clipKey,readClip} from './gallery-motion.js';
import type {RemoteMotionCache} from './remote-motion-cache.js';

const starterIds=new Set(landingPresets.map(preset=>preset.id));
const MotionContext=createContext<{allowed:boolean;warming:boolean;side?:320|384|512;queue?:GalleryMotionQueue;viewport?:GalleryViewport;players?:GalleryVideoPool}>({allowed:false,warming:false});
function resumeVideo(player:HTMLVideoElement){if(!galleryVideoReady(player))return;player.muted=true;player.defaultMuted=true;player.playsInline=true;void player.play().catch(()=>{/* A trusted gallery gesture or canplay retries blocked autoplay. */});}

/** A shared playback policy for each collection, with no work per video frame. */
export function MotionGallery({collection,active,moving,queue,backgroundReady=false,onPrepared,children}:{collection:LibraryTab;active:boolean;moving:boolean;queue:GalleryMotionQueue;backgroundReady?:boolean;onPrepared?:()=>void;children:ReactNode}){
  const root=useRef<HTMLDivElement>(null);
  const [viewport]=useState(()=>new GalleryViewport());
  const [players]=useState(()=>new GalleryVideoPool());
  const [side,setSide]=useState<320|384|512>();
  useLayoutEffect(()=>{const target=root.current;if(!target)return;const measure=()=>{const width=target.querySelector('.native-preset-portrait')?.getBoundingClientRect().width;if(width)setSide(galleryDeliverySide(width,devicePixelRatio));};measure();const observer=new ResizeObserver(measure);observer.observe(target);window.addEventListener('resize',measure,{passive:true});return()=>{observer.disconnect();window.removeEventListener('resize',measure);};},[children]);
  useEffect(()=>()=>viewport.dispose(),[viewport]);
  const [permitted,setPermitted]=useState(()=>typeof document!=='undefined'&&!document.hidden&&!matchMedia('(prefers-reduced-motion: reduce)').matches);
  useEffect(()=>{const motion=matchMedia('(prefers-reduced-motion: reduce)');const update=()=>setPermitted(!motion.matches&&!document.hidden);update();motion.addEventListener('change',update);document.addEventListener('visibilitychange',update);return()=>{motion.removeEventListener('change',update);document.removeEventListener('visibilitychange',update);};},[]);
  const allowed=active&&!moving&&permitted;
  const warming=(active||backgroundReady)&&!moving&&permitted;
  const context=useMemo(()=>({allowed,warming,side,queue,viewport,players}),[allowed,warming,side,queue,viewport,players]);
  const prepared=()=>{if(!allowed||!onPrepared)return;const videos=[...root.current!.querySelectorAll<HTMLVideoElement>('video[data-visible="true"]')];if(videos.length&&videos.every(player=>player.readyState>=2))onPrepared();};
  useEffect(()=>{const element=root.current;if(!element||!allowed)return;const resume=()=>{for(const player of element.querySelectorAll<HTMLVideoElement>('video[data-visible="true"]'))resumeVideo(player);};element.addEventListener('pointerup',resume,{capture:true,passive:true});element.addEventListener('keydown',resume,true);return()=>{element.removeEventListener('pointerup',resume,true);element.removeEventListener('keydown',resume,true);};},[allowed]);
  return <div ref={root} onLoadedDataCapture={prepared} onCanPlayCapture={prepared} className="native-library-content" id={`library-panel-${collection}`} role="tabpanel" aria-labelledby={`library-tab-${collection}`} aria-hidden={!active} inert={!active}>
    <MotionContext value={context}>{children}</MotionContext>
  </div>;
}

/** Full-quality posters first; nearby players warm before a card enters view. */
export const GalleryPortrait=memo(function GalleryPortrait({thumbnail,starterId,item,motion,motionPoster,prewarm=false,priority=Boolean(starterId&&starterIds.has(starterId))}:{thumbnail:string;starterId?:string;item?:MotionAppearance;motion?:string;motionPoster?:string;prewarm?:boolean;priority?:boolean}){
  const element=useRef<HTMLSpanElement>(null),video=useRef<HTMLVideoElement>(null);
  const {allowed,warming,side,queue,viewport,players}=useContext(MotionContext);
  const [{visible,warm},setVisibility]=useState({visible:false,warm:false}),[lease,setLease]=useState<{mounted:boolean;preload:'auto'|'metadata'}>({mounted:false,preload:'metadata'}),[shownSource,setShownSource]=useState<string>(),[failed,setFailed]=useState(false),[clip,setClip]=useState<GalleryClip>();
  const registration=useRef<ReturnType<GalleryVideoPool['watch']>>(undefined);
  const [local,setLocal]=useState<{movie:Blob;source:string}>();
  const [remote,setRemote]=useState<{source:string;blob:Blob}>();
  const remoteRequest=useRef<ReturnType<RemoteMotionCache['watch']>>(undefined);
  const [loadedCover,setLoadedCover]=useState('');
  const media=catalogMedia(starterId);
  const key=item?clipKey(item):media?.video??thumbnail;
  const [cover,setCover]=useState(()=>({src:media?.poster??motionPoster??thumbnail,inset:Boolean(item&&!motionPoster&&!media)}));
  useEffect(()=>{setClip(undefined);setShownSource(undefined);setFailed(false);},[key,motion]);
  // Visibility belongs to the card; decoding and playback never move its bounds.
  useEffect(()=>{const target=element.current?.parentElement;if(target&&viewport)return viewport.watch(target,setVisibility);},[viewport]);
  useEffect(()=>{if(item&&!media&&!motion&&allowed&&visible&&queue)return queue.watch(item,next=>setClip(current=>current?.key===next.key?current:next));},[key,media?.video,motion,allowed,visible,queue]);
  const mayPrepare=warming&&(warm||visible||prewarm);
  useEffect(()=>{if(!item||media||motion||!mayPrepare)return;let active=true;void(queue?queue.cached(item):readClip(key)).then(cached=>{if(active&&cached)setClip(current=>current?.key===cached.key?current:cached);});return()=>{active=false;};},[key,media?.video,motion,mayPrepare,queue]);
  useEffect(()=>{if(!motion||media||!queue||!mayPrepare)return;const release=queue.remote.watch(motion,blob=>setRemote(current=>current?.source===motion?current:{source:motion,blob}),allowed&&visible?0:allowed?1:2);remoteRequest.current=release;return()=>{release();remoteRequest.current=undefined;};},[motion,media?.video,queue,mayPrepare]);
  useEffect(()=>{remoteRequest.current?.prioritize(allowed&&visible?0:allowed?1:2);},[allowed,visible]);
  const movie=motion?(remote?.source===motion?remote.blob:undefined):clip?.video;
  useEffect(()=>{if(!movie){setLocal(undefined);return;}const url=URL.createObjectURL(movie);setLocal({movie,source:url});return()=>URL.revokeObjectURL(url);},[movie]);
  const source=media?(side===undefined?undefined:side===320?media.compact?.video??media.preview?.video??media.video:side===384?media.preview?.video??media.video:media.video):(local?.movie===movie?local?.source:undefined);
  const painted=Boolean(source&&shownSource===source);
  const latest=useRef({allowed,visible});latest.current={allowed,visible};
  const firstFrame=useRef<{player:HTMLVideoElement;handle:number}>(undefined),firstPainted=useRef<HTMLVideoElement>(undefined);
  useEffect(()=>()=>{const pending=firstFrame.current;if(pending)pending.player.cancelVideoFrameCallback(pending.handle);firstFrame.current=undefined;firstPainted.current=undefined;},[source,lease.mounted]);
  const reveal=(player:HTMLVideoElement)=>{
    if(firstFrame.current?.player===player||firstPainted.current===player||player.readyState<2)return;
    const present=()=>{if(video.current!==player)return;firstPainted.current=player;setShownSource(player.getAttribute('src')??undefined);if(!latest.current.allowed||!latest.current.visible)player.pause();};
    if(typeof player.requestVideoFrameCallback==='function'){firstFrame.current={player,handle:player.requestVideoFrameCallback(present)};}else present();
  };
  const poster=media?.poster??clip?.poster??motionPoster??thumbnail;
  useEffect(()=>{const inset=Boolean(item&&!clip&&!motionPoster&&!media);if(poster===cover.src&&inset===cover.inset)return;if(!poster){setCover({src:'',inset});return;}let active=true;const image=new Image();image.src=poster;void image.decode().then(()=>{if(active)setCover({src:poster,inset});}).catch(()=>{});return()=>{active=false;};},[poster,key]);
  useEffect(()=>{if(!source||!players||failed)return;const handle=players.watch(setLease);registration.current=handle;return()=>{handle.release();registration.current=undefined;setLease({mounted:false,preload:'metadata'});};},[players,source,failed]);
  useEffect(()=>{const target=element.current?.parentElement;registration.current?.update({visible:allowed&&visible,warm:warming&&(warm||prewarm),distance:()=>prewarm?900:target&&viewport?viewport.distance(target):Infinity});},[allowed,warming,visible,warm,prewarm,source,failed,viewport]);
  useEffect(()=>{if(!lease.mounted){setShownSource(undefined);}const player=video.current;if(!player)return;if(allowed&&visible&&!failed)resumeVideo(player);else player.pause();return()=>player.pause();},[allowed,visible,lease.mounted,failed,source]);
  const prepare=(player:HTMLVideoElement)=>{
    const ready=galleryVideoReady(player);registration.current?.ready(ready);
    if(!allowed||!visible){if(player.readyState>=2){firstPainted.current=player;setShownSource(player.getAttribute('src')??undefined);}player.pause();return;}
    if(player.readyState>=2)reveal(player);if(ready&&allowed)resumeVideo(player);
  };
  return <span ref={element} data-motion-ready={painted||undefined} data-motion-wide={item&&isWideGalleryMotion(item.animation)||undefined} className={`native-preset-portrait${source||item?' native-motion-portrait':''}`}>
    {cover.src?<img src={cover.src} style={{visibility:!painted&&loadedCover===cover.src?'visible':'hidden',...(cover.inset?{transform:`scale(${galleryPreviewScale(item?.animation)})`}:{})}} onLoad={()=>setLoadedCover(cover.src)} alt="" loading={priority||warm?'eager':'lazy'} fetchPriority="low" decoding="async" draggable={false} width={512} height={512}/>:<span className="native-preset-loading"/>}
    {source&&lease.mounted&&!failed&&<video key={source} ref={video} src={source} className={painted?'is-playing':undefined} muted loop playsInline data-visible={visible&&allowed} data-warm={warm} preload={lease.preload} aria-hidden="true" tabIndex={-1} disablePictureInPicture draggable={false} onCanPlay={event=>prepare(event.currentTarget)} onProgress={event=>prepare(event.currentTarget)} onLoadedData={event=>prepare(event.currentTarget)} onPlaying={event=>reveal(event.currentTarget)} onError={()=>{setShownSource(undefined);setFailed(true);}}/>}
  </span>;
});
