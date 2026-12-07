import test from 'node:test';
import assert from 'node:assert/strict';
import {GalleryMotionQueue,clipKey,galleryCacheVictims,type GalleryClip,type MotionAppearance} from '../src/native/gallery-motion.js';
import {galleryAnimation,galleryRecordingMime} from '../src/native/gallery-animation.js';
import {readCharacterLibrary,writeCharacterLibrary} from '../src/native/library.js';
import {validateMotionVideo,motionByteRange} from '../server/motion-video.js';
import {readFileSync} from 'node:fs';
const flush=()=>new Promise<void>(resolve=>setImmediate(resolve));
const appearance='ORBAST1\0';
const item={appearance:Buffer.from(appearance).toString('base64')};
const clip=(value:MotionAppearance=item):GalleryClip=>({key:clipKey(value),video:new Blob(['video'],{type:'video/webm'}),poster:'poster',createdAt:1});
test('lossless posters count toward the media cache budget without changing their image data',()=>{
 const clips=Array.from({length:6},(_,i)=>({...clip(),key:String(i),video:new Blob([new Uint8Array(200000)]),poster:'A'.repeat(2_000_000),createdAt:i}));
 const evicted=galleryCacheVictims(clips);assert.deepEqual(evicted.map(c=>c.key),['0']);assert.equal(clips[0].poster.length,2_000_000);assert.equal(clips[0].key,'0');
});

test('gallery motion defaults preserve old saves and persist an explicit selection',()=>{
 const data=new Map<string,string>(),storage={getItem:(key:string)=>data.get(key)??null,setItem:(key:string,value:string)=>{data.set(key,value);}};
 const original={id:'one',name:'Old dot',...item};
 writeCharacterLibrary([original],storage);assert.equal(galleryAnimation(readCharacterLibrary(storage)[0].animation),'idle');
 writeCharacterLibrary([{...original,animation:'wave'}],storage);assert.equal(readCharacterLibrary(storage)[0].animation,'wave');
 assert.notEqual(clipKey({...item,animation:'wave'}),clipKey({...item,animation:'idle'}));
 assert.throws(()=>writeCharacterLibrary([{...original,animation:'unknown'} as never],storage));
});

test('missing gallery previews use one renderer, deduplicate subscribers, and return cached clips immediately',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});let active=0,maximum=0,calls=0,finish:(value:GalleryClip)=>void=()=>{};
 const received:GalleryClip[]=[];
 const queue=new GalleryMotionQueue({needRenderer(){assert.fail('renderer already ready');},render:async()=>{calls++;active++;maximum=Math.max(maximum,active);return await new Promise<GalleryClip>(resolve=>{finish=value=>{active--;resolve(value);};});}});
 queue.watch(item,value=>received.push(value));queue.watch(item,value=>received.push(value));queue.watch({...item,animation:'wave'},()=>{});queue.configure(true,true);
 t.mock.timers.tick(701);await flush();assert.equal(calls,1);finish(clip());await flush();assert.equal(received.length,2);
 t.mock.timers.tick(701);await flush();assert.equal(calls,2);assert.equal(maximum,1);finish(clip({...item,animation:'wave'}));await flush();
 let immediate=false;queue.watch(item,()=>{immediate=true;});assert.equal(immediate,true);assert.equal(calls,2);queue.dispose();
});

test('interaction aborts a capture immediately and only resumes after a quiet period',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});let calls=0,aborts=0;
 const queue=new GalleryMotionQueue({needRenderer(){},render:async(_,signal)=>{calls++;return await new Promise((_,reject)=>signal.addEventListener('abort',()=>{aborts++;reject(new DOMException('interrupted','AbortError'));}));}});
 queue.watch(item,()=>{});queue.configure(true,true);t.mock.timers.tick(701);await flush();assert.equal(calls,1);
 queue.interrupt();assert.equal(aborts,1);await flush();t.mock.timers.tick(5000);await flush();assert.equal(calls,1);
 queue.configure(true,true);t.mock.timers.tick(699);await flush();assert.equal(calls,1);t.mock.timers.tick(2);await flush();assert.equal(calls,2);queue.dispose();
});

test('an invisible card releases its unfinished job; a new appearance cannot inherit its clip',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});let calls=0,aborts=0;
 const queue=new GalleryMotionQueue({needRenderer(){},render:async(_,signal)=>{calls++;return await new Promise((_,reject)=>signal.addEventListener('abort',()=>{aborts++;reject(new DOMException('interrupted','AbortError'));}));}});
 const unsubscribe=queue.watch(item,()=>assert.fail('aborted clip was published'));queue.configure(true,true);t.mock.timers.tick(701);await flush();unsubscribe();await flush();assert.equal(aborts,1);
 t.mock.timers.tick(3000);await flush();assert.equal(calls,1);assert.equal(queue.clips.size,0);queue.dispose();
});

