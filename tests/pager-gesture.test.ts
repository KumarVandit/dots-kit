import test from 'node:test';
import assert from 'node:assert/strict';
import {PagerGesture} from '../src/native/pager-gesture.js';

test('a vertical drag ending inside its original card never becomes a tap or changes collection',()=>{
  const gesture=new PagerGesture(50,150);
  gesture.move(52,165);gesture.move(53,200);
  assert.equal(gesture.axis,'vertical');
  assert.equal(gesture.suppressClick,true);
  assert.equal(gesture.pageStep(304,1),0);
});
test('vertical intent remains locked when scrolling later drifts sideways',()=>{
  const gesture=new PagerGesture(100,200);
  gesture.move(103,216);gesture.move(250,240);
  assert.equal(gesture.axis,'vertical');assert.equal(gesture.pageStep(304,2),0);
});
test('ambiguous diagonals are not captured as horizontal swipes',()=>{
  const gesture=new PagerGesture(0,0);
  gesture.move(9,8);assert.equal(gesture.axis,'pending');
  gesture.move(60,54);assert.equal(gesture.pageStep(304,1),0);
  assert.equal(gesture.suppressClick,true);
  gesture.move(64,90);assert.equal(gesture.axis,'vertical');
});
test('deliberate horizontal swipes move one page and cannot activate a card',()=>{
  for(const width of [304,374,414]){
    const gesture=new PagerGesture(250,250);gesture.move(180,252);gesture.move(50,255);
    assert.equal(gesture.axis,'horizontal');assert.equal(gesture.pageStep(width,-.8),1);
    assert.equal(gesture.suppressClick,true);
  }
});
test('returning to the starting point or making a short drag never turns into a tap',()=>{
  const gesture=new PagerGesture(0,0);gesture.move(12,0);gesture.move(0,0);
  assert.equal(gesture.suppressClick,true);assert.equal(gesture.pageStep(304,0),0);
});
test('ordinary taps retain small finger jitter and do not inherit a previous drag',()=>{
  const old=new PagerGesture(0,0);old.move(-100,0);assert.equal(old.suppressClick,true);
  const tap=new PagerGesture(40,60);tap.move(44,63);
  assert.equal(tap.suppressClick,false);assert.equal(tap.pageStep(304,0),0);
});
test('cancelled touch and pinch gestures never activate cards or commit a swipe',()=>{
  for(const moved of [false,true]){
    const gesture=new PagerGesture(0,0);if(moved)gesture.move(-170,0);gesture.cancel();
    assert.equal(gesture.suppressClick,true);assert.equal(gesture.pageStep(304,-1),0);
  }
});
test('a final coalesced pointer position still distinguishes a drag from a tap',()=>{
  const gesture=new PagerGesture(20,100);gesture.move(22,150);
  assert.equal(gesture.suppressClick,true);assert.equal(gesture.pageStep(304,0),0);
});
