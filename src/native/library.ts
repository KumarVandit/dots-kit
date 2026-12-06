import {normalizeCharacterName} from './character-names.js';
import { decodeAppearance } from './state.js';
import {isGalleryAnimation,type GalleryAnimation} from './gallery-animation.js';
import {portraitStorage,type PortraitStorage} from './portrait-storage.js';
export interface SavedCharacter { id: string; name: string; appearance: string; thumbnail?: string; thumbnailStored?:boolean; thumbnailVersion?: 2 | 3 | 4; animation?: GalleryAnimation; }
export interface LibraryStorage {getItem(key:string):string|null;setItem(key:string,value:string):void;}
const KEY='dots-kit:characters:v1';
export const MAX_CHARACTERS=12;
export const PORTRAIT_SIZE=512;
export const PORTRAIT_VERSION=4;
const MAX_THUMBNAIL_LENGTH=180000;
export const MAX_PORTRAIT_LENGTH=1_500_000;

/** Preserve exact native PNG bytes; storage budgets must never set image quality. */
export async function encodeLibraryThumbnail(png:Uint8Array):Promise<string> {
  const bitmap=await createImageBitmap(new Blob([new Uint8Array(png)],{type:'image/png'}));
  try {
    if(bitmap.width<PORTRAIT_SIZE||bitmap.height<PORTRAIT_SIZE)throw new Error('The preview needs a higher-resolution render.');
    if(bitmap.width===PORTRAIT_SIZE&&bitmap.height===PORTRAIT_SIZE){
      let binary='';for(let offset=0;offset<png.length;offset+=32768)binary+=String.fromCharCode(...png.subarray(offset,offset+32768));
      const original=`data:image/png;base64,${btoa(binary)}`;
      if(original.length>MAX_PORTRAIT_LENGTH)throw new Error('Could not encode this preview. Please try saving again.');
      return original;
    }
    const canvas=document.createElement('canvas');canvas.width=canvas.height=PORTRAIT_SIZE;
    const context=canvas.getContext('2d');if(!context)throw new Error('Could not save preview.');
    context.imageSmoothingQuality='high';context.drawImage(bitmap,0,0,PORTRAIT_SIZE,PORTRAIT_SIZE);
    const lossless=canvas.toDataURL('image/png');
    // Larger source captures are normalized to the portrait's 512px contract,
    // always as PNG. Detailed portraits live in IndexedDB without re-encoding.
    if(lossless.length<=MAX_PORTRAIT_LENGTH)return lossless;
    throw new Error('Could not encode this preview. Please try saving again.');
  } finally {bitmap.close();}
}
function store(storage?:LibraryStorage) { return storage ?? (typeof localStorage==='undefined'?undefined:localStorage); }
function valid(item:unknown):item is SavedCharacter {
  if(!item || typeof item!=='object')return false;
  const value=item as SavedCharacter;
  if(typeof value.id!=='string'||!value.id||value.id.length>128||typeof value.name!=='string'||!value.name.trim()||value.name.length>32||typeof value.appearance!=='string')return false;
  if(value.thumbnail!==undefined && (typeof value.thumbnail!=='string'||value.thumbnail.length>MAX_PORTRAIT_LENGTH||!/^data:image\/(webp|png);base64,[A-Za-z0-9+/]+=*$/.test(value.thumbnail)))return false;
  if(value.thumbnailStored!==undefined&&value.thumbnailStored!==true)return false;
  if(value.thumbnailVersion!==undefined && (![2,3,PORTRAIT_VERSION].includes(value.thumbnailVersion)||(!value.thumbnail&&!value.thumbnailStored)))return false;
  if(value.animation!==undefined&&!isGalleryAnimation(value.animation))return false;
  try {decodeAppearance(value.appearance);return true;}catch{return false;}
}
export function readCharacterLibrary(storage?:LibraryStorage):SavedCharacter[] {
  try {const saved=JSON.parse(store(storage)?.getItem(KEY)??'null');if(saved?.version!==1||!Array.isArray(saved.items))return [];
    const seen=new Set<string>();return saved.items.filter((item:unknown)=>valid(item)&&!seen.has(item.id)&&Boolean(seen.add(item.id))).slice(0,MAX_CHARACTERS);
  } catch{return [];}
}
function validateLibrary(items:SavedCharacter[]){
  if(items.length>MAX_CHARACTERS||items.some(item=>!valid(item))||new Set(items.map(item=>item.id)).size!==items.length)throw new Error('Choose up to 12 valid saved characters.');
}
export function writeCharacterLibrary(items:SavedCharacter[],storage?:LibraryStorage) {
  validateLibrary(items);
  const target=store(storage);if(!target)throw new Error('Local storage is unavailable.');
  target.setItem(KEY,JSON.stringify({version:1,items}));
}

/** Commit images before references; a quota retry never discards appearances. */
export async function persistCharacterLibrary(items:SavedCharacter[],storage?:LibraryStorage,images:PortraitStorage=portraitStorage,canCommit=()=>true){
 validateLibrary(items);
 const compact=async(all:boolean)=>Promise.all(items.map(async item=>{
  if(!item.thumbnail||(!all&&item.thumbnail.length<=MAX_THUMBNAIL_LENGTH))return item;
  await images.put({id:item.id,appearance:item.appearance,thumbnail:item.thumbnail});
  const {thumbnail,...metadata}=item;return {...metadata,thumbnailStored:true};
 }));
 let next:SavedCharacter[];
 try{next=await compact(false);}catch{
  // Browsers with image storage disabled can still keep the character itself.
  next=items.map(item=>{if(!item.thumbnail||item.thumbnail.length<=MAX_THUMBNAIL_LENGTH)return item;const {thumbnail,thumbnailVersion,thumbnailStored,...metadata}=item;return metadata;});
 }
 if(!canCommit())return;
 try{writeCharacterLibrary(next,storage);}catch(error){
  if(!(error instanceof Error)||error.name!=='QuotaExceededError')throw error;
  try{next=await compact(true);}catch{next=items.map(({thumbnail,thumbnailVersion,thumbnailStored,...metadata})=>metadata);}
  if(canCommit())writeCharacterLibrary(next,storage);
 }
}
export async function hydrateCharacterLibrary(items:SavedCharacter[],images:PortraitStorage=portraitStorage):Promise<SavedCharacter[]>{
 return Promise.all(items.map(async item=>{
  if(item.thumbnail||!item.thumbnailStored)return item;
  try{const saved=await images.get(item.id);if(saved?.appearance===item.appearance&&valid({...item,thumbnail:saved.thumbnail}))return {...item,thumbnail:saved.thumbnail};}catch{}
  const {thumbnailStored,thumbnailVersion,...metadata}=item;return metadata;
 }));
}

/** Rename compact metadata without re-encoding or re-writing hydrated portraits. */
export async function renameSavedCharacter(id:string,name:string,storage?:LibraryStorage,images:PortraitStorage=portraitStorage){
 const items=readCharacterLibrary(storage),item=items.find(item=>item.id===id);
 if(!item)throw new Error('Save your dot before sharing it.');
 const normalized=normalizeCharacterName(name,item.name);if(item.name===normalized)return;
 await persistCharacterLibrary(items.map(item=>item.id===id?{...item,name:normalized}:item),storage,images);
}
