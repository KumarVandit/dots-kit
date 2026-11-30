import test from 'node:test';
import assert from 'node:assert/strict';
import { pageAfterDrag } from '../src/native/useCategoryPager.js';
import { springSample, springFrames, resistedPosition } from '../src/native/pager-motion.js';

test('horizontal drags change one category in either direction and stop at the ends', () => {
  assert.equal(pageAfterDrag(1,-100,8,-.2,400,4),2);
  assert.equal(pageAfterDrag(1,100,8,.2,400,4),0);
  assert.equal(pageAfterDrag(0,150,0,1,320,4),0);
  assert.equal(pageAfterDrag(3,-150,0,-1,320,4),3);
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
test('edge resistance stays continuous, increasingly resists pulling, and preserves in-range positions', () => {
  assert.equal(resistedPosition(200,400,4),200);
  const small=resistedPosition(-30,400,4),large=resistedPosition(-300,400,4);
  assert.ok(small<0&&small>-30&&large<small&&large>-300);
  assert.ok(Math.abs(large)/300<Math.abs(small)/30);
  assert.ok(resistedPosition(1300,400,4)>1200&&resistedPosition(1300,400,4)<1300);
});
