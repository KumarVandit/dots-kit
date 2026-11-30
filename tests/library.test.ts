import test from 'node:test';
import assert from 'node:assert/strict';
import {readCharacterLibrary,writeCharacterLibrary,MAX_CHARACTERS,PORTRAIT_SIZE,PORTRAIT_VERSION,encodeLibraryThumbnail} from '../src/native/library.js';
const appearance=Buffer.from('ORBAST1\0valid').toString('base64');
const item={id:'one',name:'dot',appearance};
function storage(){const data=new Map<string,string>();return {getItem:(key:string)=>data.get(key)??null,setItem:(key:string,value:string)=>{data.set(key,value);}};}
test('saved characters survive reload and deletion without touching other storage',()=>{const store=storage();store.setItem('other','keep');writeCharacterLibrary([item],store);assert.deepEqual(readCharacterLibrary(store),[item]);writeCharacterLibrary([],store);assert.deepEqual(readCharacterLibrary(store),[]);assert.equal(store.getItem('other'),'keep');});
test('saved library rejects invalid or oversized records and handles malformed storage',()=>{const store=storage();assert.throws(()=>writeCharacterLibrary([{...item,appearance:'not-state'}],store));assert.throws(()=>writeCharacterLibrary([item,item],store));assert.throws(()=>writeCharacterLibrary(Array.from({length:MAX_CHARACTERS+1},(_,i)=>({...item,id:String(i)})),store));store.setItem('dots-kit:characters:v1','broken');assert.deepEqual(readCharacterLibrary(store),[]);});

test('portrait upgrades preserve legacy saves and their original appearance',()=>{
 const store=storage(),thumbnail='data:image/png;base64,aGVsbG8=';
 writeCharacterLibrary([item,{...item,id:'two',thumbnail,thumbnailVersion:PORTRAIT_VERSION}],store);
 const saved=readCharacterLibrary(store);
 assert.deepEqual(saved,[item,{...item,id:'two',thumbnail,thumbnailVersion:PORTRAIT_VERSION}]);
 assert.equal(saved[0].appearance,saved[1].appearance);
 assert.throws(()=>writeCharacterLibrary([{...item,thumbnailVersion:2}],store));
 assert.throws(()=>writeCharacterLibrary([{...item,thumbnail,thumbnailVersion:4} as never],store));
});

test('library encoding retains 512px transparency, prefers lossless, and closes decoded images',async()=>{
 const oldDocument=globalThis.document,oldBitmap=globalThis.createImageBitmap;
 let closed=0,mode='png';
 const draws:unknown[][]=[],formats:unknown[][]=[];
 const bitmap={width:512,height:512,close(){closed++;}};
 const context={imageSmoothingQuality:'',drawImage(...args:unknown[]){draws.push(args);}};
 const canvas={width:0,height:0,getContext(){return context;},toDataURL(type:string,quality?:number){
   formats.push([type,quality]);
   if(mode==='error')throw new Error('readback failed');
   return type==='image/png'&&mode==='webp'?'data:image/png;base64,'+'A'.repeat(180000):`data:${type};base64,aGVsbG8=`;
 }};
 Object.assign(globalThis,{document:{createElement(){return canvas;}},createImageBitmap:async()=>bitmap});
 try{
   assert.equal(await encodeLibraryThumbnail(new Uint8Array([1])),'data:image/png;base64,aGVsbG8=');
   assert.equal(PORTRAIT_SIZE,512);assert.equal(canvas.width,512);assert.equal(canvas.height,512);
   assert.deepEqual(draws[0],[bitmap,0,0,512,512]);assert.equal(context.imageSmoothingQuality,'high');
   assert.deepEqual(formats,[['image/png',undefined]]);
   mode='webp';formats.length=0;
   assert.equal(await encodeLibraryThumbnail(new Uint8Array([1])),'data:image/webp;base64,aGVsbG8=');
   assert.deepEqual(formats,[['image/png',undefined],['image/webp',.98]]);
   mode='error';await assert.rejects(encodeLibraryThumbnail(new Uint8Array([1])),/readback failed/);
   mode='png';bitmap.width=128;bitmap.height=128;
   await assert.rejects(encodeLibraryThumbnail(new Uint8Array([1])),/higher-resolution/);
   assert.equal(closed,4);
 }finally{
   if(oldDocument===undefined)delete (globalThis as {document?:unknown}).document;else globalThis.document=oldDocument;
   if(oldBitmap===undefined)delete (globalThis as {createImageBitmap?:unknown}).createImageBitmap;else globalThis.createImageBitmap=oldBitmap;
 }
});