test('shared clips accept a real silent square MP4 and reject arbitrary, oversized or wrong-size media',()=>{
 const video=readFileSync(new URL('../public/dots-kit/motions/v1/alfred.mp4',import.meta.url));const uri=`data:video/mp4;base64,${video.toString('base64')}`;
 assert.equal(validateMotionVideo(uri).type,'video/mp4');
 assert.throws(()=>validateMotionVideo('data:text/html;base64,PHNjcmlwdD4='));
 assert.throws(()=>validateMotionVideo('data:video/mp4;base64,'+Buffer.alloc(1_200_001).toString('base64')));
 assert.throws(()=>validateMotionVideo('data:video/webm;base64,'+video.toString('base64')));
 const wrong=Buffer.from(video),header=wrong.indexOf('tkhd');assert.ok(header>0);const end=header-4+wrong.readUInt32BE(header-4);wrong.writeUInt32BE(4096*65536,end-8);assert.throws(()=>validateMotionVideo(`data:video/mp4;base64,${wrong.toString('base64')}`));
});


test('video byte ranges support browser probes, open ends and MP4 tail reads without reading past the clip',()=>{
 assert.deepEqual(motionByteRange('bytes=0-1',100),{start:0,end:1});assert.deepEqual(motionByteRange('bytes=90-',100),{start:90,end:99});assert.deepEqual(motionByteRange('bytes=-8',100),{start:92,end:99});assert.deepEqual(motionByteRange('bytes=90-500',100),{start:90,end:99});
 for(const value of ['bytes=-0','bytes=-','bytes=100-','bytes=8-2','bytes=0-1,8-9','garbage'])assert.equal(motionByteRange(value,100),null);
});


test('saving a newer appearance replaces an obsolete queued capture for the same saved dot',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});const rendered:string[]=[];
 const queue=new GalleryMotionQueue({needRenderer(){},render:async value=>{rendered.push(value.appearance);return clip(value);}});
 queue.retain({...item,id:'one'});queue.retain({appearance:'new-state',id:'one',animation:'wave'});queue.configure(true,true);
 t.mock.timers.tick(701);await flush();assert.deepEqual(rendered,['new-state']);queue.dispose();
});


test('MP4-only browsers select a codec level that admits the larger prop stage',()=>{
 assert.equal(galleryRecordingMime(type=>type.startsWith('video/mp4;')),'video/mp4;codecs=avc1.42E01F');
 assert.equal(galleryRecordingMime(type=>type==='video/mp4'),'video/mp4');
 assert.equal(galleryRecordingMime(()=>false),undefined);
});

test('saved animations survive expendable cache eviction and reload without recording again',async()=>{
 const durable=new Map<string,GalleryClip>(),storage={async get(key:string){return durable.get(key);},async put(value:GalleryClip){durable.set(value.key,value);},async retain(keys:ReadonlySet<string>){for(const key of durable.keys())if(!keys.has(key))durable.delete(key);}};
 const original=clip(),cache=new Map([[original.key,original]]),saved={...item,id:'saved'};
 const first=new GalleryMotionQueue({needRenderer(){},render:async()=>assert.fail('cached'),savedStorage:storage,read:async key=>cache.get(key)});
 await first.syncSaved([saved]);assert.equal(durable.get(original.key),original);first.dispose();cache.clear();
 const reloaded=new GalleryMotionQueue({needRenderer(){assert.fail('no renderer needed');},render:async()=>assert.fail('no re-recording'),savedStorage:storage,read:async key=>cache.get(key)});
 let received:GalleryClip|undefined;reloaded.watch(saved,value=>{received=value;});await flush();assert.equal(received,original);
 await reloaded.syncSaved([]);assert.equal(durable.size,0);reloaded.dispose();
});
test('a name change reuses the selected clip; deleting one duplicate does not remove another save’s animation',async()=>{
 const durable=new Map<string,GalleryClip>(),storage={async get(key:string){return durable.get(key);},async put(value:GalleryClip){durable.set(value.key,value);},async retain(keys:ReadonlySet<string>){for(const key of durable.keys())if(!keys.has(key))durable.delete(key);}};
 const queue=new GalleryMotionQueue({needRenderer(){},render:async()=>assert.fail('already prepared'),savedStorage:storage,read:async()=>undefined});
 await queue.rememberSaved({...item,id:'one'},clip());await queue.syncSaved([{...item,id:'one'},{...item,id:'two'}]);await queue.syncSaved([{...item,id:'two'}]);assert.ok(await queue.cached(item));
 assert.equal((await queue.waitForSaved({...item,id:'two'})).key,clipKey(item));assert.equal(durable.size,1);await queue.syncSaved([]);assert.equal(durable.size,0);queue.dispose();
});
