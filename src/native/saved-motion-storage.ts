import type {GalleryClip} from './gallery-motion.js';

export interface SavedMotionStorage {
 get(key:string):Promise<GalleryClip|undefined>;
 has?(key:string):Promise<boolean>;
 put(clip:GalleryClip):Promise<void>;
 retain(keys:ReadonlySet<string>):Promise<void>;
}
let database:Promise<IDBDatabase>|undefined;
function open(){
 return database??=new Promise<IDBDatabase>((resolve,reject)=>{
  if(typeof indexedDB==='undefined'){reject(new Error('Animation storage unavailable.'));return;}
  // Separate from the disposable cache: eviction must never remove a saved dot.
  const request=indexedDB.open('dots-kit:saved-motion',1);
  request.onupgradeneeded=()=>request.result.createObjectStore('clips',{keyPath:'key'});
  request.onsuccess=()=>{const db=request.result;db.onversionchange=()=>{db.close();database=undefined;};resolve(db);};
  request.onerror=()=>reject(request.error);request.onblocked=()=>reject(new Error('Animation storage blocked.'));
 }).catch(error=>{database=undefined;throw error;});
}
export const savedMotionStorage:SavedMotionStorage={
 async has(key){const db=await open();return new Promise((resolve,reject)=>{const request=db.transaction('clips').objectStore('clips').getKey(key);request.onsuccess=()=>resolve(request.result!==undefined);request.onerror=()=>reject(request.error);});},
 async get(key){const db=await open();return new Promise((resolve,reject)=>{const request=db.transaction('clips').objectStore('clips').get(key);request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);});},
 async put(clip){const db=await open();await new Promise<void>((resolve,reject)=>{const tx=db.transaction('clips','readwrite');tx.objectStore('clips').put(clip);tx.oncomplete=()=>resolve();tx.onabort=()=>reject(tx.error);tx.onerror=()=>reject(tx.error);});},
 async retain(keys){const db=await open();await new Promise<void>((resolve,reject)=>{const tx=db.transaction('clips','readwrite'),store=tx.objectStore('clips'),request=store.openKeyCursor();request.onsuccess=()=>{const cursor=request.result;if(!cursor)return;if(!keys.has(String(cursor.key)))store.delete(cursor.key);cursor.continue();};tx.oncomplete=()=>resolve();tx.onabort=()=>reject(tx.error);tx.onerror=()=>reject(tx.error);});},
};
