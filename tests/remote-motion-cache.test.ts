import test from 'node:test';import assert from 'node:assert/strict';
import {RemoteMotionCache} from '../src/native/remote-motion-cache.js';
const flush=()=>new Promise<void>(resolve=>setImmediate(resolve));
const blob=()=>new Blob(['native movie'],{type:'video/mp4'});

test('shared movies download once, retain Blob identity, and are not restarted on entering view',async()=>{
 let calls=0,finish:(value:Blob)=>void=()=>{};const signals:AbortSignal[]=[];
 const cache=new RemoteMotionCache(async(_,signal)=>{calls++;signals.push(signal);return new Promise(resolve=>{finish=resolve;});});
 const seen:Blob[]=[],warm=cache.watch('movie',value=>seen.push(value),2),visible=cache.watch('movie',value=>seen.push(value),0);
 await flush();assert.equal(calls,1);warm.prioritize(0);assert.equal(signals[0].aborted,false);const original=blob();finish(original);await flush();assert.deepEqual(seen,[original,original]);
 const again=cache.watch('movie',value=>assert.equal(value,original));assert.equal(calls,1);warm();visible();again();cache.clear();
});
test('background downloads leave capacity for a visible movie and never start a stampede',async()=>{
 const started:string[]=[],signals=new Map<string,AbortSignal>();const cache=new RemoteMotionCache(async(source,signal)=>{started.push(source);signals.set(source,signal);return new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(new Error('aborted'))));});
 const one=cache.watch('one',()=>{},2),two=cache.watch('two',()=>{},2),three=cache.watch('three',()=>{},2);await flush();assert.deepEqual(started,['one','two']);
 const urgent=cache.watch('visible',()=>{},0);await flush();assert.deepEqual(started,['one','two','visible']);one();await flush();assert.equal(signals.get('one')?.aborted,true);assert.ok(started.includes('three'));
 two();three();urgent();cache.clear();await flush();
});
test('failed downloads can retry and leaving a pending card cancels its unused request',async()=>{
 let calls=0,errors=0;const cache=new RemoteMotionCache(async()=>{calls++;if(calls===1)throw Error('offline');return blob();});
 const first=cache.watch('movie',()=>assert.fail('offline movie'),0,()=>errors++);await flush();assert.equal(errors,1);first();
 let result:Blob|undefined;const second=cache.watch('movie',value=>{result=value;});await flush();assert.ok(result);assert.equal(calls,2);second();cache.clear();
});
