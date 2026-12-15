import test from 'node:test';
import assert from 'node:assert/strict';
import {PreparedCache,appearanceKey,identitySlot,identifyAssembly,PREPARATION_ID} from '../public/dots-kit/renderer/prepared-cache.mjs';
import {PreparationClient} from '../public/dots-kit/renderer/preparation-client.mjs';
import {OpeningPreparation} from '../public/dots-kit/renderer/opening-preparation.mjs';
import {AssemblyCompactor,storeAssembly,readAssembly} from '../public/dots-kit/renderer/assembly-storage.mjs';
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
  let state;const character={setQuality(){},restore(value){state=value.slice();return '';},isSelected:()=>false,select(category){state=Uint8Array.of(...state,category);return true;},state:()=>state,render(){assert.fail('Preloading must not draw a hidden character');}};
  const opening=new OpeningPreparation({engine,client:{async prefetch(value){calls.push(value);return{};}},idle:async()=>({timeRemaining:()=>10}),onProgress:value=>progress.push(value)});
  opening.helper=()=>character;opening.start({state:Uint8Array.of(1,2),quality:2});await opening.running;
  assert.deepEqual(progress.at(-1).categories,[2,4,5,3,0]);
  assert.deepEqual(calls.filter(value=>value.activities).map(value=>value.readyOnly),[true,false]);
  assert.ok(calls.some(value=>value.category===5&&!value.activities&&!value.readyOnly),'the normal body is reused for native Ready handoffs');
  assert.equal(calls.some(value=>!value.activities&&value.readyOnly),false,'do not compile an unused fourth motion variant');
  assert.ok(calls.every(value=>value.quality===1));
  const count=calls.length;opening.start({state:Uint8Array.of(1,2),quality:2});assert.equal(calls.length,count);
  opening.start({state:Uint8Array.of(1,2),quality:2,activities:true});await opening.running;
  assert.deepEqual(calls.slice(count).filter(value=>value.category===2).map(value=>[value.activities,value.readyOnly]),[[true,false]],'a resident motion renderer edits full assemblies; it does not repeat its initial Ready-only handoff for every option');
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
  opening.helper=()=>({setQuality(){},restore(value){state=value;return '';},select(category){state=Uint8Array.of(...state,category);},state:()=>state});
  opening.start({state:Uint8Array.of(1),quality:2});
  for(let n=0;n<10&&!pending.length;n++)await Promise.resolve();
  assert.equal(pending.length,1);
  opening.invalidate();opening.start({state:Uint8Array.of(2),quality:2});opening.resume();
  const previous=opening.running;pending[0].reject(new Error('Old download failed'));await previous;
  for(let n=0;n<10&&pending.length<2;n++)await Promise.resolve();
  assert.equal(pending.length,2);assert.deepEqual(pending[1].value.appearance,Uint8Array.of(2,2));
  assert.equal(opening.finished,false);
  assert.equal(progress.some(value=>value.unavailable),false,'stale errors do not poison the next opening');
  assert.equal(progress.some(value=>value.option),false,'stale progress does not describe the latest character');
  opening.dispose();pending[1].resolve({});await opening.running;
});

test('raw fits are usable during compaction, and a foreground choice never waits for compression',async()=>{
  const cache=new PreparedCache(1024),raw=Uint8Array.from({length:512},(_,index)=>index%3);
  cache.put('outfit',raw,3,12);const original=cache.entries.get('outfit');
  const ran=[],replies=[];let finish;
  const queue=new PreparationQueue({run:async data=>{ran.push(data.id);replies.push(cache.get('outfit'));},reply(){},yieldTurn:async()=>{}});
  const compactor=new AssemblyCompactor({cache,onBusy:value=>queue.blockSpeculation(value),pack:()=>new Promise(resolve=>{finish=resolve;})});
  const packing=compactor.run();
  queue.enqueue({type:'prefetch',id:'next-background-fit'});
  queue.enqueue({type:'prepare',id:'selected-outfit'});
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(ran,['selected-outfit']);assert.deepEqual(replies[0],raw);
  const packed=await storeAssembly(raw);finish(packed);await packing;compactor.pause();
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(ran,['selected-outfit','next-background-fit']);
  const entry=cache.entries.get('outfit');assert.equal(entry,original);assert.equal(entry.slot,12);assert.equal(entry.priority,3);
  assert.deepEqual(await readAssembly(cache.get('outfit'),entry.encoding),raw);assert.equal(cache.bytes,packed.bytes.length);
});

test('late compaction cannot resurrect an evicted or superseded fit, and all raw bytes count toward the cap',async()=>{
  const cache=new PreparedCache(12);cache.put('old',new Uint8Array(8),3);
  let finish;const compactor=new AssemblyCompactor({cache,pack:()=>new Promise(resolve=>{finish=resolve;})});
  const packing=compactor.run();cache.begin();cache.put('new',Uint8Array.of(1,2,3,4,5,6,7,8),2);
  assert.equal(cache.get('old'),undefined);assert.equal(cache.bytes,8);
  finish({bytes:Uint8Array.of(0),encoding:'deflate'});await packing;compactor.pause();
  assert.equal(cache.get('old'),undefined);assert.deepEqual(cache.get('new'),Uint8Array.of(1,2,3,4,5,6,7,8));assert.equal(cache.bytes,8);
});

