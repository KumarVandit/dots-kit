import { decodeAppearance } from './state.js';
export interface SavedCharacter { id: string; name: string; appearance: string; thumbnail?: string; }
export interface LibraryStorage {getItem(key:string):string|null;setItem(key:string,value:string):void;}
const KEY='dots-kit:characters:v1';
export const MAX_CHARACTERS=12;
function store(storage?:LibraryStorage) { return storage ?? (typeof localStorage==='undefined'?undefined:localStorage); }
function valid(item:unknown):item is SavedCharacter {
  if(!item || typeof item!=='object')return false;
  const value=item as SavedCharacter;
  if(typeof value.id!=='string'||!value.id||value.id.length>128||typeof value.name!=='string'||!value.name.trim()||value.name.length>32||typeof value.appearance!=='string')return false;
  if(value.thumbnail!==undefined && (typeof value.thumbnail!=='string'||value.thumbnail.length>180000||!/^data:image\/(webp|png);base64,[A-Za-z0-9+/]+=*$/.test(value.thumbnail)))return false;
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
