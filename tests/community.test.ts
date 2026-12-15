import test from 'node:test';
import assert from 'node:assert/strict';
import {GALLERY_MOTION_VERSION} from '../src/native/gallery-animation.js';
import {Readable} from 'node:stream';
import type {IncomingMessage,ServerResponse} from 'node:http';
import {createCommunityHandler,validateThumbnail,type CommunityStore} from '../server/community.js';
import {normalizeCreator,newShareKey,isCommunityDot,mergeCommunityMotion,readShareKeys,writeShareKey,publishShareKey} from '../src/community.js';
import {readFileSync} from 'node:fs';

const appearance=JSON.parse(readFileSync(new URL('../public/dots-kit/default-appearance.json',import.meta.url),'utf8')).state;
const png=Buffer.alloc(24);Buffer.from([137,80,78,71,13,10,26,10]).copy(png);png.write('IHDR',12);png.writeUInt32BE(512,16);png.writeUInt32BE(512,20);
const thumbnail=`data:image/png;base64,${png.toString('base64')}`;

test('the landing gallery ships eighteen matching, full-resolution native portraits without renderer startup',()=>{
  const landing=JSON.parse(readFileSync(new URL('../public/dots-kit/landing-presets.json',import.meta.url),'utf8'));
  const catalog=JSON.parse(readFileSync(new URL('../public/dots-kit/catalog.json',import.meta.url),'utf8'));
  assert.equal(landing.length,18);let bytes=0;
  for(let i=0;i<landing.length;i++){
    const {thumbnail,...preset}=landing[i];assert.deepEqual(preset,catalog.presets[i]);
    const image=readFileSync(new URL(`../public${thumbnail}`,import.meta.url));bytes+=image.length;
    const type=thumbnail.endsWith('.png')?'image/png':'image/webp';
    assert.equal(validateThumbnail(`data:${type};base64,${image.toString('base64')}`).type,type);
  }
  assert.ok(bytes<2*1024*1024,'the first eighteen portraits stay under two megabytes combined');
});
function fixture(failWrite?:(path:string)=>boolean){
  const records=new Map<string,{body:string|Buffer;etag:string;uploadedAt:Date}>();let revision=0;const listPrefixes:string[]=[];
  const store={
    async get(path:string){const item=records.get(path);return item?{statusCode:200,stream:new ReadableStream({start(controller){controller.enqueue(typeof item.body==='string'?new TextEncoder().encode(item.body):item.body);controller.close();}}),blob:{etag:`W/${item.etag}`}}:null;},
    async list(options:{prefix:string;limit:number}){listPrefixes.push(options.prefix);return {blobs:[...records.keys()].filter(pathname=>pathname.startsWith(options.prefix)).sort().slice(0,options.limit).map(pathname=>({pathname,uploadedAt:records.get(pathname)!.uploadedAt})),hasMore:false};},
    async put(path:string,body:string|Buffer,options:{ifMatch?:string;allowOverwrite?:boolean}){if(failWrite?.(path))throw new Error('Storage unavailable');const old=records.get(path);if(old&&!options.ifMatch&&!options.allowOverwrite)throw new Error('The blob already exists.');if(old&&options.ifMatch&&old.etag!==options.ifMatch)throw new Error('etag conflict');records.set(path,{body,etag:`"${++revision}"`,uploadedAt:new Date(revision)});return{};},
    async del(path:string,options:{ifMatch?:string}){if(records.get(path)?.etag!==options.ifMatch)throw new Error('etag conflict');records.delete(path);},
  } as unknown as CommunityStore;
  let handler=createCommunityHandler(store);
  async function request(method:string,data?:unknown,token='a'.repeat(64),origin='https://dots.vaandeetttt.com',query='',extraHeaders:Record<string,string>={}){
    const req=Readable.from([]) as unknown as IncomingMessage&{body?:unknown};
    Object.assign(req,{method,url:`/api/community${query}`,body:data,headers:{origin,'content-type':'application/json',authorization:`Bearer ${token}`,...extraHeaders},socket:{remoteAddress:'127.0.0.1'}});
    const headers:Record<string,string>={};let output:unknown;
    const res={statusCode:200,setHeader(name:string,value:string){headers[name]=value;},end(value:unknown){output=value;}};
    await handler(req,res as unknown as ServerResponse);
    return {status:res.statusCode,headers,data:Buffer.isBuffer(output)?output:JSON.parse(String(output)),text:String(output)};
  }
  return {records,request,listPrefixes,restart(){handler=createCommunityHandler(store);}};
}

