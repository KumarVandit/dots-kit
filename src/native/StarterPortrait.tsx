import {createContext,useContext,useEffect,useRef,useState,type ReactNode} from 'react';
import landingPresets from '../../public/dots-kit/landing-presets.json';

const starterIds=new Set(landingPresets.map(preset=>preset.id));
const MotionContext=createContext(false);

/** One playback policy for the whole collection, never work on every frame. */
export function StarterGallery({active,moving,children}:{active:boolean;moving:boolean;children:ReactNode}){
  const root=useRef<HTMLDivElement>(null);
  const [scrolling,setScrolling]=useState(false);
  const [permitted,setPermitted]=useState(false);
  useEffect(()=>{
    const motion=matchMedia('(prefers-reduced-motion: reduce)');
    const update=()=>setPermitted(!motion.matches&&!document.hidden);
    update();motion.addEventListener('change',update);document.addEventListener('visibilitychange',update);
    return()=>{motion.removeEventListener('change',update);document.removeEventListener('visibilitychange',update);};
  },[]);
  useEffect(()=>{
    const element=root.current;if(!element)return;
    let settled:ReturnType<typeof setTimeout>;
    const pause=()=>{setScrolling(true);clearTimeout(settled);settled=setTimeout(()=>setScrolling(false),160);};
    element.addEventListener('scroll',pause,{passive:true});
    return()=>{element.removeEventListener('scroll',pause);clearTimeout(settled);};
  },[]);
  return <div ref={root} className="native-library-content" id="library-panel-characters" role="tabpanel" aria-labelledby="library-tab-characters" aria-hidden={!active} inert={!active}>
    <MotionContext value={active&&!moving&&!scrolling&&permitted}>{children}</MotionContext>
  </div>;
}

/** Baked native motion avoids a separate WebGL engine for every gallery tile. */
export function StarterPortrait({id,thumbnail}:{id:string;thumbnail:string}){
  const element=useRef<HTMLSpanElement>(null),video=useRef<HTMLVideoElement>(null);
  const allowed=useContext(MotionContext);
  const [visible,setVisible]=useState(false),[requested,setRequested]=useState(false),[playing,setPlaying]=useState(false),[failed,setFailed]=useState(false);
  const animated=starterIds.has(id),base=`/dots-kit/motions/v1/${id}`;
  useEffect(()=>{
    const target=element.current;if(!target||!animated)return;
    const observer=new IntersectionObserver(([entry])=>setVisible(entry.isIntersecting&&entry.intersectionRatio>.05),{root:target.closest('.native-library-content'),threshold:[0,.05]});
    observer.observe(target);return()=>observer.disconnect();
  },[animated]);
  useEffect(()=>{if(allowed&&visible&&animated&&!failed)setRequested(true);},[allowed,visible,animated,failed]);
  useEffect(()=>{
    const player=video.current;if(!player)return;
    if(allowed&&visible&&!failed){void player.play().catch(()=>{/* Low power/autoplay restrictions keep the poster. */});}
    else player.pause();
    return()=>player.pause();
  },[allowed,visible,requested,failed]);
  return <span ref={element} className={`native-preset-portrait${animated?' native-motion-portrait':''}`}>
    <img src={animated?`${base}.webp`:thumbnail} alt="" draggable={false} width={512} height={512}/>
    {animated&&requested&&!failed&&<video ref={video} src={`${base}.mp4`} className={playing?'is-playing':undefined} muted loop playsInline preload="none" aria-hidden="true" tabIndex={-1} disablePictureInPicture draggable={false} onPlaying={()=>setPlaying(true)} onError={()=>{setPlaying(false);setFailed(true);}}/>}
  </span>;
}
