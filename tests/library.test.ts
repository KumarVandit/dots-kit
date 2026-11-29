import test from 'node:test';
import assert from 'node:assert/strict';
import {readCharacterLibrary,writeCharacterLibrary,MAX_CHARACTERS} from '../src/native/library.js';
const appearance=Buffer.from('ORBAST1\0valid').toString('base64');
const item={id:'one',name:'dot',appearance};
function storage(){const data=new Map<string,string>();return {getItem:(key:string)=>data.get(key)??null,setItem:(key:string,value:string)=>{data.set(key,value);}};}
test('saved characters survive reload and deletion without touching other storage',()=>{const store=storage();store.setItem('other','keep');writeCharacterLibrary([item],store);assert.deepEqual(readCharacterLibrary(store),[item]);writeCharacterLibrary([],store);assert.deepEqual(readCharacterLibrary(store),[]);assert.equal(store.getItem('other'),'keep');});
test('saved library rejects invalid or oversized records and handles malformed storage',()=>{const store=storage();assert.throws(()=>writeCharacterLibrary([{...item,appearance:'not-state'}],store));assert.throws(()=>writeCharacterLibrary([item,item],store));assert.throws(()=>writeCharacterLibrary(Array.from({length:MAX_CHARACTERS+1},(_,i)=>({...item,id:String(i)})),store));store.setItem('dots-kit:characters:v1','broken');assert.deepEqual(readCharacterLibrary(store),[]);});