test('creator handles support X profiles and reject arbitrary links, paths, and markup',()=>{
  assert.equal(normalizeCreator(' @vandit_1 '),'vandit_1');assert.equal(normalizeCreator('https://x.com/vandit_1'),'vandit_1');assert.equal(normalizeCreator(''),'');
  assert.equal(normalizeCreator('https://x.com/vandit_1?s=21'),'vandit_1');
  for(const value of ['https://evil.example/hi','https://x.com/user/status/12','<script>','x'.repeat(16)])assert.throws(()=>normalizeCreator(value));
});
test('sharing requires explicit consent and same-origin submission before any storage writes',async()=>{
  const f=fixture(),id=newShareKey().id;
  assert.equal((await f.request('POST',{id,consent:false})).status,400);
  assert.equal((await f.request('POST',{id,consent:true},'a'.repeat(64),'https://evil.example')).status,403);
  assert.equal((await f.request('POST',{id,consent:true},'bad')).status,401);
  assert.equal(f.records.size,0);
});
test('a published dot appears to an independent reader with safe attribution and no management secrets',async()=>{
  const f=fixture(),id=newShareKey().id;
  const post=await f.request('POST',{id,consent:true,name:'Moss',appearance,thumbnail,creator:'@creator'});
  assert.equal(post.status,200);assert.ok(isCommunityDot(post.data.item));
  const feed=await f.request('GET');assert.equal(feed.data.items.length,1);assert.equal(feed.data.items[0].creator,'creator');
  assert.ok(!feed.text.includes('owner'));assert.ok(!feed.text.includes('data:image'));assert.ok(!feed.text.includes('a'.repeat(64)));
  const image=await f.request('GET',undefined,undefined,undefined,`?image=${id}`);assert.equal(image.status,200);assert.equal(image.headers['Content-Type'],'image/png');
});
test('only the creator can update or withdraw a dot, and withdrawal preserves its private record',async()=>{
  const f=fixture(),id=newShareKey().id,body={id,consent:true,name:'Moss',appearance,thumbnail,creator:''};
  assert.equal((await f.request('POST',body)).status,200);
  assert.equal((await f.request('DELETE',{id},'b'.repeat(64))).status,403);
  assert.equal((await f.request('POST',{...body,name:'Hijacked'},'b'.repeat(64))).status,403);
  assert.equal((await f.request('POST',{...body,name:'Moss 2'})).status,200);
  assert.equal((await f.request('DELETE',{id})).status,200);
  assert.deepEqual((await f.request('GET')).data.items,[]);
  assert.equal((await f.request('GET',undefined,undefined,undefined,`?image=${id}`)).status,404);
  assert.ok(f.records.get(`community/archive/${id}.json`));assert.ok(!f.records.has(`community/posts/${id}.json`));
});
test('the gallery orders by server upload time, including an updated older dot',async()=>{
  const f=fixture(),first=newShareKey().id,second=newShareKey().id;
  const post={consent:true,name:'Moss',appearance,thumbnail,creator:''};
  assert.equal((await f.request('POST',{...post,id:first})).status,200);
  assert.equal((await f.request('POST',{...post,id:second})).status,200);
  assert.deepEqual((await f.request('GET')).data.items.map((item:{id:string})=>item.id),[second,first]);
  assert.equal((await f.request('POST',{...post,id:first,name:'Moss updated'})).status,200);
  assert.equal((await f.request('GET')).data.items[0].id,first);
});
test('malformed appearances, unsafe previews and oversized payloads cannot enter the gallery',async()=>{
  const f=fixture(),id=newShareKey().id,body={id,consent:true,name:'Moss',appearance,thumbnail,creator:''};
  assert.equal((await f.request('POST',{...body,appearance:'bad'})).status,400);
  assert.equal((await f.request('POST',{...body,thumbnail:'data:image/svg+xml,<svg/>'})).status,400);
  assert.equal((await f.request('POST',{...body,thumbnail:'a'.repeat(300000)})).status,400);
  const wrongSize=Buffer.from(png);wrongSize.writeUInt32BE(4096,16);assert.throws(()=>validateThumbnail(`data:image/png;base64,${wrongSize.toString('base64')}`));
  assert.equal((await f.request('GET')).data.items.length,0);
});
test('publication quota is durable and withdrawing a dot still works after the quota is reached',async()=>{
  const f=fixture(),id=newShareKey().id,body={id,consent:true,name:'Moss',appearance,thumbnail,creator:''};
  for(let i=0;i<24;i++)assert.equal((await f.request('POST',body)).status,200);
  assert.equal((await f.request('POST',body)).status,429);
  assert.equal((await f.request('DELETE',{id})).status,200);
});

