import test from 'node:test';
import assert from 'node:assert/strict';
import {PreparedCache,appearanceKey,identitySlot,identifyAssembly,PREPARATION_ID} from '../public/dots-kit/renderer/prepared-cache.mjs';
import {PreparationClient} from '../public/dots-kit/renderer/preparation-client.mjs';
import {OpeningPreparation} from '../public/dots-kit/renderer/opening-preparation.mjs';
import {storeAssembly,readAssembly} from '../public/dots-kit/renderer/assembly-storage.mjs';
import {PreparationQueue} from '../public/dots-kit/renderer/preparation-queue.mjs';

test('lossless cache storage restores every mesh and motion byte exactly',async()=>{
  const bytes=Uint8Array.from({length:512*1024},(_,index)=>index%173);
  const packed=await storeAssembly(bytes);assert.ok(packed.bytes.length<bytes.length);
  assert.deepEqual(await readAssembly(packed.bytes,packed.encoding),bytes);
  const original=globalThis.CompressionStream;globalThis.CompressionStream=undefined;
  try{const fallback=await storeAssembly(bytes);assert.equal(fallback.encoding,'raw');assert.deepEqual(await readAssembly(fallback.bytes,fallback.encoding),bytes);}finally{globalThis.CompressionStream=original;}
});

test('prepared data is bounded and protects eyes, accessories and motion kits before older shape fits',()=>{
  const cache=new PreparedCache(12),bytes=()=>new Uint8Array(4);
  cache.put('shape',bytes(),1);cache.put('eyes',bytes(),2);cache.put('motion',bytes(),3);
  cache.put('accessory',bytes(),2);
  assert.equal(cache.get('shape'),undefined);assert.ok(cache.get('eyes'));assert.equal(cache.bytes,12);
  cache.put('accessory',Uint8Array.of(1,2),2);assert.equal(cache.bytes,10);
  cache.put('oversized',new Uint8Array(13));assert.equal(cache.bytes,10);
});

test('fit identities separate full appearance, quality and motion hydration state',()=>{
  const base={appearance:Uint8Array.of(1,2),quality:1,activities:false,readyOnly:false};
  const keys=[base,{...base,appearance:Uint8Array.of(1,3)},{...base,quality:0},{...base,activities:true},{...base,readyOnly:true}].map(appearanceKey);
  assert.equal(new Set(keys).size,5);
});

test('changing appearance retires old priorities without discarding reusable fits',()=>{
  const cache=new PreparedCache(8);cache.put('old-motion',new Uint8Array(4),3);cache.put('old-eye',new Uint8Array(4),2);
  cache.begin();assert.ok(cache.get('old-eye'));
  cache.put('new-eye',new Uint8Array(4),2);
  assert.equal(cache.get('old-motion'),undefined);assert.ok(cache.get('old-eye'));assert.equal(cache.bytes,8);
});

test('unsupported assembly layouts and malformed cache identities cannot be substituted',()=>{
  const bytes=new Uint8Array(90);new DataView(bytes.buffer).setUint32(0,3,true);new DataView(bytes.buffer).setUint32(8,64,true);bytes.set(new TextEncoder().encode(PREPARATION_ID),12);
  assert.equal(identitySlot(bytes),12);assert.ok(identifyAssembly(bytes,12,'a'.repeat(64)));
  assert.equal(identifyAssembly(bytes,12,''),null);assert.equal(identifyAssembly(bytes,12,'a'.repeat(4097)),null);assert.equal(identifyAssembly(bytes,100,'a'.repeat(64)),null);
  new DataView(bytes.buffer).setUint32(0,99,true);assert.equal(identitySlot(bytes),-1);assert.equal(identifyAssembly(bytes,12,'a'.repeat(64)),null);
});

class Worker {
  messages=[];postMessage(value){this.messages.push(value);}terminate(){this.terminated=true;}emit(data){this.onmessage({data});}
}
test('native requests remain foreground work while speculative work is paused, and prefetches never install visible geometry',async()=>{
  const worker=new Worker(),installed=[];const client=new PreparationClient({base:'https://example.test/engine/',worker});
  client.install({orbitCompletePreparation(...args){installed.push(args);}});client.pause();
  const prefetched=client.prefetch({appearance:Uint8Array.of(1),quality:1,activities:false,readyOnly:false});
  client.engine.orbitPrepare(9,Uint8Array.of(2),1,'b'.repeat(64),false,false);
  assert.equal(worker.messages.length,1);worker.emit({type:'ready'});
  const prefetch=worker.messages.find(message=>message.type==='prefetch');
  worker.emit({type:'complete',id:prefetch.id,hit:true});await prefetched;
  assert.equal(installed.length,0);
  const bytes=Uint8Array.of(1,2,3);worker.emit({type:'complete',id:9,bytes,milliseconds:0});
  assert.deepEqual(installed,[[9,bytes,'',0]]);client.dispose();assert.equal(worker.terminated,true);
});

test('worker failures release pending foreground and speculative requests',async()=>{
  const worker=new Worker(),installed=[];const client=new PreparationClient({base:'https://example.test/',worker});
  client.install({orbitCompletePreparation(...args){installed.push(args);}});worker.emit({type:'ready'});
  const prefetched=client.prefetch({appearance:Uint8Array.of(1),quality:1});
  client.engine.orbitPrepare(2,Uint8Array.of(2),1,'a'.repeat(64),false,false);
  worker.emit({type:'failed',error:'Unavailable'});
  assert.equal((await prefetched).error,'Unavailable');assert.equal(installed[0][0],2);assert.equal(installed[0][2],'Unavailable');assert.equal(client.pending.size,0);
});

