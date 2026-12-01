import { decodeAppearance } from './state.js';
import {isGalleryAnimation,type GalleryAnimation} from './gallery-animation.js';
export interface SavedCharacter { id: string; name: string; appearance: string; thumbnail?: string; thumbnailVersion?: 2 | 3; animation?: GalleryAnimation; }
export interface LibraryStorage {getItem(key:string):string|null;setItem(key:string,value:string):void;}
const KEY='dots-kit:characters:v1';
export const MAX_CHARACTERS=12;
export const PORTRAIT_SIZE=512;
export const PORTRAIT_VERSION=3;
const MAX_THUMBNAIL_LENGTH=180000;

/** Preserve native resolution and transparency within the local-storage budget. */
export async function encodeLibraryThumbnail(png:Uint8Array):Promise<string> {
  const bitmap=await createImageBitmap(new Blob([new Uint8Array(png)],{type:'image/png'}));
  try {
    if(bitmap.width<PORTRAIT_SIZE||bitmap.height<PORTRAIT_SIZE)throw new Error('The preview needs a higher-resolution render.');
    const canvas=document.createElement('canvas');canvas.width=canvas.height=PORTRAIT_SIZE;
    const context=canvas.getContext('2d');if(!context)throw new Error('Could not save preview.');
    context.imageSmoothingQuality='high';context.drawImage(bitmap,0,0,PORTRAIT_SIZE,PORTRAIT_SIZE);
    const lossless=canvas.toDataURL('image/png');
    if(lossless.length<=MAX_THUMBNAIL_LENGTH)return lossless;
    for(const quality of [.98,.95,.92,.88]){
      const image=canvas.toDataURL('image/webp',quality);
      if(image.length<=MAX_THUMBNAIL_LENGTH)return image;
    }
    throw new Error('The preview is too large to save locally.');
  } finally {bitmap.close();}
}
function store(storage?:LibraryStorage) { return storage ?? (typeof localStorage==='undefined'?undefined:localStorage); }
function valid(item:unknown):item is SavedCharacter {
  if(!item || typeof item!=='object')return false;
  const value=item as SavedCharacter;
  if(typeof value.id!=='string'||!value.id||value.id.length>128||typeof value.name!=='string'||!value.name.trim()||value.name.length>32||typeof value.appearance!=='string')return false;
  if(value.thumbnail!==undefined && (typeof value.thumbnail!=='string'||value.thumbnail.length>MAX_THUMBNAIL_LENGTH||!/^data:image\/(webp|png);base64,[A-Za-z0-9+/]+=*$/.test(value.thumbnail)))return false;
  if(value.thumbnailVersion!==undefined && (![2,PORTRAIT_VERSION].includes(value.thumbnailVersion)||!value.thumbnail))return false;
  if(value.animation!==undefined&&!isGalleryAnimation(value.animation))return false;
  try {decodeAppearance(value.appearance);return true;}catch{return false;}
}
export function readCharacterLibrary(storage?:LibraryStorage):SavedCharacter[] {
  try {const saved=JSON.parse(store(storage)?.getItem(KEY)??'null');if(saved?.version!==1||!Array.isArray(saved.items))return [];
    const seen=new Set<string>();return saved.items.filter((item:unknown)=>valid(item)&&!seen.has(item.id)&&Boolean(seen.add(item.id))).slice(0,MAX_CHARACTERS);
  } catch{return [];}
}
export function writeCharacterLibrary(items:SavedCharacter[],storage?:LibraryStorage) {
  if(items.length>MAX_CHARACTERS||items.some(item=>!valid(item))||new Set(items.map(item=>item.id)).size!==items.length)throw new Error('Choose up to 12 valid saved characters.');
  const target=store(storage);if(!target)throw new Error('Local storage is unavailable.');
  target.setItem(KEY,JSON.stringify({version:1,items}));
}