test('only the owner can attach a current motion; readers stream it and withdrawal removes public access',async()=>{
  const f=fixture(),id=newShareKey().id;
  const post={id,consent:true,name:'Moss',appearance,thumbnail,creator:'',animation:'idle'};
  assert.equal((await f.request('POST',post)).status,200);
  const video=readFileSync(new URL('../public/dots-kit/motions/v1/alfred.mp4',import.meta.url));
  const motion={id,appearance,animation:'idle',motion:`data:video/mp4;base64,${video.toString('base64')}`,motionPoster:thumbnail,motionVersion:GALLERY_MOTION_VERSION};
  assert.equal((await f.request('PATCH',motion,'b'.repeat(64))).status,403);
  assert.equal((await f.request('PATCH',{...motion,animation:'wave'})).status,409);
  assert.equal((await f.request('PATCH',{...motion,motion:'data:video/mp4;base64,bm90LXZpZGVv'})).status,400);
  const saved=await f.request('PATCH',motion);assert.equal(saved.status,200);assert.ok(isCommunityDot(saved.data.item));assert.ok(saved.data.item.motion);assert.equal(saved.data.item.motionVersion,GALLERY_MOTION_VERSION);
  const feed=await f.request('GET');assert.equal(feed.data.items[0].animation,'idle');assert.equal(feed.data.items[0].motion,saved.data.item.motion);
  const playback=await f.request('GET',undefined,undefined,undefined,`?video=${id}`);assert.equal(playback.status,200);assert.equal(playback.headers['Content-Type'],'video/mp4');assert.deepEqual(playback.data,video);
  const partial=await f.request('GET',undefined,undefined,undefined,`?video=${id}`,{range:'bytes=0-127'});assert.equal(partial.status,206);assert.deepEqual(partial.data,video.subarray(0,128));
  assert.equal((await f.request('PATCH',{...motion,motionVersion:1})).status,400);
  const different=JSON.parse(readFileSync(new URL('../public/dots-kit/catalog.json',import.meta.url),'utf8')).presets[0].appearance;
  assert.equal((await f.request('POST',{...post,appearance:different})).status,200);
  assert.equal((await f.request('PATCH',motion)).status,409);
  assert.equal((await f.request('POST',{...post,animation:'thinking'})).status,200);
  assert.equal((await f.request('GET',undefined,undefined,undefined,`?video=${id}`)).status,404);
  assert.equal((await f.request('PATCH',motion)).status,409);
  assert.equal((await f.request('DELETE',{id})).status,200);
  assert.equal((await f.request('GET',undefined,undefined,undefined,`?video=${id}`)).status,404);
});


test('a delayed motion reply cannot replace a newer name, appearance or animation in the gallery',()=>{
 const base={id:'one',name:'Current',appearance,creator:'',updatedAt:'2026-12-02T00:00:02Z',thumbnail:'/api/community?image=one',animation:'idle' as const};
 const older={...base,name:'Old',updatedAt:'2026-12-02T00:00:01Z',motion:'/api/community?video=one&v=old'};
 assert.equal(mergeCommunityMotion([base],older)[0],base);
 assert.equal(mergeCommunityMotion([{...base,appearance:'new-state'}],{...older,updatedAt:'2026-12-02T00:00:03Z'})[0].appearance,'new-state');
 assert.equal(mergeCommunityMotion([{...base,animation:'wave'}],{...older,updatedAt:'2026-12-02T00:00:03Z'})[0].animation,'wave');
 const newer={...base,updatedAt:'2026-12-02T00:00:03Z',motion:'/api/community?video=one&v=new'};assert.equal(mergeCommunityMotion([base],newer)[0],newer);
});