test('shape follow-ups prepare accessories and motion before other shapes; accessory edits prepare motion first',async t=>{
  const before=globalThis.document;globalThis.document={hidden:false};t.after(()=>{globalThis.document=before;});
  const calls=[],engine={catalog:category=>[{id:`a${category}`},{id:`b${category}`}],isAvailable:()=>true};let state;
  const opening=new OpeningPreparation({engine,client:{async prefetch(value){calls.push(value);return{};}},idle:async()=>({timeRemaining:()=>10})});
  opening.helper=()=>({setQuality(){},restore(value){state=value;return '';},select(category,id){state=Uint8Array.of(...state,category,id.charCodeAt(0));},isSelected:()=>false,state:()=>state});
  opening.edited(0);opening.start({state:Uint8Array.of(1),quality:2});await opening.running;
  assert.deepEqual(calls.slice(0,5).map(value=>value.category),[4,5,4,5,5],'an unchanged None outfit needs no new fit');
  assert.ok(calls.findIndex(value=>value.category===5&&value.activities&&!value.readyOnly)<calls.findIndex(value=>value.category===0));
  calls.length=0;opening.edited(4);opening.start({state:Uint8Array.of(2),quality:2});await opening.running;
  assert.deepEqual(calls.slice(0,3).map(value=>[value.category,value.activities,value.readyOnly]),[[5,false,false],[5,true,true],[5,true,false]]);
  opening.dispose();
});

test('pausing between options resumes the remaining plan instead of fitting earlier options again',async t=>{
  const before=globalThis.document;globalThis.document={hidden:false};t.after(()=>{globalThis.document=before;});
  const calls=[],pending=[];let state;
  const opening=new OpeningPreparation({engine:{catalog:category=>[{id:`first${category}`},{id:`second${category}`}],isAvailable:()=>true},
    client:{prefetch:value=>new Promise(resolve=>{calls.push(value);pending.push(resolve);})},idle:async()=>({timeRemaining:()=>10})});
  opening.helper=()=>({setQuality(){},restore(value){state=value;return '';},select(category,id){state=Uint8Array.of(...state,category,id.startsWith('first')?1:2);},isSelected:()=>false,state:()=>state});
  const until=async predicate=>{for(let n=0;n<50&&!predicate();n++)await Promise.resolve();assert.ok(predicate());};
  opening.start({state:Uint8Array.of(1),quality:2});await until(()=>calls.length===1);pending.shift()({});
  await until(()=>calls.length===2);opening.pause();pending.shift()({cancelled:true});await opening.running;
  opening.resume();await until(()=>calls.length===3);
  assert.deepEqual(calls.map(value=>Array.from(value.appearance)),[[1,2,1],[1,2,2],[1,2,2]]);
  opening.dispose();pending.shift()({});await opening.running;
});

test('explicit motion intent can prepare during a tab slide, and later input still cancels its next stage',async()=>{
  const worker=new Worker(),client=new PreparationClient({base:'https://example.test/',worker});
  client.install({orbitCompletePreparation(){assert.fail('Intent must never install hidden geometry');}});worker.emit({type:'ready'});
  client.opening.snapshot={state:Uint8Array.of(4),quality:2};client.opening.epoch=3;client.pause();
  client.intent(5);client.intent(5);
  let requests=worker.messages.filter(message=>message.type==='prefetch');assert.equal(requests.length,1);
  assert.equal(requests[0].intent,true);assert.equal(requests[0].quality,1);assert.equal(requests[0].activities,true);assert.equal(requests[0].readyOnly,true);
  worker.emit({type:'complete',id:requests[0].id,hit:true});
  for(let n=0;n<5;n++)await Promise.resolve();
  requests=worker.messages.filter(message=>message.type==='prefetch');assert.equal(requests.length,2);assert.equal(requests[1].readyOnly,false);
  client.pause();worker.emit({type:'complete',id:requests[1].id,cancelled:true});
  for(let n=0;n<5;n++)await Promise.resolve();
  client.intent(5);assert.equal(worker.messages.filter(message=>message.type==='prefetch').length,3,'returning after input may retry the same outfit');
  client.dispose();
});

test('the paused queue only admits explicit intent, and a new gesture cancels queued intent too',async()=>{
  const ran=[],cancelled=[];let release;
  const queue=new PreparationQueue({run:async data=>{ran.push(data.id);if(data.id==='motion-ready')await new Promise(resolve=>{release=resolve;});},reply:(data,result)=>{if(result.cancelled)cancelled.push(data.id);},yieldTurn:async()=>{}});
  queue.pause();queue.blockSpeculation(true);
  queue.enqueue({type:'prefetch',id:'ordinary'});assert.deepEqual(cancelled,['ordinary']);
  queue.enqueue({type:'prefetch',intent:true,id:'motion-ready'});
  await new Promise(resolve=>setImmediate(resolve));assert.deepEqual(ran,['motion-ready']);
  queue.enqueue({type:'prefetch',id:'old'});queue.enqueue({type:'prefetch',intent:true,id:'motion-full'});
  queue.pause();await new Promise(resolve=>setImmediate(resolve));
  assert.ok(cancelled.includes('old'));assert.ok(cancelled.includes('motion-full'));
  release();await new Promise(resolve=>setImmediate(resolve));assert.deepEqual(ran,['motion-ready']);
});
