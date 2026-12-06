import {idlePose,idleMotion} from './gallery-idle.mjs';
// Development-only deterministic capture. No rendering/encoding runs on gallery visitors.
const previewModule='/dots-kit/renderer/preset-previews.mjs';
const {PresetPreviews}=await import(/* @vite-ignore */ previewModule);
const inspectionModule='/dots-kit/renderer/inspection.mjs';
const {createInspection}=await import(/* @vite-ignore */ inspectionModule);
const FPS=30,FRAMES=180,SIDE=512;
const status=document.querySelector('#status'),log=document.querySelector('#log'),canvas=document.querySelector('#output'),ctx=canvas.getContext('2d',{alpha:false});
let engine,previews,files=[],entries=[],first=0;
const catalog=await(await fetch('/dots-kit/catalog.json')).json();
function bounds(data,width,height,alpha){let left=width,top=height,right=0,bottom=0;for(let y=0;y<height;y++)for(let x=0;x<width;x++)if(data[(y*width+x)*4+3]>=alpha){left=Math.min(left,x);right=Math.max(right,x+1);top=Math.min(top,y);bottom=Math.max(bottom,y+1);}return right>left&&bottom>top?{left,top,right,bottom,width:right-left,height:bottom-top}:null;}
function fittedFrame(source){const w=source.width,h=source.height,raw=document.createElement('canvas');raw.width=w;raw.height=h;const r=raw.getContext('2d',{willReadFrequently:true});r.drawImage(source,0,0);const b=bounds(r.getImageData(0,0,w,h).data,w,h,8);if(!b)return null;const s=Math.min(w/b.width,h/b.height)*.9,x=.5-(b.left+b.right)/(2*w)*s,y=.95-b.bottom/h*s;const framed=document.createElement('canvas');framed.width=framed.height=512;const c=framed.getContext('2d',{willReadFrequently:true});c.imageSmoothingQuality='high';c.drawImage(raw,x*512,y*512,s*512,s*512);const f=bounds(c.getImageData(0,0,512,512).data,512,512,1);if(!f)return null;const fit=Math.min(512/f.width,512/f.height);return{presentation:{scale:s*fit,translateX:x*fit+.5-(f.left+f.right)/1024*fit,translateY:y*fit+.5-(f.top+f.bottom)/1024*fit}};}
async function initialize(){if(engine)return;status.textContent='Loading renderer';const runtime='/dots-kit/runtime/single-thread/';const {default:create}=await import(/* @vite-ignore */ runtime+'orbit-characters.mjs');engine=await create({locateFile:file=>runtime+file});previews=new PresetPreviews(engine,fittedFrame);}
async function render(preset){
 const config={codec:'avc1.42001f',width:SIDE,height:SIDE,framerate:FPS,bitrate:3_800_000,bitrateMode:'variable',latencyMode:'quality',avc:{format:'annexb'}};
 const supported=await VideoEncoder.isConfigSupported(config);if(!supported.supported)throw Error('H.264 encoder unavailable');
 const parts=[];let encodingError,encoder=new VideoEncoder({output(chunk){const bytes=new Uint8Array(chunk.byteLength);chunk.copyTo(bytes);parts.push(bytes);},error(error){encodingError=error;}});encoder.configure(config);
 let manual=false,scheduled=0,time=0,index=0,poster;
 const schedule=previews.schedule.bind(previews);
 previews.schedule=()=>{if(!manual)return schedule();if(scheduled||!previews.preview||previews.preview.waiting)return;scheduled=setTimeout(()=>{scheduled=0;const {roll,...pose}=idlePose(preset.id,index,FRAMES);previews.preview.character.setReducedMotion(true);previews.preview.projection.update(pose);previews.lastTick=undefined;time+=1000/FPS;previews.tick(time);},0);};
 const channel=new MessageChannel();let finish,fail;const done=new Promise((resolve,reject)=>{finish=resolve;fail=reject;});
 const timeout=setTimeout(()=>fail(Error('Capture timeout: '+preset.id)),90000);
 channel.port2.onmessage=async event=>{const image=event.data;if(!(image instanceof ImageBitmap)){fail(Error('Missing frame'));return;}try{
  if(!manual){image.close();manual=true;time=previews.preview.motionStartedAt;channel.port2.postMessage('next');return;}
  ctx.fillStyle='#181818';ctx.fillRect(0,0,SIDE,SIDE);ctx.save();ctx.translate(SIDE/2,SIDE/2);ctx.rotate(idlePose(preset.id,index,FRAMES).roll);ctx.drawImage(image,-SIDE/2,-SIDE/2);ctx.restore();image.close();
  if(!poster)poster=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
  const frame=new VideoFrame(canvas,{timestamp:Math.round(index*1e6/FPS),duration:Math.round(1e6/FPS)});encoder.encode(frame,{keyFrame:index%30===0});frame.close();index++;
  if(index%12===0)status.textContent=`${preset.title}: ${index}/${FRAMES} frames`;
  if(encoder.encodeQueueSize>4)await encoder.flush();if(encodingError)throw encodingError;
  if(index===FRAMES){await encoder.flush();finish({poster,video:new Blob(parts),id:preset.id,frames:index,fps:FPS,width:SIDE,height:SIDE,motion:idleMotion(preset.id)});return;}
  channel.port2.postMessage('next');
 }catch(error){fail(error);}};
 try{
  const state=Uint8Array.from(atob(preset.appearance),c=>c.charCodeAt(0));
  const starting=previews.add(preset.id,channel.port1,0,{state,animation:'idle'});
  const view=previews.preview;view.projection.dispose();const camera=createInspection(view.canvas,{changed(){},invalidate(){},cancelNative(){},activate(){}});camera.update({mode:'orbit',zoom:.5});view.projection=camera;view.releaseProjection=()=>camera.dispose();view.wide=false;view.context.canvas.width=view.context.canvas.height=SIDE;view.context.imageSmoothingQuality='high';view.context.globalCompositeOperation='copy';
  const [,result]=await Promise.all([starting,done]);return result;
 }finally{clearTimeout(timeout);clearTimeout(scheduled);channel.port2.close();previews.remove();previews.schedule=schedule;if(encoder.state!=='closed')encoder.close();}
}
function tar(files){const out=[],enc=new TextEncoder();for(const file of files){const h=new Uint8Array(512);const field=(offset,length,value)=>h.set(enc.encode(value).subarray(0,length),offset);field(0,100,file.name);field(100,8,'0000644\0');field(108,8,'0000000\0');field(116,8,'0000000\0');field(124,12,file.bytes.length.toString(8).padStart(11,'0')+'\0');field(136,12,'00000000000\0');h.fill(32,148,156);h[156]=48;field(257,6,'ustar\0');field(263,2,'00');let sum=0;for(const b of h)sum+=b;field(148,8,sum.toString(8).padStart(6,'0')+'\0 ');out.push(h,file.bytes,new Uint8Array((512-file.bytes.length%512)%512));}return new Blob([...out,new Uint8Array(1024)],{type:'application/x-tar'});}
document.querySelector('#render').onclick=async()=>{const button=document.querySelector('#render'),download=document.querySelector('#download');button.disabled=download.disabled=true;files=[];entries=[];log.textContent='';first=Number(document.querySelector('#start').value);const count=Number(document.querySelector('#count').value);try{await initialize();for(const preset of catalog.presets.slice(first,first+count)){const capture=await render(preset);files.push({name:preset.id+'.h264',bytes:new Uint8Array(await capture.video.arrayBuffer())},{name:preset.id+'.png',bytes:new Uint8Array(await capture.poster.arrayBuffer())});entries.push({id:preset.id,frames:capture.frames,fps:FPS,width:SIDE,height:SIDE,motion:idleMotion(preset.id)});log.textContent+=`${entries.length}: ${preset.title} (${capture.video.size} video bytes)\n`;}status.textContent=`Complete: ${entries.length} characters`;download.disabled=false;}catch(error){status.textContent=String(error);console.error(error);}finally{button.disabled=false;}};
document.querySelector('#download').onclick=()=>{const data=[...files,{name:'manifest.json',bytes:new TextEncoder().encode(JSON.stringify({first,entries},null,2))}],url=URL.createObjectURL(tar(data)),a=document.createElement('a');a.href=url;a.download=`dots-gallery-v3-idles-${first}-${entries.length}.tar`;a.click();setTimeout(()=>URL.revokeObjectURL(url),60000);document.querySelector('#start').value=String(first+entries.length);};
