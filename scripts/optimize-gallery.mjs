import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {createHash} from 'node:crypto';
import {resolve,join} from 'node:path';

// Create a fresh immutable revision: node scripts/optimize-gallery.mjs v5
// Requires FFmpeg with libx264. Originals and lossless PNG posters stay intact.
const version=process.argv[2];if(!/^v\d+$/.test(version??''))throw Error('Pass a fresh media revision, such as v5.');
const run=promisify(execFile),root=resolve(import.meta.dirname,'..'),publicRoot=join(root,'public'),path=join(publicRoot,'dots-kit/catalog-media.json');
const manifest=JSON.parse(await readFile(path,'utf8')),entries=Object.entries(manifest),out=join(publicRoot,'dots-kit/motions',version);
await mkdir(out); // Never overwrite an already published immutable URL.
let finished=0;const queue=[...entries],hash=bytes=>createHash('sha256').update(bytes).digest('hex');
async function encode(id,entry,side){
 const input=join(publicRoot,entry.video),output=join(out,`${id}-${side}.mp4`);let quality=0,crf=10;
 for(;crf>=4;crf-=2){
  await run('ffmpeg',['-v','error','-i',input,'-vf',`scale=${side}:${side}:flags=lanczos`,'-an','-c:v','libx264','-preset','slow','-crf',String(crf),'-profile:v','high','-g','60','-movflags','+faststart','-threads','2','-y',output]);
  const result=await run('ffmpeg',['-hide_banner','-i',output,'-i',input,'-lavfi',`[1:v]scale=${side}:${side}:flags=lanczos[reference];[0:v][reference]ssim`,'-f','null','-']);
  quality=Number(result.stderr.match(/All:([\d.]+)/)?.[1]);if(quality>=.997)break;
 }
 if(quality<.997)throw Error('Quality check failed: '+id);
 const probe=JSON.parse((await run('ffprobe',['-v','error','-select_streams','v:0','-count_frames','-show_entries','stream=width,height,nb_read_frames,r_frame_rate:format=duration','-of','json',output])).stdout),stream=probe.streams[0];
 if(stream.width!==side||stream.height!==side||Number(stream.nb_read_frames)!==180||stream.r_frame_rate!=='30/1'||Math.abs(Number(probe.format.duration)-6)>.02)throw Error('Frame or timing mismatch: '+id);
 const bytes=await readFile(output);
 return {video:`/dots-kit/motions/${version}/${id}-${side}.mp4`,width:side,height:side,fps:30,frames:180,videoBytes:bytes.length,videoSHA256:hash(bytes),ssim:quality,deliveryEncoding:`h264-high-crf${crf}`};
}
await Promise.all(Array.from({length:3},async()=>{while(queue.length){const[id,entry]=queue.shift();entry.compact=await encode(id,entry,320);entry.preview=await encode(id,entry,384);console.log(`${++finished}/${entries.length} ${id}: verified 320px and 384px delivery`);}}));
await writeFile(path,JSON.stringify(manifest,null,2)+'\n');
