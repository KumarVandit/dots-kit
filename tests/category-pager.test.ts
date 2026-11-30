import test from 'node:test';
import assert from 'node:assert/strict';
import { pageAfterDrag } from '../src/native/useCategoryPager.js';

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
