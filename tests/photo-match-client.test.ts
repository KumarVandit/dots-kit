import test from 'node:test';
import assert from 'node:assert/strict';
import {matchPhoto} from '../experiments/photo-dot/photo-match-client.js';

function fixture(t:{after(callback:()=>void):void}){
 const previousWorker=Object.getOwnPropertyDescriptor(globalThis,'Worker'),previousBitmap=Object.getOwnPropertyDescriptor(globalThis,'createImageBitmap');
 const workers:LocalWorker[]=[];let closes=0;
 class LocalWorker{
  onmessage?: (event:{data:unknown})=>void;onerror?:()=>void;terminated=false;sent:unknown;
  constructor(){workers.push(this);}postMessage(value:unknown){this.sent=value;}terminate(){this.terminated=true;}
 }
 const bitmap={close(){closes++;}} as ImageBitmap;
 Object.defineProperty(globalThis,'Worker',{value:LocalWorker,configurable:true});
 Object.defineProperty(globalThis,'createImageBitmap',{value:async()=>bitmap,configurable:true});
 t.after(()=>{if(previousWorker)Object.defineProperty(globalThis,'Worker',previousWorker);else Reflect.deleteProperty(globalThis,'Worker');if(previousBitmap)Object.defineProperty(globalThis,'createImageBitmap',previousBitmap);else Reflect.deleteProperty(globalThis,'createImageBitmap');});
 return{workers,bitmap,closed:()=>closes,image:{naturalWidth:1024,naturalHeight:1024} as HTMLImageElement};
}
const tick=()=>new Promise(resolve=>setImmediate(resolve));
test('cancelling a running photo match terminates its worker and suppresses late results',async t=>{
 const f=fixture(t),controller=new AbortController(),stages:string[]=[];
 const pending=matchPhoto(f.image,controller.signal,value=>stages.push(value));await tick();assert.equal(f.workers.length,1);
 controller.abort();await assert.rejects(pending,{name:'AbortError'});assert.equal(f.workers[0].terminated,true);
 f.workers[0].onmessage?.({data:{stage:'late'}});assert.deepEqual(stages,[]);
});
test('cancelling during bitmap decoding releases the bitmap without starting a worker',async t=>{
 const f=fixture(t),controller=new AbortController();let decoded!:(image:ImageBitmap)=>void;
 Object.defineProperty(globalThis,'createImageBitmap',{value:()=>new Promise(resolve=>{decoded=resolve;}),configurable:true});
 const pending=matchPhoto(f.image,controller.signal,()=>{});controller.abort();decoded(f.bitmap);await assert.rejects(pending,{name:'AbortError'});
 assert.equal(f.closed(),1);assert.equal(f.workers.length,0);
});
test('a completed match returns only the editable suggestion and tears down the worker',async t=>{
 const f=fixture(t),controller=new AbortController(),match={shape:'circle',color:'#20BFA9'};
 const pending=matchPhoto(f.image,controller.signal,()=>{});await tick();f.workers[0].onmessage?.({data:{match}});
 assert.deepEqual(await pending,match);assert.equal(f.workers[0].terminated,true);
 controller.abort();assert.equal(f.workers.length,1);
});
