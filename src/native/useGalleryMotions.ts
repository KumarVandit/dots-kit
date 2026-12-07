import {useEffect,useRef,useState,type RefObject} from 'react';
import {GalleryMotionQueue,recordGalleryClip,type GalleryClip,type MotionAppearance} from './gallery-motion.js';
import type {NativeCharacterHandle} from './NativeCharacter.js';

export function useGalleryMotions({enabled,ready,native,needRenderer,complete}:{enabled:boolean;ready:boolean;native:RefObject<NativeCharacterHandle|null>;needRenderer(item:MotionAppearance):void;complete(item:MotionAppearance,clip:GalleryClip):void}){
  const latest=useRef({needRenderer,complete});latest.current={needRenderer,complete};
  const [queue]=useState(()=>new GalleryMotionQueue({needRenderer:item=>latest.current.needRenderer(item),render:(item,signal)=>{if(!native.current)throw new Error('Renderer unavailable.');return recordGalleryClip(native.current,item,signal);},complete:(item,clip)=>latest.current.complete(item,clip)}));
  const configuration=useRef({enabled,ready});configuration.current={enabled,ready};
  const quietUntil=useRef(0),resume=useRef<ReturnType<typeof setTimeout>|undefined>(undefined);
  useEffect(()=>{
    const reduced=matchMedia('(prefers-reduced-motion: reduce)');
    const configure=()=>{const current=configuration.current;queue.configure(current.enabled&&Date.now()>=quietUntil.current&&!document.hidden&&!reduced.matches&&typeof MediaRecorder!=='undefined',current.ready);};
    const interrupt=()=>{quietUntil.current=Date.now()+850;queue.interrupt();clearTimeout(resume.current);resume.current=setTimeout(configure,860);};
    document.addEventListener('pointerdown',interrupt,{capture:true,passive:true});
    document.addEventListener('wheel',interrupt,{capture:true,passive:true});
    document.addEventListener('keydown',interrupt,{capture:true,passive:true});
    document.addEventListener('scroll',interrupt,{capture:true,passive:true});
    document.addEventListener('visibilitychange',configure);reduced.addEventListener('change',configure);
    configure();return()=>{clearTimeout(resume.current);document.removeEventListener('pointerdown',interrupt,true);document.removeEventListener('wheel',interrupt,true);document.removeEventListener('keydown',interrupt,true);document.removeEventListener('scroll',interrupt,true);document.removeEventListener('visibilitychange',configure);reduced.removeEventListener('change',configure);queue.configure(false,false);};
  },[queue]);
  useEffect(()=>{const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;queue.configure(enabled&&Date.now()>=quietUntil.current&&!document.hidden&&!reduced&&typeof MediaRecorder!=='undefined',ready);},[queue,enabled,ready]);
  // App teardown owns the native renderer too; never retain a recorder across it.
  useEffect(()=>()=>{queue.interrupt();queue.remote.clear();},[queue]);
  return queue;
}