test('a handle has one public dot ignoring case; replacement requires its existing ownership key',async()=>{
 const f=fixture(),first=newShareKey().id,second=newShareKey().id,post={consent:true,name:'First',appearance,thumbnail,creator:'@Creator'};
 assert.equal((await f.request('POST',{...post,id:first})).status,200);
 const conflict=await f.request('POST',{...post,id:second,name:'Second',creator:'creator'},'b'.repeat(64));
 assert.equal(conflict.status,409);assert.equal(conflict.data.code,'HANDLE_TAKEN');assert.equal(conflict.data.existing.id,first);assert.ok(!conflict.text.includes('owner'));
 assert.equal((await f.request('POST',{...post,id:first,name:'Hijacked'},'b'.repeat(64))).status,403);
 assert.equal((await f.request('POST',{...post,id:first,name:'Replacement'})).status,200);
 const feed=(await f.request('GET')).data.items;assert.equal(feed.length,1);assert.equal(feed[0].name,'Replacement');
 assert.equal((await f.request('DELETE',{id:first})).status,200);
 assert.equal((await f.request('POST',{...post,id:second},'b'.repeat(64))).status,200);
 assert.equal((await f.request('GET')).data.items.length,1);
});
test('concurrent first publications cannot claim the same handle twice',async()=>{
 const f=fixture(),post={consent:true,name:'Dot',appearance,thumbnail,creator:'race'};
 const replies=await Promise.all([f.request('POST',{...post,id:newShareKey().id}),f.request('POST',{...post,id:newShareKey().id},'b'.repeat(64))]);
 assert.deepEqual(replies.map(r=>r.status).sort(),[200,409]);assert.equal((await f.request('GET')).data.items.length,1);
});
test('legacy duplicates show only the newest and never reappear after its withdrawal',async()=>{
 const f=fixture(),first=newShareKey().id,second=newShareKey().id;
 const post={consent:true,name:'Older',appearance,thumbnail,creator:'legacy'};
 assert.equal((await f.request('POST',{...post,id:first})).status,200);
 for(const path of f.records.keys())if(path.startsWith('community/handles/'))f.records.delete(path);
 const original=f.records.get(`community/posts/${first}.json`)!;
 f.records.set(`community/posts/${second}.json`,{...original,body:JSON.stringify({...JSON.parse(String(original.body)),id:second,name:'Latest',creator:'LEGACY'}),etag:'"legacy-copy"',uploadedAt:new Date(Date.now()+10000)});
 const feed=await f.request('GET');assert.deepEqual(feed.data.items.map((i:{name:string})=>i.name),['Latest']);
 assert.equal((await f.request('DELETE',{id:second})).status,200);
 assert.deepEqual((await f.request('GET')).data.items,[]);
 assert.ok(f.records.has(`community/posts/${first}.json`),'older records remain recoverable');
});
test('large 512px portraits can be shared without the old local preview cap',async()=>{
 const f=fixture(),image=Buffer.concat([png,Buffer.alloc(160000)]);
 const result=await f.request('POST',{id:newShareKey().id,consent:true,name:'Detailed',appearance,thumbnail:`data:image/png;base64,${image.toString('base64')}`,creator:''});
 assert.equal(result.status,200);
});


test('confirmed replacement retires the previous local share mapping without losing ownership',()=>{
 const old=globalThis.localStorage;const values=new Map<string,string>();
 Object.assign(globalThis,{localStorage:{getItem:(key:string)=>values.get(key)??null,setItem:(key:string,value:string)=>values.set(key,value)}});
 try{const key={...newShareKey(),creator:'owner',published:true,motionKey:'old-clip'};writeShareKey('previous',key);publishShareKey('replacement',{...key,motionKey:undefined});
 const keys=readShareKeys();assert.equal(keys.previous.published,false);assert.equal(keys.previous.motionKey,undefined);assert.equal(keys.replacement.published,true);assert.equal(keys.replacement.token,key.token);
 }finally{if(old===undefined)delete(globalThis as {localStorage?:unknown}).localStorage;else globalThis.localStorage=old;}
});

