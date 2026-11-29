import test from 'node:test';
import assert from 'node:assert/strict';
import { inspectFrame, multiply, normalizeInspection } from '../../public/orbit/4d3311b40f55a3e2/inspection-math.mjs';

// Captured from the actual 0.12.0 native camera UBO (orthographic).
function nativeFrame() {
  const frame=new Float32Array(116);
  frame.set([1/1.82,0,0,0,0,1/1.82,0,0,0,0,-1/9.95,0,0,0,-6.05/9.95,1]);
  frame.set([1.82,0,0,0,0,1.82,0,0,0,0,-9.95,0,0,0,-6.05,1],16);
  for(let i=32;i<116;i++)frame[i]=i/10;
  frame.set([0,0,4,0],48);
  return frame;
}
function project(matrix,p) { return Array.from({length:4},(_,row)=>p.reduce((s,v,column)=>s+matrix[column*4+row]*v,0)); }
function near(a,b,epsilon=2e-5) { assert.ok(Math.abs(a-b)<epsilon,`${a} != ${b}`); }

test('360 camera keeps projection/depth reconstruction inverse at front, side, back and pitched views',()=>{
  for(const yaw of [0,Math.PI/2,Math.PI,Math.PI*2,-Math.PI/2])for(const pitch of [-1.2,0,1.2]){
    const source=nativeFrame(),state=normalizeInspection({mode:'orbit',yaw,pitch,zoom:2.4,panX:.2,panY:-.3});
    const viewed=inspectFrame(source,state),identity=multiply(viewed.subarray(0,16),viewed.subarray(16,32));
    for(let i=0;i<16;i++)near(identity[i],i%5===0?1:0);
    assert.deepEqual(viewed.subarray(32,48),source.subarray(32,48),'world light/shadow projection stays native');
    assert.deepEqual(viewed.subarray(52),source.subarray(52),'native lighting, effects, bounds remain untouched');
    assert.deepEqual(source,nativeFrame(),'WASM upload memory is never modified');
  }
});

test('side and rear views move a real 3D point and camera direction instead of flipping a bitmap',()=>{
  const frame=nativeFrame(),front=[.4,.2,.6,1];
  const side=inspectFrame(frame,normalizeInspection({yaw:Math.PI/2}));
  const back=inspectFrame(frame,normalizeInspection({yaw:Math.PI}));
  near(project(side,front)[0],-.6/1.82);
  near(project(back,front)[0],-.4/1.82);
  near(side[48],4);near(side[50],0);near(back[50],-4);
});

test('viewport fit and zoom preserve equal horizontal and vertical scale',()=>{
  for(const zoom of [.25,.5,1,3]){
    const state={...normalizeInspection(),zoom,panX:.1,panY:-.2},frame=inspectFrame(nativeFrame(),state);
    const a=project(frame,[0,0,0,1]),x=project(frame,[1,0,0,1]),y=project(frame,[0,1,0,1]);
    near(x[0]-a[0],y[1]-a[1]);near(a[0],.2);near(a[1],.4);
  }
});

test('inspection input wraps full turns and bounds malformed zoom/pan/pitch',()=>{
  const state=normalizeInspection({mode:'other',yaw:Math.PI*9,zoom:Infinity,panX:2,panY:-2,pitch:Infinity});
  assert.equal(state.mode,'play');near(state.yaw,-Math.PI);assert.equal(state.zoom,1);
  assert.equal(state.panX,1);assert.equal(state.panY,-1);assert.equal(state.pitch,0);
});