test('frame pressure pauses background work and leaves foreground requests responsive',t=>{
  const before=globalThis.document;globalThis.document={hidden:false};t.after(()=>{globalThis.document=before;});
  t.mock.timers.enable({apis:['setTimeout']});
  const worker=new Worker(),client=new PreparationClient({base:'https://example.test/',worker});
  client.install({orbitCompletePreparation(){}});worker.emit({type:'ready'});client.opening.running=Promise.resolve();
  client.sampleFrame(100);client.sampleFrame(141);assert.equal(client.paused,true);
  client.engine.orbitPrepare(8,Uint8Array.of(1),1,'key',false,false);
  assert.equal(worker.messages.at(-1).type,'prepare');
  t.mock.timers.tick(499);assert.equal(client.paused,true);t.mock.timers.tick(1);assert.equal(client.paused,false);client.dispose();
});

test('opening a character preloads every option category and both motion assemblies without drawing hidden previews',async t=>{
  const before=globalThis.document;globalThis.document={hidden:false};t.after(()=>{globalThis.document=before;});
  const calls=[],progress=[],engine={catalog:category=>[{id:`option${category}`}],isAvailable:()=>true};
  let state;const character={setQuality(){},restore(value){state=value.slice();return '';},isSelected:()=>false,select(){return true;},state:()=>state,render(){assert.fail('Preloading must not draw a hidden character');}};
  const opening=new OpeningPreparation({engine,client:{async prefetch(value){calls.push(value);return{};}},idle:async()=>({timeRemaining:()=>10}),onProgress:value=>progress.push(value)});
  opening.helper=()=>character;opening.start({state:Uint8Array.of(1,2),quality:2});await opening.running;
  assert.deepEqual(progress.at(-1).categories,[2,4,5,3,0]);
  assert.deepEqual(calls.filter(value=>value.activities).map(value=>value.readyOnly),[true,false]);
  assert.ok(calls.some(value=>!value.activities&&value.readyOnly),'ready-body fits are prepared before entering motion mode');
  assert.ok(calls.every(value=>value.quality===1));
  const count=calls.length;opening.start({state:Uint8Array.of(1,2),quality:2});assert.equal(calls.length,count);
  opening.start({state:Uint8Array.of(1,2),quality:2,activities:true});await opening.running;
  assert.deepEqual(calls.slice(count).filter(value=>value.category===2).map(value=>[value.activities,value.readyOnly]),[[true,true],[true,false]],'the active motion renderer gets the corresponding option fits');
  opening.dispose();
});

test('rapid tab input cancels queued speculation before another fit starts; foreground remains responsive',async()=>{
  const ran=[],cancelled=[],turns=[];
  const queue=new PreparationQueue({run:async data=>ran.push(data.id),reply:(data,result)=>{if(result.cancelled)cancelled.push(data.id);},yieldTurn:()=>new Promise(resolve=>turns.push(resolve))});
  queue.enqueue({type:'prefetch',id:'old-eye'});
  queue.enqueue({type:'prefetch',id:'old-hat'});
  queue.pause();
  queue.enqueue({type:'prepare',id:'latest-glasses'});
  turns.shift()();
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(ran,['latest-glasses']);assert.deepEqual(cancelled,['old-eye','old-hat']);
  queue.enqueue({type:'prefetch',id:'while-paused'});
  assert.equal(cancelled.at(-1),'while-paused');assert.equal(queue.jobs.length,0);
  queue.resume();queue.enqueue({type:'prefetch',id:'new-motion'});turns.shift()();
  await new Promise(resolve=>setImmediate(resolve));assert.deepEqual(ran,['latest-glasses','new-motion']);
});

test('an obsolete opening fit cannot publish progress or disable preparation for the next character',async t=>{
  const before=globalThis.document;globalThis.document={hidden:false};t.after(()=>{globalThis.document=before;});
  const progress=[],pending=[];let state;
  const opening=new OpeningPreparation({engine:{catalog:category=>[{id:`option${category}`}],isAvailable:()=>true},
    client:{prefetch:value=>new Promise((resolve,reject)=>pending.push({value,resolve,reject}))},
    idle:async()=>({timeRemaining:()=>10}),onProgress:value=>progress.push(value)});
  opening.helper=()=>({setQuality(){},restore(value){state=value;return '';},select(){},state:()=>state});
  opening.start({state:Uint8Array.of(1),quality:2});
  for(let n=0;n<10&&!pending.length;n++)await Promise.resolve();
  assert.equal(pending.length,1);
  opening.invalidate();opening.start({state:Uint8Array.of(2),quality:2});opening.resume();
  const previous=opening.running;pending[0].reject(new Error('Old download failed'));await previous;
  for(let n=0;n<10&&pending.length<2;n++)await Promise.resolve();
  assert.equal(pending.length,2);assert.deepEqual(pending[1].value.appearance,Uint8Array.of(2));
  assert.equal(opening.finished,false);
  assert.equal(progress.some(value=>value.unavailable),false,'stale errors do not poison the next opening');
  assert.equal(progress.some(value=>value.option),false,'stale progress does not describe the latest character');
  opening.dispose();pending[1].resolve({});await opening.running;
});
