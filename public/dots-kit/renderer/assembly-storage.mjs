/** Lossless storage keeps complete motion kits bounded without reducing meshes. */
export async function storeAssembly(bytes){
  if(typeof CompressionStream==='undefined'||typeof DecompressionStream==='undefined')return{bytes,encoding:'raw'};
  const stream=new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate'));
  const packed=new Uint8Array(await new Response(stream).arrayBuffer());
  return packed.length<bytes.length?{bytes:packed,encoding:'deflate'}:{bytes,encoding:'raw'};
}
export async function readAssembly(bytes,encoding){
  if(encoding!=='deflate')return bytes;
  const stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** New fits are usable immediately. Compact one batch later, outside the
 * preparation queue; foreground work can pass it while speculation waits. */
export class AssemblyCompactor {
  constructor({cache,canRun=()=>true,onBusy=()=>{},onChange=()=>{},pack=storeAssembly}){
    Object.assign(this,{cache,canRun,onBusy,onChange,pack});
  }
  request(){
    if(this.timer||this.busy||!this.canRun())return;
    this.timer=setTimeout(()=>{this.timer=undefined;void this.run();},this.cache.bytes>32*1024*1024?0:80);
  }
  pause(){clearTimeout(this.timer);this.timer=undefined;}
  async run(){
    if(this.busy||!this.canRun())return;
    const item=[...this.cache.entries].find(([,entry])=>entry.encoding==='raw'&&!entry.compacted);
    if(!item)return;
    const[key,entry]=item;
    this.busy=true;this.onBusy(true);
    try{
      const packed=await this.pack(entry.bytes);
      if(this.cache.entries.get(key)===entry){
        this.cache.compact(key,entry,packed.bytes,packed.encoding);
        entry.compacted=true; // Unsupported compression must not spin forever.
        this.onChange();
      }
    }catch{
      // A compression failure leaves the original, full-quality fit usable.
      if(this.cache.entries.get(key)===entry)entry.compacted=true;
    }finally{this.busy=false;this.onBusy(false);this.request();}
  }
}
