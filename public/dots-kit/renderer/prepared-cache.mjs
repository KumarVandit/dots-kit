/** Native keys include geometry, quality and activity mode. Never key by option ID. */
export const preparedKey = ({key,quality,activities,readyOnly}) => `${quality}:${Boolean(activities)}:${Boolean(readyOnly)}:${key}`;
export const appearanceKey=({appearance,quality,activities,readyOnly})=>preparedKey({key:Array.from(appearance).join(','),quality,activities,readyOnly});

// The shipped V3–V10 assemblies store a length-prefixed cache identity separately
// from mesh, rig, materials and motion data. Only that identity is substituted.
export const PREPARATION_ID='d075f17ca4e6938b10265c9dfab743e0981d62b57a390fc4e85b7d021a6c3f49';
export function identitySlot(bytes,identity=PREPARATION_ID){
  if(bytes.length<72)return -1;
  const version=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength).getUint32(0,true);
  if(version<3||version>10)return -1;
  const text=new TextEncoder().encode(identity);if(!text.length||text.length>4096)return -1;let found=-1;
  for(let index=bytes.indexOf(text[0],4);index>=0;index=bytes.indexOf(text[0],index+1)){
    if(index>=4&&index+text.length<=bytes.length&&new DataView(bytes.buffer,bytes.byteOffset+index-4,4).getUint32(0,true)===text.length&&text.every((byte,offset)=>bytes[index+offset]===byte)){
      if(found!==-1)return -1;found=index;
    }
  }
  return found;
}
export function identifyAssembly(bytes,slot,key){
  if(slot<4||slot>bytes.length||typeof key!=='string')return null;
  const version=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength).getUint32(0,true);
  const previous=new DataView(bytes.buffer,bytes.byteOffset+slot-4,4).getUint32(0,true),text=new TextEncoder().encode(key);
  if(version<3||version>10||!previous||previous>4096||slot+previous>bytes.length||!text.length||text.length>4096)return null;
  const copy=new Uint8Array(bytes.length-previous+text.length);
  copy.set(bytes.subarray(0,slot));new DataView(copy.buffer).setUint32(slot-4,text.length,true);
  copy.set(text,slot);copy.set(bytes.subarray(slot+previous),slot+text.length);return copy;
}

/** Keep complete, original-quality assemblies off the visible renderer's small LRU. */
export class PreparedCache {
  constructor(limit=64*1024*1024){this.limit=limit;this.bytes=0;this.entries=new Map();this.generation=0;}
  begin(){this.generation++;}
  get(key){const entry=this.entries.get(key);if(!entry)return;entry.generation=this.generation;this.entries.delete(key);this.entries.set(key,entry);return entry.bytes;}
  compact(key,expected,bytes,encoding){
    if(this.entries.get(key)!==expected||bytes.length>=expected.bytes.length)return false;
    this.bytes-=expected.bytes.length-bytes.length;
    expected.bytes=bytes;expected.encoding=encoding;expected.compacted=true;return true;
  }
  put(key,bytes,priority=1,slot=-1,encoding='raw'){
    if(!bytes?.length||bytes.length>this.limit)return;
    const old=this.entries.get(key);if(old){this.bytes-=old.bytes.length;this.entries.delete(key);}
    while(this.bytes+bytes.length>this.limit&&this.entries.size){
      const entries=[...this.entries],priority=entry=>entry.generation===this.generation?entry.priority:0;
      const lowest=Math.min(...entries.map(([,entry])=>priority(entry)));
      const [victim,entry]=entries.find(([,entry])=>priority(entry)===lowest);
      this.entries.delete(victim);this.bytes-=entry.bytes.length;
    }
    this.entries.set(key,{bytes,priority,slot,encoding,generation:this.generation});this.bytes+=bytes.length;
  }
}