test('public renames preserve existing animation and image assets without additional name or profile lookups',async()=>{
 const f=fixture(),id=newShareKey().id,post={id,consent:true,name:'Original',appearance,thumbnail,creator:'renamer',animation:'idle'};
 assert.equal((await f.request('POST',post)).status,200);
 const path=`community/posts/${id}.json`,before=f.records.get(path)!;const previous=JSON.parse(String(before.body));
 f.records.set(path,{...before,body:JSON.stringify({...previous,motionPath:'existing.webm',motionHash:'same-motion',motionPosterPath:'existing.png',motionVersion:GALLERY_MOTION_VERSION})});
 assert.equal((await f.request('POST',{...post,name:'  Mint   cloud  '})).status,200);
 const renamed=JSON.parse(String(f.records.get(path)!.body));assert.equal(renamed.name,'Mint cloud');assert.equal(renamed.motionPath,'existing.webm');assert.equal(renamed.motionHash,'same-motion');assert.equal(renamed.imagePath,previous.imagePath);
 assert.equal([...f.records.keys()].filter(path=>path.startsWith('community/images/')).length,1);
 assert.ok(renamed.displayName,'the assigned public name is stored with the post');
 const feed=await f.request('GET');assert.equal(feed.data.items[0].name,'Mint cloud');assert.equal(feed.data.items[0].creator,'renamer');
 assert.equal((await f.request('POST',{...post,name:'x'.repeat(33)})).status,400);
 assert.equal((await f.request('POST',{...post,name:''})).status,400);
});

test('permanent numbers survive fresh readers, later arrivals, withdrawal and owner edits',async()=>{
 const f=fixture(),post={consent:true,name:'Mint',appearance,thumbnail,creator:''},first=newShareKey().id,second=newShareKey().id,third=newShareKey().id;
 assert.equal((await f.request('POST',{...post,id:first})).data.item.displayName,'Mint');
 assert.equal((await f.request('POST',{...post,id:second})).data.item.displayName,'Mint 2');f.restart();
 assert.equal((await f.request('POST',{...post,id:third})).data.item.displayName,'Mint 3');
 await f.request('DELETE',{id:first});f.restart();const feed=(await f.request('GET')).data.items;
 assert.equal(feed.find((item:{id:string})=>item.id===second).displayName,'Mint 2');assert.equal(feed.find((item:{id:string})=>item.id===third).displayName,'Mint 3');
 assert.equal((await f.request('POST',{...post,id:second})).data.item.displayName,'Mint 2');
 const fourth=await f.request('POST',{...post,id:newShareKey().id});assert.equal(fourth.data.item.displayName,'Mint 4');
 assert.equal((await f.request('POST',{...post,id:second,name:'Clover'})).data.item.displayName,'Clover');
 assert.equal((await f.request('POST',{...post,id:second})).data.item.displayName,'Mint 2','an owner can restore their own reserved name');
});
test('simultaneous publications reserve different numbers and respect literal numbered names',async()=>{
 const f=fixture(),post={consent:true,name:'Mint',appearance,thumbnail,creator:''};
 const literal=await f.request('POST',{...post,id:newShareKey().id,name:'Mint 2'});assert.equal(literal.data.item.displayName,'Mint 2');
 const replies=await Promise.all(Array.from({length:4},()=>f.request('POST',{...post,id:newShareKey().id})));
 assert.ok(replies.every(reply=>reply.status===200));assert.deepEqual(new Set(replies.map(reply=>reply.data.item.displayName)),new Set(['Mint','Mint 3','Mint 4','Mint 5']));
});
test('legacy labels migrate once without changing appearances, animation pointers or ownership',async()=>{
 const f=fixture(),post={consent:true,name:'Mint',appearance,thumbnail,creator:''};
 const ids=[newShareKey().id,newShareKey().id,newShareKey().id];
 for(const id of ids)assert.equal((await f.request('POST',{...post,id})).status,200);
 for(const path of [...f.records.keys()])if(path.startsWith('community/names/'))f.records.delete(path);
 const originals=new Map();
 for(const id of ids){const path=`community/posts/${id}.json`,record=f.records.get(path)!,value=JSON.parse(String(record.body));delete value.displayName;delete value.nameNumber;originals.set(id,value);f.records.set(path,{...record,body:JSON.stringify(value)});}
 f.restart();const migrated=(await f.request('GET')).data.items;
 assert.equal(new Set(migrated.map((item:{displayName:string})=>item.displayName)).size,3);
 for(const id of ids){const value=JSON.parse(String(f.records.get(`community/posts/${id}.json`)!.body)),old=originals.get(id);assert.equal(value.appearance,old.appearance);assert.equal(value.owner,old.owner);assert.equal(value.imagePath,old.imagePath);assert.equal(value.updatedAt,old.updatedAt);}
 f.restart();assert.deepEqual((await f.request('GET')).data.items.map((item:{id:string;displayName:string})=>[item.id,item.displayName]),migrated.map((item:{id:string;displayName:string})=>[item.id,item.displayName]));
 assert.equal((await f.request('POST',{...post,id:newShareKey().id})).data.item.displayName,'Mint 4');
});

