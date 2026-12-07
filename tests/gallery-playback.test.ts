import test from 'node:test';
import assert from 'node:assert/strict';
import {GalleryVideoPool,galleryVideoReady,galleryVideoComplete}from'../src/native/gallery-playback.js';
const flush=()=>new Promise<void>(resolve=>queueMicrotask(resolve));
const position=(visible:boolean,warm=true,distance=0)=>({visible,warm,distance});
function player(state:number,ahead:number,time=0){return {readyState:state,seeking:false,currentTime:time,duration:6,buffered:{length:1,start:()=>0,end:()=>time+ahead}};}

test('playback waits for a buffered start and never seeks away from the poster frame',()=>{
 const video=player(2,.1);assert.equal(galleryVideoReady(video),false);video.buffered.end=()=>1;
 assert.equal(galleryVideoReady(video),true);assert.equal(video.currentTime,0);
 assert.equal(galleryVideoReady({...video,seeking:true}),false);
 assert.equal(galleryVideoReady(player(1,6)),false);
 assert.equal(galleryVideoReady(player(4,.1)),true);
 assert.equal(galleryVideoReady(player(3,.3,5.7)),true);
 assert.equal(galleryVideoReady({...video,buffered:{length:1,start:()=>2,end:()=>6}}),false);
});

test('cold downloads are bounded, prioritize visible cards, and keep partial buffers in their slot',async()=>{
 const pool=new GalleryVideoPool(3,12),leases=new Map<number,{mounted:boolean;preload:string}>();
 const cards=Array.from({length:20},(_,i)=>pool.watch(lease=>leases.set(i,lease)));
 cards.forEach((card,i)=>card.update(position(i<8,true,i*100)));await flush();
 assert.deepEqual([...leases.keys()],[0,1,2]);
 cards[0].ready(true,false);await flush();assert.equal(leases.get(3),undefined);assert.equal(leases.get(0)?.preload,'auto');
 cards[0].ready(true,true);await flush();assert.equal(leases.get(0)?.preload,'metadata');assert.equal(leases.get(3)?.preload,'auto');
 for(let i=1;i<8;i++){cards[i].ready(true,true);await flush();}
 assert.deepEqual([...leases.entries()].filter(([i,lease])=>i>=8&&lease.mounted).map(([i])=>i),[8,9,10]);
 cards[8].ready(true,true);await flush();assert.equal(leases.get(8)?.preload,'metadata');assert.equal(leases.get(11)?.preload,'auto');
 cards[19].update(position(true));await flush();assert.equal(leases.get(19)?.preload,'auto');assert.equal(leases.get(11)?.mounted,false);assert.equal(leases.get(8)?.mounted,true);
 assert.ok([...leases.values()].filter(lease=>lease.preload==='auto').length<=3);
 cards.forEach(card=>card.release());await flush();
});

test('a first frame and even a can-play estimate do not release an incomplete download',()=>{
 assert.equal(galleryVideoComplete(player(4,1)),false);
 assert.equal(galleryVideoComplete(player(4,6)),true);
 assert.equal(galleryVideoComplete({...player(4,6),duration:0}),false);
 assert.equal(galleryVideoComplete({...player(4,6),buffered:{length:2,start:(i:number)=>i===0?0:3,end:(i:number)=>i===0?1:6}}),false);
});

test('reverse scrolling retains decoded frames, evicts old players, and does not restart them',async()=>{
 const pool=new GalleryVideoPool(2,4),leases=new Map<number,{mounted:boolean;preload:string}>();
 const cards=Array.from({length:12},(_,i)=>pool.watch(lease=>leases.set(i,lease)));
 for(let i=0;i<cards.length;i++){
  if(i)cards[i-1].update(position(false,false));cards[i].update(position(true));await flush();cards[i].ready(true);await flush();
  assert.ok([...leases.values()].filter(lease=>lease.mounted).length<=5);
 }
 assert.equal(leases.get(0)?.mounted,false);assert.equal(leases.get(10)?.mounted,true);
 cards[11].update(position(false,false));cards[10].update(position(true));await flush();assert.deepEqual(leases.get(10),{mounted:true,preload:'metadata'});
 // No new warm slots are blocked by this already decoded player.
 cards[0].update(position(false,true,50));await flush();assert.equal(leases.get(0)?.mounted,true);
 cards.forEach(card=>card.release());await flush();
});

test('batching gives visible cards priority regardless of observer delivery order',async()=>{
 const pool=new GalleryVideoPool(1,1),leases=new Map<string,boolean>();
 const near=pool.watch(lease=>leases.set('near',lease.mounted)),visible=pool.watch(lease=>leases.set('visible',lease.mounted));
 near.update(position(false));visible.update(position(true));await flush();assert.equal(leases.get('near'),undefined);assert.equal(leases.get('visible'),true);
 visible.release();await flush();assert.equal(leases.get('near'),true);near.release();await flush();
});
