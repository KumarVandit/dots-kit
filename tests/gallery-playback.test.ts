import test from 'node:test';
import assert from 'node:assert/strict';
import {GalleryVideoPool,galleryVideoReady}from'../src/native/gallery-playback.js';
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

test('every visible character can start immediately while only a bounded group prepares offscreen',async()=>{
 const pool=new GalleryVideoPool(3,12),leases=new Map<number,{mounted:boolean;preload:string}>();
 const cards=Array.from({length:40},(_,i)=>pool.watch(lease=>leases.set(i,lease)));
 cards.forEach((card,i)=>card.update(position(i<18,true,i*100)));await flush();
 assert.equal([...leases.values()].filter(lease=>lease.mounted).length,18);
 assert.ok([...leases.values()].every(lease=>lease.preload==='auto'));
 // Playback-ready buffers release warm-up capacity; whole files need not finish.
 for(let i=0;i<18;i++)cards[i].ready(true);await flush();
 assert.deepEqual([...leases.entries()].filter(([i,lease])=>i>=18&&lease.mounted).map(([i])=>i),[18,19,20]);
 cards[18].ready(true);await flush();assert.equal(leases.get(18)?.preload,'metadata');assert.equal(leases.get(21)?.preload,'auto');
 cards[39].update(position(true));await flush();assert.equal(leases.get(39)?.mounted,true);assert.equal(leases.get(39)?.preload,'auto');assert.equal(leases.get(21)?.mounted,false);
 cards.forEach(card=>card.release());await flush();
});

test('the preparation window does not repeatedly load and evict more movies than its cache holds',async()=>{
 const pool=new GalleryVideoPool(2,4),leases=new Map<number,{mounted:boolean;preload:string}>();
 const cards=Array.from({length:30},(_,i)=>pool.watch(lease=>leases.set(i,lease)));
 cards.forEach((card,i)=>card.update(position(false,true,i*100)));await flush();
 for(let i=0;i<4;i++){cards[i].ready(true);await flush();}
 assert.deepEqual([...leases.entries()].filter(([,lease])=>lease.mounted).map(([i])=>i),[0,1,2,3]);
 assert.equal(leases.get(4),undefined);
 cards.forEach(card=>card.release());await flush();
});

test('reverse scrolling retains decoded frames, evicts old players, and does not restart them',async()=>{
 const pool=new GalleryVideoPool(2,4),leases=new Map<number,{mounted:boolean;preload:string}>();
 const cards=Array.from({length:12},(_,i)=>pool.watch(lease=>leases.set(i,lease)));
 for(let i=0;i<cards.length;i++){
  if(i)cards[i-1].update(position(false,false));cards[i].update(position(true));await flush();cards[i].ready(true);await flush();
  assert.ok([...leases.values()].filter(lease=>lease.mounted).length<=5);
 }
 assert.equal(leases.get(0)?.mounted,false);assert.equal(leases.get(10)?.mounted,true);
 cards[11].update(position(false,false));cards[10].update(position(true));await flush();assert.deepEqual(leases.get(10),{mounted:true,preload:'auto'});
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

test('ready cards are reprioritized using fresh distances without scroll-frame state updates',async()=>{
 const pool=new GalleryVideoPool(1,1),leases=new Map<string,boolean>();let distanceA=20,distanceB=200;
 const a=pool.watch(lease=>leases.set('a',lease.mounted)),b=pool.watch(lease=>leases.set('b',lease.mounted));
 a.update({visible:false,warm:true,distance:()=>distanceA});b.update({visible:false,warm:true,distance:()=>distanceB});await flush();a.ready(true);await flush();
 assert.equal(leases.get('a'),true);assert.equal(leases.get('b'),undefined);
 distanceA=900;distanceB=10;b.update({visible:false,warm:true,distance:()=>distanceB});await flush();assert.equal(leases.get('b'),true);
 a.release();b.release();await flush();
});
