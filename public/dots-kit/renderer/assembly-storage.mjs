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
