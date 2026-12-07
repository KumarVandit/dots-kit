import {decodeAppearance} from './native/state.js';
import {isGalleryAnimation,type GalleryAnimation} from './native/gallery-animation.js';

export interface CommunityDot {id:string;name:string;displayName?:string;appearance:string;creator:string;updatedAt:string;thumbnail:string;animation?:GalleryAnimation;motion?:string;motionPoster?:string;motionVersion?:number;}
export interface ShareKey {id:string;token:string;creator:string;published?:boolean;motionKey?:string;}
export interface ExistingCommunityDot {id:string;name:string;displayName?:string;creator:string;updatedAt:string;}
export class CommunityHandleConflict extends Error {
 constructor(public existing:ExistingCommunityDot){super(`@${existing.creator} already has a Community dot.`);}
}
const KEY='dots-kit:sharing:v1';
export const SHARE_ID=/^\d{13}-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export function normalizeCreator(value:string):string {
  let handle=value.trim();
  if(!handle)return '';
  if(/^https?:\/\//i.test(handle)){
    let url:URL;try{url=new URL(handle);}catch{throw new Error('Enter a valid X handle.');}
    if(!['x.com','www.x.com','twitter.com','www.twitter.com'].includes(url.hostname))throw new Error('Enter an X profile or handle.');
    handle=url.pathname.replace(/^\/+|\/+$/g,'');
  }
  handle=handle.replace(/^@/,'');
  if(!/^[A-Za-z0-9_]{1,15}$/.test(handle))throw new Error('X handles use up to 15 letters, numbers, or underscores.');
  return handle;
}

export function readShareKeys():Record<string,ShareKey>{
  try{
    const value=JSON.parse(localStorage.getItem(KEY)??'{}');
    return Object.fromEntries(Object.entries(value).filter((entry):entry is [string,ShareKey]=>{const[id,key]=entry;return Boolean(id.length<=128&&key&&typeof key==='object'&&SHARE_ID.test((key as ShareKey).id)&&/^[a-f0-9]{64}$/.test((key as ShareKey).token)&&typeof (key as ShareKey).creator==='string');}));
  }catch{return {};}
}
export function writeShareKey(localId:string,key:ShareKey){
  const keys=readShareKeys();keys[localId]=key;
  // Persist before upload so a lost network response never loses removal access.
  try{localStorage.setItem(KEY,JSON.stringify(keys));}catch{throw new Error('Couldn’t save sharing controls in this browser. Your dot has not been published.');}
}
export function publishShareKey(localId:string,key:ShareKey){
 const keys=readShareKeys();for(const [id,value]of Object.entries(keys))if(id!==localId&&value.id===key.id)keys[id]={...value,published:false,motionKey:undefined};
 keys[localId]=key;
 try{localStorage.setItem(KEY,JSON.stringify(keys));}catch{throw new Error('Couldn’t save sharing controls in this browser.');}
 return keys;
}
export function newShareKey():ShareKey{
  return {id:`${String(9999999999999-Date.now()).padStart(13,'0')}-${crypto.randomUUID()}`,token:Array.from(crypto.getRandomValues(new Uint8Array(32)),n=>n.toString(16).padStart(2,'0')).join(''),creator:''};
}
export async function communityRequest(method:string,body?:Record<string,unknown>,token?:string):Promise<{items?:CommunityDot[];item?:CommunityDot}> {
  let form:FormData|undefined;
  if(body&&Object.values(body).some(value=>value instanceof Blob)){form=new FormData();const metadata:Record<string,unknown>={};for(const[key,value]of Object.entries(body)){if(value instanceof Blob)form.append(key,value);else metadata[key]=value;}form.append('payload',JSON.stringify(metadata));}
  const response=await fetch('/api/community',{method,headers:{...(body&&!form?{'Content-Type':'application/json'}:{}),...(token?{Authorization:`Bearer ${token}`}:{})},...(body?{body:form??JSON.stringify(body)}:{}),cache:'no-store'});
  const data=await response.json().catch(()=>({error:'Community sharing is temporarily unavailable.'}));
  if(!response.ok){if(response.status===409&&data.code==='HANDLE_TAKEN'&&data.existing&&SHARE_ID.test(data.existing.id)&&typeof data.existing.creator==='string'&&typeof data.existing.name==='string')throw new CommunityHandleConflict(data.existing);throw new Error(data.error??'Could not update the community gallery.');}
  return data;
}
export function isCommunityDot(value:unknown):value is CommunityDot {
  if(!value||typeof value!=='object')return false;
  const item=value as CommunityDot;
  try{return (item.displayName===undefined||typeof item.displayName==='string'&&item.displayName.length>0&&item.displayName.length<=32)&&(item.animation===undefined||isGalleryAnimation(item.animation))&&(item.motion===undefined||item.motion.startsWith(`/api/community?video=${item.id}&`))&&(item.motionPoster===undefined||item.motionPoster.startsWith(`/api/community?poster=${item.id}&`))&&SHARE_ID.test(item.id)&&typeof item.name==='string'&&item.name.length<=32&&typeof item.creator==='string'&&normalizeCreator(item.creator)===item.creator&&item.thumbnail.startsWith('/api/community?image=')&&Boolean(decodeAppearance(item.appearance));}catch{return false;}
}

/** A late preview upload cannot roll a newer public edit back in the gallery. */
export function mergeCommunityMotion(items:CommunityDot[],incoming:CommunityDot):CommunityDot[]{
  return items.map(current=>current.id===incoming.id&&current.appearance===incoming.appearance&&(current.animation??'idle')===(incoming.animation??'idle')&&Date.parse(incoming.updatedAt)>=Date.parse(current.updatedAt)?incoming:current);
}
