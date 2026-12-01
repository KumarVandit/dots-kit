import test from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import type {IncomingMessage,ServerResponse} from 'node:http';
import {createCommunityHandler,validateThumbnail,type CommunityStore} from '../server/community.js';
import {normalizeCreator,newShareKey,isCommunityDot} from '../src/community.js';
import {readFileSync} from 'node:fs';

const appearance=JSON.parse(readFileSync(new URL('../public/dots-kit/default-appearance.json',import.meta.url),'utf8')).state;
const png=Buffer.alloc(24);Buffer.from([137,80,78,71,13,10,26,10]).copy(png);png.write('IHDR',12);png.writeUInt32BE(512,16);png.writeUInt32BE(512,20);
const thumbnail=`data:image/png;base64,${png.toString('base64')}`;

test('the landing gallery ships twelve matching, full-resolution native portraits without renderer startup',()=>{
  const landing=JSON.parse(readFileSync(new URL('../public/dots-kit/landing-presets.json',import.meta.url),'utf8'));
  const catalog=JSON.parse(readFileSync(new URL('../public/dots-kit/catalog.json',import.meta.url),'utf8'));
  assert.equal(landing.length,12);let bytes=0;
  for(let i=0;i<12;i++){
    const {thumbnail,...preset}=landing[i];assert.deepEqual(preset,catalog.presets[i]);
    const image=readFileSync(new URL(`../public${thumbnail}`,import.meta.url));bytes+=image.length;
    assert.equal(validateThumbnail(`data:image/webp;base64,${image.toString('base64')}`).type,'image/webp');
  }
  assert.ok(bytes<1024*1024,'the first twelve portraits stay under one megabyte combined');
});
function fixture(){
  const records=new Map<string,{body:string|Buffer;etag:string;uploadedAt:Date}>();let revision=0;
  const store={
    async get(path:string){const item=records.get(path);return item?{statusCode:200,stream:new ReadableStream({start(controller){controller.enqueue(typeof item.body==='string'?new TextEncoder().encode(item.body):item.body);controller.close();}}),blob:{etag:`W/${item.etag}`}}:null;},
    async list(options:{prefix:string;limit:number}){return {blobs:[...records.keys()].filter(pathname=>pathname.startsWith(options.prefix)).sort().slice(0,options.limit).map(pathname=>({pathname,uploadedAt:records.get(pathname)!.uploadedAt})),hasMore:false};},
    async put(path:string,body:string|Buffer,options:{ifMatch?:string;allowOverwrite?:boolean}){const old=records.get(path);if(old&&!options.ifMatch&&!options.allowOverwrite)throw new Error('The blob already exists.');if(old&&options.ifMatch&&old.etag!==options.ifMatch)throw new Error('etag conflict');records.set(path,{body,etag:`"${++revision}"`,uploadedAt:new Date(revision)});return{};},
    async del(path:string,options:{ifMatch?:string}){if(records.get(path)?.etag!==options.ifMatch)throw new Error('etag conflict');records.delete(path);},
  } as unknown as CommunityStore;
  const handler=createCommunityHandler(store);
  async function request(method:string,data?:unknown,token='a'.repeat(64),origin='https://dots.vaandeetttt.com',query=''){
    const req=Readable.from([]) as unknown as IncomingMessage&{body?:unknown};
    Object.assign(req,{method,url:`/api/community${query}`,body:data,headers:{origin,'content-type':'application/json',authorization:`Bearer ${token}`},socket:{remoteAddress:'127.0.0.1'}});
    const headers:Record<string,string>={};let output:unknown;
    const res={statusCode:200,setHeader(name:string,value:string){headers[name]=value;},end(value:unknown){output=value;}};
    await handler(req,res as unknown as ServerResponse);
    return {status:res.statusCode,headers,data:Buffer.isBuffer(output)?output:JSON.parse(String(output)),text:String(output)};
  }
  return {records,request};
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
