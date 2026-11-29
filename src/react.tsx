'use client';
import {forwardRef,useEffect,useImperativeHandle,useRef,useState,type CSSProperties} from 'react';
import {createDot,loadAppearance,defaultView, type DotHandle, type DotOptions, type DotActivity} from './index.js';
export {Category,Activity,loadAppearance,loadCatalog,encodeAppearance,decodeAppearance} from './index.js';
export type {DotHandle,InspectionView,DotPreview,DotCatalog as Catalog,DotPreset as Preset} from './types.js';
export interface DotProps extends DotOptions {
 className?:string; style?:CSSProperties; activity?:DotActivity;
 onReady?:(dot:DotHandle)=>void;
}

/** A sized SSR-safe host with the same handle as createDot. */
export const Dot=forwardRef<DotHandle,DotProps>(function Dot(props,ref){
 const host=useRef<HTMLDivElement>(null),instance=useRef<DotHandle|null>(null),pending=useRef<Promise<DotHandle>|null>(null);
 const latest=useRef(props);latest.current=props;
 const revision=useRef(0),[status,setStatus]=useState<'loading'|'ready'|'error'>('loading');
 const ready=()=>pending.current??Promise.reject(new Error('The character is not mounted.'));
 useImperativeHandle(ref,()=>({
  select:(category,id)=>ready().then(dot=>dot.select(category,id)),
  accessoryColor:(accessory,id)=>ready().then(dot=>dot.accessoryColor(accessory,id)),
  restore:appearance=>ready().then(dot=>dot.restore(appearance)),
  reaction:kind=>ready().then(dot=>dot.reaction(kind)),
  snapshot:()=>ready().then(dot=>dot.snapshot()),
  state:()=>{if(!instance.current)throw new Error('The character is not ready.');return instance.current.state();},
  setView:view=>{if(instance.current)instance.current.setView(view);else void ready().then(dot=>dot.setView(view)).catch(error=>latest.current.onError?.(error.message));},
  setActivity:activity=>ready().then(dot=>dot.setActivity(activity)),
  destroy:()=>instance.current?.destroy(),
  color:(hex,target)=>ready().then(dot=>dot.color(hex,target)),
 }),[]);
 useEffect(()=>{
  const element=host.current;if(!element)return;
  let disposed=false,reported=false;setStatus('loading');
  const report=(message:string)=>{if(disposed||reported)return;reported=true;setStatus('error');latest.current.onError?.(message);};
  const request=createDot(element,{...latest.current,
   onChange:(state,preview)=>latest.current.onChange?.(state,preview),
   onViewChange:view=>latest.current.onViewChange?.(view),onError:report,
  });pending.current=request;
  void request.then(dot=>{if(disposed){dot.destroy();return;}instance.current=dot;setStatus('ready');latest.current.onReady?.(dot);}).catch(error=>report(error instanceof Error?error.message:String(error)));
  return()=>{disposed=true;instance.current?.destroy();instance.current=null;if(pending.current===request)pending.current=null;void request.then(dot=>dot.destroy(),()=>{});};
 },[props.assetsBase]);
 useEffect(()=>{const version=++revision.current;let disposed=false;const source=props.appearance?.slice();void ready().then(async dot=>{
   const state=source??await loadAppearance(props.preset,props.assetsBase);
   if(disposed||version!==revision.current)return;const current=dot.state();if(current.length===state.length&&current.every((byte,index)=>byte===state[index]))return;
   if(!await dot.restore(state))throw new Error('This appearance is unavailable.');
 }).catch(error=>{if(!disposed)latest.current.onError?.(error.message);});return()=>{disposed=true;};},[props.preset,props.appearance,props.assetsBase]);
 useEffect(()=>{if(!props.view)return;let disposed=false;void ready().then(dot=>{if(!disposed)dot.setView(props.view??defaultView);}).catch(()=>{});return()=>{disposed=true;};},[props.view,props.assetsBase]);
 useEffect(()=>{let disposed=false;void ready().then(dot=>{if(!disposed)return dot.setActivity(props.activity??0);}).catch(error=>{if(!disposed)latest.current.onError?.(error.message);});return()=>{disposed=true;};},[props.activity,props.assetsBase]);
 return <div ref={host} className={props.className} style={{width:400,height:400,position:'relative',overflow:'hidden',...props.style}} data-dot-status={status} aria-busy={status==='loading'}/>;
});