test('after one-time migration, new names and handles use indexes rather than gallery scans',async()=>{
 const f=fixture(),post={consent:true,name:'Mint',appearance,thumbnail};
 for(let index=0;index<10;index++){const reply=await f.request('POST',{...post,id:newShareKey().id,creator:`fast_${index}`});assert.equal(reply.status,200);assert.equal(reply.data.item.displayName,index===0?'Mint':`Mint ${index+1}`);}
 assert.equal(f.listPrefixes.filter(prefix=>prefix==='community/posts/').length,1,'only initialization scans legacy posts');
 const namesBefore=[...f.records].filter(([path])=>path.startsWith('community/names/')).map(([path,value])=>[path,value.etag]);
 f.restart();await f.request('GET');await f.request('GET');
 assert.deepEqual([...f.records].filter(([path])=>path.startsWith('community/names/')).map(([path,value])=>[path,value.etag]),namesBefore,'reads never reassign numbers');
});

test('binary publication atomically includes the actual movie and lossless poster in the first feed response',async()=>{
 const f=fixture(),id=newShareKey().id,video=readFileSync(new URL('../public/dots-kit/motions/v1/alfred.mp4',import.meta.url));
 const form=new FormData();form.append('payload',JSON.stringify({id,consent:true,name:'Custom dot',appearance,creator:'owner',animation:'idle',motionVersion:GALLERY_MOTION_VERSION}));
 form.append('thumbnail',new Blob([png],{type:'image/png'}));form.append('motionPoster',new Blob([png],{type:'image/png'}));form.append('motion',new Blob([video],{type:'video/mp4'}));
 const web=new Request('https://dots.vaandeetttt.com/api/community',{method:'POST',body:form});
 const result=await f.request('POST',Buffer.from(await web.arrayBuffer()),undefined,undefined,'',{'content-type':web.headers.get('content-type')!});
 assert.equal(result.status,200);assert.ok(isCommunityDot(result.data.item));assert.equal(result.data.item.motionVersion,GALLERY_MOTION_VERSION);
 const feed=await f.request('GET');assert.ok(feed.data.items[0].motion);assert.ok(feed.data.items[0].motionPoster);
 const playback=await f.request('GET',undefined,undefined,undefined,`?video=${id}`);assert.deepEqual(playback.data,video);
 const poster=await f.request('GET',undefined,undefined,undefined,`?poster=${id}`);assert.deepEqual(poster.data,png);
});

test('an incomplete animation upload never publishes a new dot or replaces an existing public character',async()=>{
 let fail=true;const f=fixture(path=>fail&&path.startsWith('community/motions/')),id=newShareKey().id,video=readFileSync(new URL('../public/dots-kit/motions/v1/alfred.mp4',import.meta.url));
 const data={id,consent:true,name:'Ready dot',appearance,thumbnail,creator:'owner',animation:'idle',motionVersion:GALLERY_MOTION_VERSION,motion:`data:video/mp4;base64,${video.toString('base64')}`,motionPoster:thumbnail};
 assert.equal((await f.request('POST',data)).status,503);assert.equal((await f.request('GET')).data.items.length,0);
 fail=false;const published=await f.request('POST',data);assert.equal(published.status,200);assert.ok(published.data.item.motion);
 fail=true;assert.equal((await f.request('POST',{...data,name:'Unfinished replacement'})).status,503);
 const feed=await f.request('GET');assert.equal(feed.data.items.length,1);assert.equal(feed.data.items[0].name,'Ready dot');assert.equal(feed.data.items[0].motion,published.data.item.motion);
});
