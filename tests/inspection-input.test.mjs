import test from 'node:test';
import assert from 'node:assert/strict';

// Exercise the input adapter without a GPU or a browser automation harness.
const original = {gl:globalThis.WebGL2RenderingContext,document:globalThis.document,add:globalThis.addEventListener};
globalThis.WebGL2RenderingContext=class {};
const windowEvents=new EventTarget(),documentEvents=Object.assign(new EventTarget(),{hidden:false});
globalThis.document=documentEvents;
globalThis.addEventListener=windowEvents.addEventListener.bind(windowEvents);
const {createInspection}=await import('../public/dots-kit/renderer/inspection.mjs');
test.after(()=>{
  for(const [key,value]of [['WebGL2RenderingContext',original.gl],['document',original.document],['addEventListener',original.add]]){
    if(value===undefined)delete globalThis[key];else globalThis[key]=value;
  }
});
function fixture(){
  const captures=new Set(),views=[];let activations=0;
  const canvas=Object.assign(new EventTarget(),{style:{},clientWidth:400,clientHeight:400,
    setAttribute(){},removeAttribute(){},focus(){},setPointerCapture(id){captures.add(id);},hasPointerCapture(id){return captures.has(id);},releasePointerCapture(id){captures.delete(id);},
  });
  const input=createInspection(canvas,{changed:view=>views.push({...view}),invalidate(){},cancelNative(){},activate(){activations++;}});
  input.update({mode:'orbit'});
  const emit=(type,values={})=>{
    const event=new Event(type,{cancelable:true});
    for(const[key,value]of Object.entries({pointerId:1,button:0,clientX:100,clientY:100,timeStamp:100,...values}))Object.defineProperty(event,key,{value});
    canvas.dispatchEvent(event);return event;
  };
  return{canvas,input,emit,views,captures,get activations(){return activations;}};
}
test('preview tap jitter never rotates the camera; a real drag never activates',()=>{
  const f=fixture();try{
    f.emit('pointerdown');f.emit('pointermove',{clientX:103,clientY:102});
    assert.equal(f.views.length,0);f.emit('pointerup',{clientX:103,clientY:102,timeStamp:160});assert.equal(f.activations,1);
    f.emit('pointerdown');f.emit('pointermove',{clientX:150});assert.equal(f.views.length,1);
    f.emit('pointerup',{clientX:150,timeStamp:180});assert.equal(f.activations,1);assert.equal(f.captures.size,0);
  }finally{f.input.dispose();}
});
test('viewport-only updates retain the live drag position and grabbing cursor',()=>{
  const f=fixture();try{
    f.emit('pointerdown');f.emit('pointermove',{clientX:140});const first=f.views.at(-1).yaw;
    f.input.update(undefined,.8);assert.equal(f.canvas.style.cursor,'grabbing');
    f.emit('pointermove',{clientX:180});assert.ok(Math.abs(f.views.at(-1).yaw-first*2)<1e-10);
  }finally{f.input.dispose();}
});
test('the first pinch move zooms and lifting either finger never triggers a tap',()=>{
  const f=fixture();try{
    f.emit('pointerdown');f.emit('pointerdown',{pointerId:2,clientX:200});
    f.emit('pointermove',{pointerId:2,clientX:250});assert.equal(f.views.at(-1).zoom,1.5);
    f.emit('pointerup',{pointerId:2,clientX:250});f.emit('pointerup');assert.equal(f.activations,0);
  }finally{f.input.dispose();}
});
test('right dragging pans and cancellation or window blur releases pointer capture',()=>{
  const f=fixture();try{
    f.emit('pointerdown',{button:2});f.emit('pointermove',{button:2,clientX:150});assert.equal(f.views.at(-1).panX,.125);
    f.emit('pointercancel',{button:2,clientX:150});assert.equal(f.captures.size,0);assert.equal(f.activations,0);
    f.emit('pointerdown');windowEvents.dispatchEvent(new Event('blur'));assert.equal(f.captures.size,0);
    const before=f.views.length;f.emit('pointermove',{clientX:190});assert.equal(f.views.length,before);
    f.emit('pointerdown');f.emit('pointerup',{timeStamp:130});assert.equal(f.activations,1);
  }finally{f.input.dispose();}
});
test('keyboard repeats do not restart animations and Home resets the view',()=>{
  const f=fixture();try{
    f.emit('keydown',{key:'Enter',repeat:true});assert.equal(f.activations,0);
    f.emit('keydown',{key:'Enter',repeat:false});assert.equal(f.activations,1);
    f.emit('keydown',{key:'ArrowRight'});assert.notEqual(f.views.at(-1).yaw,0);
    f.emit('keydown',{key:'Home'});assert.equal(f.views.at(-1).yaw,0);assert.equal(f.views.at(-1).zoom,1);
  }finally{f.input.dispose();}
});
