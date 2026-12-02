import test from 'node:test';
import assert from 'node:assert/strict';
import {galleryCaptureLayout,alignGalleryBody,galleryBodyAnchor} from '../public/dots-kit/renderer/gallery-framing.mjs';
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-9,`${a} != ${b}`);

test('overscan keeps the same neutral character height as the starters for narrow and wide cards',()=>{
 for(const reference of [{scale:1.4,translateX:-.2,translateY:-.1},{scale:2.1,translateX:-.4,translateY:-.6}]){
  const neutralHeight=1/reference.scale;
  const narrow=galleryCaptureLayout(reference,false),wide=galleryCaptureLayout(reference,true);
  near(neutralHeight*.5*narrow.scale*384,.9*384);
  near(neutralHeight*.5*wide.scale*768,.9*384);
 }
});
test('wider framing reserves room around the body without squeezing either axis',()=>{
 const reference={scale:1.5,translateX:-.25,translateY:-.25};
 const frame=galleryCaptureLayout(reference,true);
 const project=x=>frame.translateX+frame.scale*(.5*(x-.5)+.5);
 // At this neutral fit, the full body is 0.9 logical cells wide and the stage
 // is two cells: the hand/tablet can extend another 0.6 cells on its right.
 const left=project(1/6),right=project(5/6);
 near((right-left)*2,.9);assert.ok(left>0&&right+.3<1);
 const centerY=frame.translateY+frame.scale*.5;near(centerY,.5);
});


test('activity rest-pose shrink and camera overscan cannot change the displayed body size',()=>{
 const body={left:.2,top:.1,right:.8,bottom:.9};
 for(const nativeScale of [.5,.435,.4]){const live={left:.5+(.2-.5)*nativeScale,top:.5+(.1-.5)*nativeScale,right:.5+(.8-.5)*nativeScale,bottom:.5+(.9-.5)*nativeScale};const alignment=alignGalleryBody(body,live);
  for(const axis of ['X','Y']){const first=axis==='X'?'left':'top',last=axis==='X'?'right':'bottom';near(alignment.scale*live[first]+alignment[`translate${axis}`],body[first]);near(alignment.scale*live[last]+alignment[`translate${axis}`],body[last]);}
 }
});
test('body fitting ignores low-alpha shadows instead of zooming the mascot out',()=>{
 const pixels=new Uint8Array(8*8*4);for(let y=2;y<6;y++)for(let x=3;x<5;x++)pixels[(y*8+x)*4+3]=255;for(let x=0;x<8;x++)pixels[(7*8+x)*4+3]=40;
 assert.deepEqual(galleryBodyAnchor(pixels,8,8),{left:3/8,top:2/8,right:5/8,bottom:6/8});
});
