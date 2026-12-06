import {readFile,writeFile,mkdir,mkdtemp,copyFile}from'node:fs/promises';
import{tmpdir}from'node:os';import{join,resolve}from'node:path';import{execFile}from'node:child_process';import{promisify}from'node:util';import{createHash}from'node:crypto';
const exec=promisify(execFile),root=resolve(import.meta.dirname,'..'),catalog=JSON.parse(await readFile(join(root,'public/dots-kit/catalog.json'),'utf8')),known=new Set(catalog.presets.map(p=>p.id));
const manifestPath=join(root,'public/dots-kit/catalog-media.json'),manifest=JSON.parse(await readFile(manifestPath,'utf8')),out=join(root,'public/dots-kit/motions/v3');await mkdir(out,{recursive:true});
for(const archive of process.argv.slice(2)){
 const names=(await exec('tar',['-tf',archive])).stdout.trim().split('\n');if(names.some(n=>!/^([a-z0-9_-]+\.(h264|png)|manifest\.json)$/.test(n)))throw Error('Unexpected archive member');
 const dir=await mkdtemp(join(tmpdir(),'dots-gallery-'));await exec('tar',['-xf',archive,'-C',dir]);const batch=JSON.parse(await readFile(join(dir,'manifest.json'),'utf8'));
 for(const item of batch.entries){if(!known.has(item.id)||item.width!==512||item.height!==512||item.frames!==180||item.fps!==30)throw Error('Invalid capture metadata');
  const video=join(out,item.id+'.mp4'),poster=join(out,item.id+'.png');
  // -r controls packet timestamps. Remux only: never re-encode or lower quality.
  await exec('ffmpeg',['-v','error','-r','30','-i',join(dir,item.id+'.h264'),'-c','copy','-movflags','+faststart','-y',video]);await copyFile(join(dir,item.id+'.png'),poster);
  const probe=JSON.parse((await exec('ffprobe',['-v','error','-select_streams','v:0','-show_entries','stream=width,height,nb_frames,r_frame_rate:format=duration','-of','json',video])).stdout),stream=probe.streams[0];
  if(stream.width!==512||stream.height!==512||Number(stream.nb_frames)!==180||stream.r_frame_rate!=='30/1'||Math.abs(Number(probe.format.duration)-180/30)>.02)throw Error('Invalid movie: '+item.id);
  const frames=(await exec('ffmpeg',['-v','error','-i',video,'-vf','fps=2','-f','framemd5','-'])).stdout.split('\n').filter(l=>l&&!l.startsWith('#')).map(l=>l.split(',').at(-1).trim());
  if(new Set(frames).size<12)throw Error('Insufficient motion: '+item.id);
  const v=await readFile(video),p=await readFile(poster);if(p.readUInt32BE(16)!==512||p.readUInt32BE(20)!==512)throw Error('Invalid poster');
  manifest[item.id]={video:`/dots-kit/motions/v3/${item.id}.mp4`,poster:`/dots-kit/motions/v3/${item.id}.png`,width:512,height:512,fps:30,frames:180,motion:item.motion,videoBytes:v.length,posterBytes:p.length,videoSHA256:createHash('sha256').update(v).digest('hex'),posterSHA256:createHash('sha256').update(p).digest('hex'),uniqueSampledFrames:new Set(frames).size};console.log(item.id,v.length,p.length);
 }
 await writeFile(manifestPath,JSON.stringify(manifest,null,2)+'\n');
}
