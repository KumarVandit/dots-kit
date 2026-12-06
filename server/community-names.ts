import {createHash} from 'node:crypto';
import {BlobPreconditionFailedError} from '@vercel/blob';
import {characterNameKey,numberedCharacterName} from '../src/native/character-names.js';
import type {CommunityStore} from './community.js';
const ROOT='community/names/v1/';
const digest=(name:string)=>createHash('sha256').update(characterNameKey(name)).digest('hex');
const options={access:'private' as const,contentType:'application/json',addRandomSuffix:false};
const conflict=(error:unknown)=>error instanceof BlobPreconditionFailedError||error instanceof Error&&/already exists|etag conflict/i.test(error.message);
async function read<T>(path:string,store:CommunityStore){const value=await store.get(path,{access:'private',useCache:false});if(value?.statusCode!==200)return;return{value:await new Response(value.stream).json() as T,etag:value.blob.etag.replace(/^W\//,'')};}
const assignmentPath=(id:string,name:string)=>`${ROOT}assignments/${id}/${digest(name)}.json`;
async function claim(label:string,id:string,store:CommunityStore){
 const path=`${ROOT}labels/${digest(label)}.json`;
 try{await store.put(path,JSON.stringify({id}),options);return true;}catch(error){if(!conflict(error))throw error;return(await read<{id:string}>(path,store))?.value.id===id;}
}
async function advance(name:string,minimum:number,store:CommunityStore,consume=true){
 const path=`${ROOT}sequences/${digest(name)}.json`;
 for(let attempt=0;attempt<32;attempt++){
  const old=await read<{next:number}>(path,store),number=Math.max(minimum,old?.value.next??1);
  if(!consume&&old&&old.value.next>=minimum)return number;
  if(!Number.isSafeInteger(number)||number<1)throw Error('Invalid name sequence.');
  try{await store.put(path,JSON.stringify({next:number+(consume?1:0)}),{...options,...(old?{ifMatch:old.etag}:{})});return number;}catch(error){if(!conflict(error))throw error;}
 }
 throw Object.assign(Error('Community names are busy. Please try again.'),{status:409});
}
async function remember(id:string,name:string,number:number,store:CommunityStore){
 const path=assignmentPath(id,name);
 try{await store.put(path,JSON.stringify({number}),options);return number;}catch(error){if(!conflict(error))throw error;const winner=await read<{number:number}>(path,store);if(!winner)throw error;return winner.value.number;}
}
/** Index reads and conditional writes only at publication; reservations never recycle. */
export async function assignCommunityName(id:string,name:string,store:CommunityStore){
 const saved=await read<{number:number}>(assignmentPath(id,name),store);
 if(saved)return{displayName:numberedCharacterName(name,saved.value.number),nameNumber:saved.value.number};
 for(let attempt=0;attempt<32;attempt++){
  const number=await advance(name,1,store),label=numberedCharacterName(name,number);
  if(!await claim(label,id,store))continue;
  const assigned=await remember(id,name,number,store);
  return{displayName:numberedCharacterName(name,assigned),nameNumber:assigned};
 }
 throw Object.assign(Error('Community names are busy. Please try again.'),{status:409});
}
/** Idempotently reserve a label already visible before permanent numbering. */
export async function preserveCommunityName(id:string,name:string,displayName:string,store:CommunityStore){
 let number=1;
 if(displayName!==name){const suffix=/ (\d+)$/.exec(displayName);if(!suffix)throw Error('Invalid previous display name.');number=Number(suffix[1]);}
 if(!await claim(displayName,id,store))return assignCommunityName(id,name,store);
 const assigned=await remember(id,name,number,store);
 await advance(name,assigned+1,store,false);
 return{displayName:numberedCharacterName(name,assigned),nameNumber:assigned};
}
export async function namesInitialized(store:CommunityStore){return Boolean(await read(ROOT+'initialized.json',store));}
export async function finishNameInitialization(store:CommunityStore){try{await store.put(ROOT+'initialized.json',JSON.stringify({version:1}),options);}catch(error){if(!conflict(error))throw error;}}
