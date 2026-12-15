import {applyCustomColor} from '../../src/native/custom-colors.js';
import {decodeAppearance} from '../../src/native/state.js';
import defaults from '../../public/dots-kit/default-appearance.json';

export type PhotoStyle='simple'|'playful'|'classic';
export type PhotoShape='circle'|'capsule'|'heart'|'rounded_cube'|'rounded_diamond'|'rounded_triangle';
export type FacePoint={x:number;y:number;z?:number};
export type PhotoMatch={shape:PhotoShape;color:string};

/** Geometry only: no identity, demographic, emotion, or personality labels. */
export function photoShape(points:FacePoint[],width:number,height:number):PhotoShape{
 if(points.length<468||!Number.isFinite(width)||!Number.isFinite(height)||width<=0||height<=0)throw new Error('Try a clear, front-facing portrait.');
 const point=(id:number)=>{const p=points[id];if(!p||!Number.isFinite(p.x)||!Number.isFinite(p.y))throw new Error('Try a clear, front-facing portrait.');return{x:p.x*width,y:p.y*height};};
 const distance=(a:number,b:number)=>{const p=point(a),q=point(b);return Math.hypot(p.x-q.x,p.y-q.y);};
 const cheek=distance(234,454),length=distance(10,152),jaw=distance(172,397),temple=distance(127,356);
 if(cheek<width*.08||length<height*.08||temple===0)throw new Error('Move closer or choose a clearer portrait.');
 const ratio=length/cheek;
 if(ratio>1.48)return 'capsule';
 if(ratio<1.18)return 'circle';
 if(jaw/temple<.76)return 'heart';
 if(jaw/cheek>.86)return 'rounded_cube';
 if(temple/cheek<.88)return 'rounded_diamond';
 return 'rounded_triangle';
}

/** Prefer colors below the face, then the scene outside it. The face region is
 * excluded; this is a scene palette, not a skin-tone match. Neutral photos get teal. */
export function photoColor(pixels:Uint8ClampedArray,width:number,height:number,points:FacePoint[]):string{
 const xs=points.map(p=>p.x),ys=points.map(p=>p.y),left=Math.min(...xs),right=Math.max(...xs),top=Math.min(...ys),bottom=Math.max(...ys);
 function sample(clothing:boolean){
  const bins=Array.from({length:24},()=>({weight:0,r:0,g:0,b:0}));
  for(let y=0;y<height;y+=3)for(let x=0;x<width;x+=3){
   const nx=x/width,ny=y/height,margin=(right-left)*.18;
   if(clothing){if(ny<bottom+.035||nx<left-margin||nx>right+margin)continue;}
   else if(nx>left-margin&&nx<right+margin&&ny>top-.12&&ny<bottom+.05)continue;
   const i=(y*width+x)*4;if(pixels[i+3]<240)continue;
   const r=pixels[i]/255,g=pixels[i+1]/255,b=pixels[i+2]/255,max=Math.max(r,g,b),min=Math.min(r,g,b),delta=max-min,saturation=max?delta/max:0;
   if(saturation<.22||max<.22||max>.99&&min>.75)continue;
   let hue=delta===0?0:max===r?((g-b)/delta+6)%6:max===g?(b-r)/delta+2:(r-g)/delta+4;hue/=6;
   const bin=bins[Math.min(23,Math.floor(hue*24))],weight=saturation;
   bin.weight+=weight;bin.r+=r*weight;bin.g+=g*weight;bin.b+=b*weight;
  }
  const best=bins.reduce((a,b)=>a.weight>=b.weight?a:b);if(best.weight<8)return;
  // Preserve the photographed hue while bringing dark fabric into the dot palette.
  const rgb=[best.r,best.g,best.b].map(value=>value/best.weight),brightest=Math.max(...rgb),scale=brightest<.6?.6/brightest:1;
  return '#'+rgb.map(value=>Math.round(Math.min(1,value*scale)*255).toString(16).padStart(2,'0')).join('').toUpperCase();
 }
 return sample(true)??sample(false)??'#20BFA9';
}

/** A plain editable appearance, using the same defaults as New dot. */
export function photoDotAppearance(match:PhotoMatch,style:PhotoStyle):Uint8Array{
 const shapes:PhotoShape[]=['circle','capsule','heart','rounded_cube','rounded_diamond','rounded_triangle'];
 if(!shapes.includes(match.shape)||!['simple','playful','classic'].includes(style))throw new Error('Choose a valid photo style.');
 const encoder=new TextEncoder(),parts:Uint8Array[]=[];
 const count=(value:number)=>{const bytes=new Uint8Array(4);new DataView(bytes.buffer).setUint32(0,value,true);parts.push(bytes);};
 const string=(value:string)=>{const bytes=encoder.encode(value);count(bytes.length);parts.push(bytes);};
 parts.push(encoder.encode('ORBAST1\0'));string(match.shape);string('teal');string(style==='playful'?'double_highlights':'oval');string(style==='classic'?'tall_oval_frames':'none');
 const accessories=style==='playful'?['beret']:style==='classic'?['bow']:[];
 count(accessories.length);accessories.forEach(string);count(0);
 parts.push(decodeAppearance(defaults.state).slice(-6));
 const bytes=new Uint8Array(parts.reduce((size,part)=>size+part.length,0));let offset=0;for(const part of parts){bytes.set(part,offset);offset+=part.length;}
 return applyCustomColor(bytes,match.color);
}
