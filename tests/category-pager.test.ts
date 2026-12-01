import test from 'node:test';
import assert from 'node:assert/strict';
import { pageAfterDrag } from '../src/native/useCategoryPager.js';
import { springSample, springFrames, closestPage, wrapPage } from '../src/native/pager-motion.js';

test('horizontal drags change one category and wrap at both ends', () => {
  assert.equal(pageAfterDrag(1,-100,8,-.2,400,4),2);
  assert.equal(pageAfterDrag(1,100,8,.2,400,4),0);
  assert.equal(pageAfterDrag(0,150,0,1,320,4),3);
  assert.equal(pageAfterDrag(3,-150,0,-1,320,4),0);
  assert.equal(pageAfterDrag(0,-900,0,-1,320,4),1);
});
test('click jitter and vertical scrolling never change categories', () => {
  assert.equal(pageAfterDrag(1,-5,0,-2,320,4),1);
  assert.equal(pageAfterDrag(1,30,160,.5,320,4),1);
  assert.equal(pageAfterDrag(1,30,5,.1,320,4),1);
  assert.equal(pageAfterDrag(1,100,0,1,0,4),1);
});
test('a deliberate short flick changes categories, but reversing or holding does not', () => {
  assert.equal(pageAfterDrag(1,-28,2,-.8,400,4),2);
  assert.equal(pageAfterDrag(1,28,2,.8,400,4),0);
  assert.equal(pageAfterDrag(1,-28,2,.8,400,4),1);
  assert.equal(pageAfterDrag(1,-28,2,0,400,4),1);
});

test('magnetic settling converges without bounce and ends at the exact page boundary', () => {
  let previous=0;
  for(let t=0;t<=.3;t+=.005){
    const {position}=springSample(0,480,0,t);
    assert.ok(position>=previous&&position<=480); previous=position;
  }
  assert.ok(Math.abs(springSample(0,480,0,.3).position-480)<.5);
  assert.equal(springFrames(0,480,0).at(-1)?.transform,'translate3d(-480px,0,0)');
});
test('interrupting and reversing preserves both the current position and velocity', () => {
  const current=springSample(0,480,900,.06);
  const retarget=springSample(current.position,0,current.velocity,0);
  assert.deepEqual(retarget,current);
  const tiny=springSample(current.position,0,current.velocity,.000001);
  assert.ok(Math.abs((tiny.position-current.position)/.000001-current.velocity)<1);
});
test('wrapping remains bounded after many turns and never skips multiple pages', () => {
  for(const count of [1,3,4,5])for(let start=-25;start<25;start++){
    assert.equal(pageAfterDrag(start,-2000,0,-1,320,count),wrapPage(start+1,count));
    assert.equal(pageAfterDrag(start,2000,0,1,320,count),wrapPage(start-1,count));
  }
  assert.equal(pageAfterDrag(0,100,0,1,320,0),0);
});
test('tab clicks choose the closest virtual occurrence across the seam', () => {
  assert.equal(closestPage(0,4,5),5);
  assert.equal(closestPage(4,0,5),-1);
  assert.equal(closestPage(2,11.9,5),12);
  assert.equal(closestPage(0,-.4,5),0);
});
test('a circular rebase preserves physical spring position and velocity', () => {
  const width=441.59375,from=4*width,to=5*width,origin=3*width;
  const frames=springFrames(from,to,900,origin);
  assert.equal(frames[0].transform,`translate3d(${-width}px,0,0)`);
  assert.equal(frames.at(-1)?.transform,`translate3d(${-2*width}px,0,0)`);
  const current=springSample(from,to,900,.08);
  assert.deepEqual(springSample(current.position,to,current.velocity,0),current);
});
