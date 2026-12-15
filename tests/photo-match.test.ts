import test from 'node:test';
import assert from 'node:assert/strict';
import {photoShape,photoColor,photoDotAppearance,type FacePoint} from '../experiments/photo-dot/photo-match.js';
import {readCustomColor,isNamedAppearance} from '../src/native/custom-colors.js';
import {decodeAppearance,encodeAppearance} from '../src/native/state.js';

function face(ratio=1.32,jaw=.8,temple=1):FacePoint[]{
 const points=Array.from({length:478},()=>({x:.5,y:.4}));
 points[10]={x:.5,y:.4-ratio*.15};points[152]={x:.5,y:.4+ratio*.15};
 points[234]={x:.35,y:.4};points[454]={x:.65,y:.4};
 points[172]={x:.5-jaw*.15,y:.55};points[397]={x:.5+jaw*.15,y:.55};
 points[127]={x:.5-temple*.15,y:.3};points[356]={x:.5+temple*.15,y:.3};return points;
}
test('photo matching uses outline proportions and remains stable under rotation and image scaling',()=>{
 assert.equal(photoShape(face(1.1),200,200),'circle');assert.equal(photoShape(face(1.6),200,200),'capsule');assert.equal(photoShape(face(1.3,.7),200,200),'heart');assert.equal(photoShape(face(1.3,.9),200,200),'rounded_cube');
 const source=face(),angle=.25,rotated=source.map(({x,y})=>({x:.5+(x-.5)*Math.cos(angle)-(y-.4)*Math.sin(angle),y:.4+(x-.5)*Math.sin(angle)+(y-.4)*Math.cos(angle)}));
 assert.equal(photoShape(rotated,400,400),photoShape(source,200,200));
 assert.throws(()=>photoShape([],200,200));assert.throws(()=>photoShape(face(),0,200));
});
test('the palette uses clothing rather than face pixels; neutral portraits have a fixed colorful fallback',()=>{
 function image(faceColor:number[]){const pixels=new Uint8ClampedArray(200*200*4);for(let y=0;y<200;y++)for(let x=0;x<200;x++){const color=y>133&&x>50&&x<150?[40,170,230]:x>65&&x<135&&y>35&&y<125?faceColor:[128,128,128];pixels.set([...color,255],(y*200+x)*4);}return pixels;}
 const points=face();assert.equal(photoColor(image([245,190,140]),200,200,points),'#28AAE6');assert.equal(photoColor(image([70,40,20]),200,200,points),'#28AAE6');
 const neutral=new Uint8ClampedArray(200*200*4);for(let i=0;i<neutral.length;i+=4)neutral.set([128,128,128,255],i);
 assert.equal(photoColor(neutral,200,200,points),'#20BFA9');
});
test('each photo style produces an editable, custom-colored appearance without retaining a photo',()=>{
 for(const style of ['simple','playful','classic'] as const)for(const shape of ['circle','capsule','heart','rounded_cube','rounded_diamond','rounded_triangle'] as const){const state=photoDotAppearance({shape,color:'#28AAE6'},style);assert.equal(isNamedAppearance(state),false);assert.equal(readCustomColor(state),'#28AAE6');assert.deepEqual(decodeAppearance(encodeAppearance(state)),state);assert.ok(state.length<512);}
 assert.throws(()=>photoDotAppearance({shape:'circle',color:'not a color'},'simple'));
});
