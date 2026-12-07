import {createHash,timingSafeEqual} from 'node:crypto';
import type {IncomingMessage,ServerResponse} from 'node:http';
import {readFile} from 'node:fs/promises';
import {get,list,put,del,BlobPreconditionFailedError} from '@vercel/blob';
import {SHARE_ID,normalizeCreator,type CommunityDot} from '../src/community.js';
import {assignCommunityName,preserveCommunityName,namesInitialized,finishNameInitialization} from './community-names.js';
import {legacyCommunityDisplayNames,normalizeCharacterName} from '../src/native/character-names.js';
import {decodeAppearance} from '../src/native/state.js';
import {GALLERY_MOTION_VERSION,galleryPreviewSide,galleryAnimation,isGalleryAnimation,type GalleryAnimation} from '../src/native/gallery-animation.js';
import {validateMotionVideo,motionByteRange} from './motion-video.js';

type Post={id:string;name:string;displayName?:string;nameNumber?:number;appearance:string;creator:string;imagePath:string;imageType:string;imageHash:string;owner:string;updatedAt:string;published:boolean;animation?:GalleryAnimation;motionPath?:string;motionType?:string;motionHash?:string;motionPosterPath?:string;motionPosterType?:string;motionVersion?:number;};
type Request=IncomingMessage&{body?:unknown;originalUrl?:string};
export type CommunityStore={get:typeof get;list:typeof list;put:typeof put;del:typeof del};
const PREFIX='community/posts/';
const hash=(value:string)=>createHash('sha256').update(value).digest('hex');
let native:Promise<import('../public/dots-kit/runtime/single-thread/orbit-characters.mjs').OrbitModule>|undefined;
async function validateState(value:string){
  const bytes=decodeAppearance(value);
  native??=(async()=>{
    const [{default:create},wasm,data]=await Promise.all([
      import('../public/dots-kit/runtime/single-thread/orbit-characters.mjs'),
      readFile(new URL('../public/dots-kit/runtime/single-thread/orbit-characters.wasm',import.meta.url)),
      readFile(new URL('../public/dots-kit/runtime/single-thread/orbit-characters.data',import.meta.url)),
    ]);
    const compiled=await WebAssembly.compile(new Uint8Array(wasm));
    // Metadata validation runs in Node, with no renderer, browser globals, or
    // network downloads. Supply the pinned native files through loader hooks.
    const options={printErr:()=>{},getPreloadedPackage:()=>new Uint8Array(data).buffer,instantiateWasm(imports:WebAssembly.Imports,receive:(instance:WebAssembly.Instance)=>void){const instance=new WebAssembly.Instance(compiled,imports);receive(instance);return instance.exports;}};
    return create(options);
  })().catch(error=>{native=undefined;throw error;});
  if((await native).validateAppearance(bytes))throw new Error('Choose a valid dot appearance.');
}
export function validateThumbnail(value:unknown):{bytes:Buffer;type:string}{
  if(typeof value!=='string'||value.length>1_500_000)throw new Error('Choose a valid dot preview.');
  const match=/^data:image\/(png|webp);base64,([A-Za-z0-9+/]+=*)$/.exec(value);
  if(!match)throw new Error('Choose a PNG or WebP dot preview.');
  const bytes=Buffer.from(match[2],'base64');
  let width=0,height=0;
  if(match[1]==='png'&&bytes.length>=24&&bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))&&bytes.toString('ascii',12,16)==='IHDR'){
    width=bytes.readUInt32BE(16);height=bytes.readUInt32BE(20);
  }else if(match[1]==='webp'&&bytes.length>=30&&bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WEBP'){
    const kind=bytes.toString('ascii',12,16);
    if(kind==='VP8X'&&!(bytes[20]&2)){width=1+bytes.readUIntLE(24,3);height=1+bytes.readUIntLE(27,3);}
    else if(kind==='VP8L'&&bytes[20]===47){const bits=bytes.readUInt32LE(21);width=(bits&0x3fff)+1;height=((bits>>>14)&0x3fff)+1;}
    else if(kind==='VP8 '&&bytes[23]===157&&bytes[24]===1&&bytes[25]===42){width=bytes.readUInt16LE(26)&0x3fff;height=bytes.readUInt16LE(28)&0x3fff;}
  }
  if(width!==512||height!==512)throw new Error('The dot preview must be 512 × 512.');
  return {bytes,type:`image/${match[1]}`};
}
const publicPost=(post:Post):CommunityDot=>({id:post.id,name:post.name,...(post.displayName?{displayName:post.displayName}:{}),appearance:post.appearance,creator:post.creator,updatedAt:post.updatedAt,thumbnail:`/api/community?image=${post.id}&v=${Date.parse(post.updatedAt)}`,animation:galleryAnimation(post.animation),...(post.motionPath?{motion:`/api/community?video=${post.id}&v=${post.motionHash}`,motionPoster:`/api/community?poster=${post.id}&v=${post.motionHash}`,motionVersion:post.motionVersion??1}:{})});
async function readPost(id:string,store:CommunityStore){
  let active=true;
  let result=await store.get(`${PREFIX}${id}.json`,{access:'private',useCache:false});
  if(!result){active=false;result=await store.get(`community/archive/${id}.json`,{access:'private',useCache:false});}
  if(result?.statusCode!==200)return;
  // Compressed private reads expose W/ transport ETags. Conditional Blob
  // writes use the same underlying store version without that transport prefix.
  return {post:await new Response(result.stream).json() as Post,etag:result.blob.etag.replace(/^W\//,''),active};
}
function ownerMatches(post:Post,token:string){return timingSafeEqual(Buffer.from(post.owner,'hex'),Buffer.from(hash(token),'hex'));}
async function quota(req:Request,store:CommunityStore){
  const ip=String(req.headers['x-vercel-forwarded-for']??req.headers['x-real-ip']??req.socket.remoteAddress??'local').split(',')[0].trim();
  const prefix=`community/rate/${hash(ip)}/${Math.floor(Date.now()/3600000)}/`;
  const used=await store.list({prefix,limit:24});
  for(let slot=used.blobs.length;slot<24;slot++){
    try{await store.put(`${prefix}${slot}.json`,'1',{access:'private',addRandomSuffix:false,contentType:'application/json',ttlDays:1});return;}catch(error){if(!(error instanceof Error&&/already exists/i.test(error.message)))throw error;}
  }
  throw Object.assign(new Error('You’ve shared a lot of dots. Please try again in an hour.'),{status:429});
}
async function body(req:Request){
  const multipart=String(req.headers['content-type']??'').startsWith('multipart/form-data');
  if(multipart){
    const parts:Buffer[]=[];let length=0;
    if(req.body!==undefined){const bytes=Buffer.isBuffer(req.body)?req.body:typeof req.body==='string'?Buffer.from(req.body,'binary'):null;if(!bytes)throw new Error('Choose a valid dot upload.');parts.push(bytes);length=bytes.length;}
    else for await(const part of req){const bytes=Buffer.from(part);length+=bytes.length;if(length>4_000_000)throw new Error('This dot is too large to share.');parts.push(bytes);}
    if(length>4_000_000)throw new Error('This dot is too large to share.');
    const form=await new Response(new Uint8Array(Buffer.concat(parts)),{headers:{'Content-Type':String(req.headers['content-type'])}}).formData();
    const payload=form.get('payload');if(typeof payload!=='string'||payload.length>65536)throw new Error('Choose a valid dot upload.');
    const value=JSON.parse(payload);if(!value||typeof value!=='object'||Array.isArray(value))throw new Error('Choose a valid dot upload.');
    for(const field of ['thumbnail','motion','motionPoster']){const file=form.get(field);if(file instanceof Blob)value[field]=`data:${file.type};base64,${Buffer.from(await file.arrayBuffer()).toString('base64')}`;}
    return value;
  }
  if(req.body!==undefined){const text=typeof req.body==='string'?req.body:JSON.stringify(req.body);if(text.length>3_300_000)throw new Error('This dot is too large to share.');return typeof req.body==='string'?JSON.parse(text):req.body;}
  const parts:Buffer[]=[];let length=0;
  for await(const part of req){const buffer=Buffer.from(part);length+=buffer.length;if(length>3_300_000)throw new Error('This dot is too large to share.');parts.push(buffer);}
  return JSON.parse(Buffer.concat(parts).toString());
}
function json(res:ServerResponse,status:number,data:unknown){res.statusCode=status;res.setHeader('Content-Type','application/json');res.end(JSON.stringify(data));}

const handlePath=(creator:string)=>`community/handles/${hash(creator.toLowerCase())}.json`;
async function handleSlot(creator:string,store:CommunityStore){
 const result=await store.get(handlePath(creator),{access:'private',useCache:false});
 if(result?.statusCode!==200)return;
 const value=await new Response(result.stream).json() as {id:string};
 return {...value,etag:result.blob.etag.replace(/^W\//,'')};
}
function handleConflict(post:Post){return Object.assign(new Error(`@${post.creator} already has a Community dot.`),{status:409,code:'HANDLE_TAKEN',existing:{id:post.id,name:post.name,displayName:post.displayName,creator:post.creator,updatedAt:post.updatedAt}});}
async function recentPosts(store:CommunityStore){
 const blobs=[];let cursor:string|undefined;
 do{const page=await store.list({prefix:PREFIX,limit:1000,cursor});blobs.push(...page.blobs);cursor=page.hasMore?page.cursor:undefined;}while(cursor&&blobs.length<5000);
 return blobs.sort((a,b)=>b.uploadedAt.getTime()-a.uploadedAt.getTime()||a.pathname.localeCompare(b.pathname));
}
/** Atomic slot creation prevents concurrent requests publishing two handle entries. */
async function claimHandle(creator:string,id:string,store:CommunityStore,indexed=false){
 if(!creator)return;
 for(let attempt=0;attempt<3;attempt++){
  const slot=await handleSlot(creator,store);
  if(slot?.id===id)return;
  let existing:Post|undefined;
  if(slot){
   const record=await readPost(slot.id,store);
   if(record?.active&&record.post.published&&record.post.creator.toLowerCase()===creator.toLowerCase())throw handleConflict(record.post);
   // A missing record may be another request committing its reserved slot.
   if(!record)throw Object.assign(new Error('This handle is being shared. Please try again.'),{status:409});
  }else if(!indexed){
   // Adopt existing records before enforcing the new index; keep old duplicates
   // recoverable and show only the newest in the public feed.
   const recent=await recentPosts(store);
   for(let start=0;start<recent.length&&!existing;start+=24){
    const records=await Promise.all(recent.slice(start,start+24).map(b=>readPost(b.pathname.slice(PREFIX.length,-5),store)));
    existing=records.find(r=>r?.active&&r.post.published&&r.post.creator.toLowerCase()===creator.toLowerCase())?.post;
   }
  }
  const target=existing?.id??id;
  try{await store.put(handlePath(creator),JSON.stringify({id:target}),{access:'private',contentType:'application/json',addRandomSuffix:false,...(slot?{ifMatch:slot.etag}:{})});}
  catch(error){if(error instanceof BlobPreconditionFailedError||(error instanceof Error&&/already exists|etag conflict/i.test(error.message)))continue;throw error;}
  if(existing&&target!==id)throw handleConflict(existing);
  return;
 }
 throw Object.assign(new Error('This handle changed in another tab. Please try again.'),{status:409});
}
async function releaseHandle(creator:string,id:string,store:CommunityStore){
 if(!creator)return;const slot=await handleSlot(creator,store);if(slot?.id===id)await store.del(handlePath(creator),{ifMatch:slot.etag});
}

export function createCommunityHandler(store:CommunityStore={get,list,put,del}){
 let initialization:Promise<void>|undefined;
 function ensureNames(){return initialization??=(async()=>{
  if(await namesInitialized(store))return;
  const recent=await recentPosts(store),records:NonNullable<Awaited<ReturnType<typeof readPost>>>[]=[];
  for(let start=0;start<recent.length;start+=24){const batch=await Promise.all(recent.slice(start,start+24).map(blob=>readPost(blob.pathname.slice(PREFIX.length,-5),store)));records.push(...batch.filter((record):record is NonNullable<typeof record>=>Boolean(record?.active&&record.post.published)));}
  const creators=[...new Set(records.map(record=>record.post.creator.toLowerCase()).filter(Boolean))],slots=new Map<string,Awaited<ReturnType<typeof handleSlot>>>();
  await Promise.all(creators.map(async creator=>slots.set(creator,await handleSlot(creator,store))));
  const seen=new Set<string>(),visible=records.filter(record=>{const creator=record.post.creator.toLowerCase();if(!creator)return true;if(seen.has(creator)||slots.get(creator)&&slots.get(creator)!.id!==record.post.id)return false;seen.add(creator);return true;});
  for(const {post} of visible){if(!post.creator||slots.get(post.creator.toLowerCase()))continue;
   try{await store.put(handlePath(post.creator),JSON.stringify({id:post.id}),{access:'private',contentType:'application/json',addRandomSuffix:false});}
   catch(error){if(!(error instanceof BlobPreconditionFailedError)&&!(error instanceof Error&&/already exists|etag conflict/i.test(error.message)))throw error;}
  }
  // Keep the labels people currently see, then allocate older unseen entries.
  const labels=legacyCommunityDisplayNames(visible.slice(0,24).map(record=>record.post));
  const assigned=new Map<string,Awaited<ReturnType<typeof assignCommunityName>>>();
  for(const {post} of visible){assigned.set(post.id,post.displayName||labels.has(post.id)?await preserveCommunityName(post.id,post.name,post.displayName??labels.get(post.id)!,store):await assignCommunityName(post.id,post.name,store));}
  // Reserve all names before touching post versions. An interrupted migration
  // can replay these immutable assignments without changing any label.
  for(const record of records.reverse()){
   const {post}=record,value=assigned.get(post.id);if(!value||post.displayName&&post.nameNumber)continue;
   try{await store.put(`${PREFIX}${post.id}.json`,JSON.stringify({...post,...value}),{access:'private',contentType:'application/json',addRandomSuffix:false,ifMatch:record.etag});}
   catch(error){if(!(error instanceof BlobPreconditionFailedError)&&!(error instanceof Error&&/etag conflict/i.test(error.message)))throw error;const latest=await readPost(post.id,store);if(latest?.active&&!latest.post.displayName)throw error;}
  }
  await finishNameInitialization(store);
 })().catch(error=>{initialization=undefined;throw error;});}
 return async function handler(req:Request,res:ServerResponse){
  res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Cross-Origin-Resource-Policy','same-origin');
  try{
    const url=new URL(req.originalUrl??req.url??'/api/community','https://dots.vaandeetttt.com');
    if(req.method==='GET'){
      const video=url.searchParams.get('video'),poster=url.searchParams.get('poster');
      if(video||poster){
        const id=video||poster!;if(!SHARE_ID.test(id))return json(res,404,{error:'Dot not found.'});
        const record=await readPost(id,store);const path=video?record?.post.motionPath:record?.post.motionPosterPath;
        if(!record?.post.published||!path)return json(res,404,{error:'Animated preview not found.'});
        const file=await store.get(path,{access:'private'});if(file?.statusCode!==200)return json(res,404,{error:'Animated preview not found.'});
        const bytes=Buffer.from(await new Response(file.stream).arrayBuffer());res.setHeader('Content-Type',(video?record.post.motionType:record.post.motionPosterType)!);res.setHeader('Cache-Control','public, max-age=30, s-maxage=30');
        if(video){
          res.setHeader('Accept-Ranges','bytes');
          if(req.headers.range){
            const range=motionByteRange(req.headers.range,bytes.length);res.setHeader('Cache-Control','no-store');
            if(!range){res.setHeader('Content-Range',`bytes */${bytes.length}`);res.statusCode=416;res.end();return;}
            res.statusCode=206;res.setHeader('Content-Range',`bytes ${range.start}-${range.end}/${bytes.length}`);res.setHeader('Content-Length',range.end-range.start+1);res.end(bytes.subarray(range.start,range.end+1));return;
          }
        }
        res.setHeader('Content-Length',bytes.length);res.end(bytes);return;
      }
      const image=url.searchParams.get('image');
      if(image){
        if(!SHARE_ID.test(image))return json(res,404,{error:'Dot not found.'});
        const record=await readPost(image,store);if(!record?.post.published)return json(res,404,{error:'Dot not found.'});
        const imageFile=await store.get(record.post.imagePath,{access:'private'});
        if(imageFile?.statusCode!==200)return json(res,404,{error:'Dot preview not found.'});
        res.setHeader('Content-Type',record.post.imageType);res.setHeader('Cache-Control','public, max-age=30, s-maxage=30');res.end(Buffer.from(await new Response(imageFile.stream).arrayBuffer()));return;
      }
      await ensureNames();
      const recent=await recentPosts(store);
      const items:CommunityDot[]=[];
      const handles=new Set<string>();
      const slots=new Map<string,Awaited<ReturnType<typeof handleSlot>>>();
      // Over-read a little so withdrawn posts don't leave holes in the gallery.
      for(let start=0;start<recent.length&&items.length<24;start+=24){
        const records=await Promise.all(recent.slice(start,start+24).map(b=>readPost(b.pathname.slice(PREFIX.length,-5),store)));
        const unchecked=[...new Set(records.filter(r=>r?.post.published&&r.post.creator).map(r=>r!.post.creator.toLowerCase()))].filter(creator=>!slots.has(creator));
        await Promise.all(unchecked.map(async creator=>slots.set(creator,await handleSlot(creator,store))));
        for(const record of records){if(!record?.post.published)continue;const creator=record.post.creator.toLowerCase();if(creator&&handles.has(creator))continue;if(creator){const slot=slots.get(creator);if(slot&&slot.id!==record.post.id)continue;handles.add(creator);}items.push(publicPost(record.post));}
      }
      res.setHeader('Cache-Control','no-store');return json(res,200,{items:items.slice(0,24)});
    }
    if(!['POST','PATCH','DELETE'].includes(req.method??'')){res.setHeader('Allow','GET, POST, PATCH, DELETE');return json(res,405,{error:'Method not allowed.'});}
    res.setHeader('Cache-Control','no-store');
    const allowed=new Set(['https://dots.vaandeetttt.com',...(process.env.NODE_ENV!=='production'?['http://127.0.0.1:3428','http://localhost:3428','http://127.0.0.1:3429','http://localhost:3429']:[])]);
    if(!req.headers.origin||!allowed.has(req.headers.origin))return json(res,403,{error:'Share dots from Dots Kit.'});
    if(!['application/json','multipart/form-data'].some(type=>String(req.headers['content-type']??'').startsWith(type)))return json(res,415,{error:'Send a valid dot upload.'});
    const token=/^Bearer ([a-f0-9]{64})$/.exec(req.headers.authorization??'')?.[1];
    if(!token)return json(res,401,{error:'This browser cannot manage that public dot.'});
    const value=await body(req) as Record<string,unknown>;
    if(typeof value.id!=='string'||!SHARE_ID.test(value.id))return json(res,400,{error:'Choose a valid dot.'});
    if(req.method==='POST'&&value.consent!==true)return json(res,400,{error:'Choose Share publicly to publish your dot.'});
    await ensureNames();
    const current=await readPost(value.id,store);
    if(current&&!ownerMatches(current.post,token))return json(res,403,{error:'This browser cannot manage that public dot.'});
    if(req.method==='DELETE'){
      if(!current)return json(res,404,{error:'Dot not found.'});
      if(current.active){
        try{await claimHandle(current.post.creator,value.id,store,true);}catch(error){if((error as {code?:string})?.code!=='HANDLE_TAKEN')throw error;}
        // Keep the recoverable private record and portrait, while removing the
        // public index entry. A stale tab cannot delete a newer published edit.
        await store.put(`community/archive/${value.id}.json`,JSON.stringify({...current.post,published:false}),{access:'private',contentType:'application/json',addRandomSuffix:false,allowOverwrite:true});
        await store.del(`${PREFIX}${value.id}.json`,{ifMatch:current.etag});
        // Keep the slot as a tombstone so older legacy duplicates cannot
        // reappear after withdrawal. A new publication can reclaim it safely.
      }
      return json(res,200,{});
    }
    if(req.method==='PATCH'){
      if(!current?.active||!current.post.published)return json(res,404,{error:'Dot not found.'});
      await claimHandle(current.post.creator,current.post.id,store,true);
      if(value.appearance!==current.post.appearance||value.animation!==galleryAnimation(current.post.animation))return json(res,409,{error:'This dot changed while its animated preview was preparing.'});
      if(value.motionVersion!==GALLERY_MOTION_VERSION)return json(res,400,{error:'Choose a current animated preview.'});
      const motion=validateMotionVideo(value.motion,galleryPreviewSide(value.animation)),poster=validateThumbnail(value.motionPoster);
      const motionHash=createHash('sha256').update(motion.bytes).digest('hex');
      if(current.post.motionHash===motionHash&&current.post.motionVersion===GALLERY_MOTION_VERSION)return json(res,200,{item:publicPost(current.post)});
      await quota(req,store);
      const motionPath=`community/motions/${value.id}/${motionHash}.${motion.type==='video/webm'?'webm':'mp4'}`,motionPosterPath=`community/motions/${value.id}/${motionHash}.${poster.type==='image/png'?'png':'webp'}`;
      await Promise.all([store.put(motionPath,motion.bytes,{access:'private',contentType:motion.type,addRandomSuffix:false,allowOverwrite:true}),store.put(motionPosterPath,poster.bytes,{access:'private',contentType:poster.type,addRandomSuffix:false,allowOverwrite:true})]);
      const post:Post={...current.post,motionVersion:GALLERY_MOTION_VERSION,motionPath,motionType:motion.type,motionHash,motionPosterPath,motionPosterType:poster.type,updatedAt:new Date().toISOString()};
      await store.put(`${PREFIX}${post.id}.json`,JSON.stringify(post),{access:'private',contentType:'application/json',addRandomSuffix:false,ifMatch:current.etag});
      return json(res,200,{item:publicPost(post)});
    }
    if(value.consent!==true)return json(res,400,{error:'Choose Share publicly to publish your dot.'});
    if(typeof value.name!=='string')return json(res,400,{error:'Give your dot a name of up to 32 characters.'});
    const name=normalizeCharacterName(value.name,'');
    if(typeof value.appearance!=='string'||value.appearance.length>16384||typeof value.thumbnail!=='string'||typeof value.creator!=='string')return json(res,400,{error:'Choose a valid dot and preview.'});
    if(value.animation!==undefined&&!isGalleryAnimation(value.animation))return json(res,400,{error:'Choose a valid gallery animation.'});
    const animation=galleryAnimation(value.animation);
    const thumbnail=validateThumbnail(value.thumbnail);await validateState(value.appearance);
    let motionFields:Partial<Post>={};let motionUpload:(()=>Promise<unknown>)|undefined;
    if(value.motion!==undefined||value.motionPoster!==undefined||value.motionVersion!==undefined){
      if(value.motionVersion!==GALLERY_MOTION_VERSION)throw new Error('Choose a current animated preview.');
      const movie=validateMotionVideo(value.motion,galleryPreviewSide(animation)),poster=validateThumbnail(value.motionPoster),motionHash=createHash('sha256').update(movie.bytes).digest('hex');
      // The post only becomes visible after both the movie and its poster exist.
      const motionPath=`community/motions/${value.id}/${motionHash}.${movie.type==='video/webm'?'webm':'mp4'}`,motionPosterPath=`community/motions/${value.id}/${motionHash}.${poster.type==='image/png'?'png':'webp'}`;
      motionFields={motionPath,motionType:movie.type,motionHash,motionPosterPath,motionPosterType:poster.type,motionVersion:GALLERY_MOTION_VERSION};
      motionUpload=()=>Promise.all([store.put(motionPath,movie.bytes,{access:'private',contentType:movie.type,addRandomSuffix:false,allowOverwrite:true}),store.put(motionPosterPath,poster.bytes,{access:'private',contentType:poster.type,addRandomSuffix:false,allowOverwrite:true})]);
    }
    const creator=normalizeCreator(value.creator);
    await quota(req,store);
    const imageHash=createHash('sha256').update(thumbnail.bytes).digest('hex'),imagePath=`community/images/${value.id}/${imageHash}.${thumbnail.type==='image/png'?'png':'webp'}`;
    await Promise.all([current?.post.imageHash===imageHash?undefined:store.put(imagePath,thumbnail.bytes,{access:'private',contentType:thumbnail.type,addRandomSuffix:false,allowOverwrite:true}),motionUpload?.()]);
    await claimHandle(creator,value.id,store,true);
    let assigned:{displayName:string;nameNumber?:number};
    try{assigned=current?.post.name===name&&current.post.displayName?{displayName:current.post.displayName,nameNumber:current.post.nameNumber}:await assignCommunityName(value.id,name,store);}
    catch(error){const committed=await readPost(value.id,store);if(!committed?.active)await releaseHandle(creator,value.id,store);throw error;}
    const post:Post={id:value.id,name,...assigned,appearance:value.appearance,imagePath,imageHash,imageType:thumbnail.type,creator,owner:hash(token),updatedAt:new Date().toISOString(),published:true,animation,...(current?.post.appearance===value.appearance&&galleryAnimation(current.post.animation)===animation?{motionPath:current.post.motionPath,motionType:current.post.motionType,motionHash:current.post.motionHash,motionPosterPath:current.post.motionPosterPath,motionPosterType:current.post.motionPosterType,motionVersion:current.post.motionVersion}:{}),...motionFields};
    try{await store.put(`${PREFIX}${post.id}.json`,JSON.stringify(post),{access:'private',contentType:'application/json',addRandomSuffix:false,...(current?.active?{ifMatch:current.etag}:{})});}
    catch(error){const committed=await readPost(post.id,store);if(!committed?.active)await releaseHandle(creator,post.id,store);throw error;}
    return json(res,200,{item:publicPost(post)});
  }catch(error){
    if((error as {code?:string})?.code==='HANDLE_TAKEN'){const conflict=error as Error&{code:string;existing:unknown};return json(res,409,{error:conflict.message,code:conflict.code,existing:conflict.existing});}
    if(error instanceof BlobPreconditionFailedError)return json(res,409,{error:'This dot changed in another tab. Please try again.'});
    const message=error instanceof Error?error.message:'';
    const validation=/^(Choose|Enter|Give|The dot preview|This dot is too large|Invalid character)/.test(message);
    const status=(error as {status?:number})?.status??(validation?400:503);
    return json(res,status,{error:validation||status===429||status===409?message:'Community sharing is temporarily unavailable. Your dot is still saved privately.'});
  }
};}
export default createCommunityHandler();
