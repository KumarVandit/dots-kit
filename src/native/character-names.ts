const NAME_LIMIT=32;
export const characterNameKey=(name:string)=>name.normalize('NFKC').toLowerCase();
export function normalizeCharacterName(value:string,fallback='dot'){
 if(/[\x00-\x1f\x7f]/.test(value))throw new Error('Give your dot a name of up to 32 characters.');
 const name=(value.trim()||fallback.trim()).normalize('NFC').replace(/\s+/gu,' ');
 if(!name||name.length>NAME_LIMIT||/[\x00-\x1f\x7f]/.test(name))throw new Error('Give your dot a name of up to 32 characters.');
 return name;
}
function shorten(value:string,budget:number){let result='';for(const point of value){if(result.length+point.length>budget)break;result+=point;}return result.trimEnd();}
/** Distinguish names within the loaded gallery; no requests or global name registry. */
export function legacyCommunityDisplayNames(items:ReadonlyArray<{id:string;name:string}>){
 const groups=new Map<string,{id:string;name:string}[]>(),labels=new Map<string,string>(),used=new Set<string>();
 for(const item of items){const name=item.name.trim().normalize('NFC').replace(/\s+/gu,' ')||'dot',identity=characterNameKey(name),group=groups.get(identity)??[];group.push({id:item.id,name});groups.set(identity,group);used.add(identity);}
 for(const identity of [...groups.keys()].sort()){
  // Public IDs encode reverse creation time. Older dots keep the unnumbered
  // name even when uploads or motion updates reorder the feed.
  const group=groups.get(identity)!.sort((a,b)=>a.id>b.id?-1:a.id<b.id?1:0);let number=2;
  labels.set(group[0].id,group[0].name);
  for(const item of group.slice(1)){let label:string;do{const suffix=` ${number++}`;label=shorten(item.name,NAME_LIMIT-suffix.length)+suffix;}while(used.has(characterNameKey(label)));used.add(characterNameKey(label));labels.set(item.id,label);}
 }
 return labels;
}

/** Public labels are assigned once by the server, never derived from a page. */
export function communityDisplayNames(items:ReadonlyArray<{id:string;name:string;displayName?:string}>){return new Map(items.map(item=>[item.id,item.displayName??item.name]));}
export function numberedCharacterName(name:string,number:number){const suffix=number===1?'':` ${number}`;return shorten(name,NAME_LIMIT-suffix.length)+suffix;}
