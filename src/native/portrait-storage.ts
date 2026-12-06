export interface StoredPortrait {id:string;appearance:string;thumbnail:string;}
export interface PortraitStorage {get(id:string):Promise<StoredPortrait|undefined>;put(value:StoredPortrait):Promise<void>;remove?(id:string):Promise<void>;}
let database:Promise<IDBDatabase>|undefined;
function open(){
 return database??=new Promise<IDBDatabase>((resolve,reject)=>{
  if(typeof indexedDB==='undefined'){reject(new Error('Image storage unavailable.'));return;}
  const request=indexedDB.open('dots-kit:portraits',1);
  request.onupgradeneeded=()=>request.result.createObjectStore('portraits',{keyPath:'id'});
  request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);request.onblocked=()=>reject(new Error('Image storage blocked.'));
 }).catch(error=>{database=undefined;throw error;});
}
export const portraitStorage:PortraitStorage={
 async get(id){const db=await open();return new Promise((resolve,reject)=>{const tx=db.transaction('portraits'),request=tx.objectStore('portraits').get(id);request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);tx.onabort=()=>reject(tx.error);});},
 async put(value){const db=await open();await new Promise<void>((resolve,reject)=>{const tx=db.transaction('portraits','readwrite');tx.objectStore('portraits').put(value);tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);});},
 async remove(id){const db=await open();await new Promise<void>((resolve,reject)=>{const tx=db.transaction('portraits','readwrite');tx.objectStore('portraits').delete(id);tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);});},
};
export async function removeLibraryPortrait(id:string){try{await portraitStorage.remove?.(id);}catch{/* The saved character has already been removed. */}}
