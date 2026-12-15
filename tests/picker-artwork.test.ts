import test, {type TestContext} from 'node:test';
import assert from 'node:assert/strict';
import {pickerArtwork} from '../src/native/picker-artwork.js';
import {OrbitPickerThumbnails} from '../src/native/picker-thumbnails.mjs';

function fixture(t: TestContext) {
  const originalImage = globalThis.Image, originalLocation = globalThis.location;
  const images: { hash: string; finish(): void }[] = [];
  let active = 0, peak = 0, requests = 0;
  const hashes = Array.from({length:8},(_,i)=>String(i+1).padStart(64,'0'));
  const index = {version:1,aliases:{},files:hashes.map(hash=>[hash,384,384]),
    entries:Object.fromEntries(['eyes','eyewear','accessory'].flatMap(category=>hashes.map((_,i)=>[`circle/${category}/option${i}/dark`,[[i,0,0]]])))};
  t.mock.method(globalThis,'fetch',async()=>{requests++;return new Response(JSON.stringify(index));});
  Object.defineProperty(globalThis,'location',{configurable:true,value:{origin:'https://example.test'}});
  Object.defineProperty(globalThis,'Image',{configurable:true,value:class {
    naturalWidth=384;naturalHeight=384;src='';
    decode(){active++;peak=Math.max(peak,active);return new Promise<void>(resolve=>{
      images.push({hash:this.src.split('/').at(-1)!.replace('.png',''),finish(){active--;resolve();}});
    });}
  }});
  t.after(()=>{
    Object.defineProperty(globalThis,'Image',{configurable:true,value:originalImage});
    Object.defineProperty(globalThis,'location',{configurable:true,value:originalLocation});
  });
  return {images,hashes,get requests(){return requests;},get peak(){return peak;}};
}
async function until(condition:()=>boolean) {
  for(let i=0;i<200;i++){if(condition())return;await new Promise(resolve=>setImmediate(resolve));}
  assert.fail('Artwork did not finish the expected step');
}
const request=(i:number)=>({shape:'circle',category:'eyewear' as const,option:`option${i}`,dark:true});

test('reopening the picker shares decoded artwork and in-flight downloads, including cancelled cells',async t=>{
  const f=fixture(t),first=await pickerArtwork(),controller=new AbortController();
  const cancelled=first.load({...request(0),signal:controller.signal});
  await until(()=>f.images.length===1);controller.abort();
  const reopened=await pickerArtwork();assert.equal(reopened,first);
  const current=reopened.load(request(0));f.images[0].finish();
  assert.equal(await cancelled,null);assert.ok(await current);assert.ok(await reopened.load(request(0)));
  assert.equal(f.images.length,1);assert.equal(f.requests,1);
});

for(const category of ['eyes','accessory'] as const)test(`${category} artwork survives leaving and reopening its tab at original resolution`,async t=>{
  const f=fixture(t),provider=new OrbitPickerThumbnails(new URL('https://example.test/artwork/'));
  const load=provider.load({...request(0),category});await until(()=>f.images.length===1);f.images[0].finish();
  assert.ok(await load);assert.ok(await provider.load({...request(0),category,priority:true}));
  assert.equal(f.requests,1);assert.equal(f.images.length,1);
});

test('a newly visible tab jumps ahead of hidden artwork without duplicate decodes or extra concurrency',async t=>{
  const f=fixture(t),provider=new OrbitPickerThumbnails(new URL('https://example.test/artwork/'));
  const loads=Array.from({length:8},(_,i)=>provider.load(request(i)));
  await until(()=>f.images.length===4);
  const visible=provider.load({...request(6),priority:true});
  await new Promise(resolve=>setImmediate(resolve));
  f.images[0].finish();await until(()=>f.images.length===5);
  assert.equal(f.images[4].hash,f.hashes[6]);
  let released=1;
  while(released<8){await until(()=>f.images.length>released);f.images[released++].finish();}
  assert.ok(await visible);assert.ok((await Promise.all(loads)).every(Boolean));
  assert.equal(f.peak,4);assert.equal(f.images.length,8);assert.equal(f.requests,1);
});
