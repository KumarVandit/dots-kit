import test from 'node:test';
import assert from 'node:assert/strict';
import { WheelPaging } from '../src/native/wheel-paging.js';
import { wrapPage } from '../src/native/pager-motion.js';

test('successive horizontal gestures continue without a vertical reset or long pause',()=>{
  const wheel=new WheelPaging();let position=0;
  // Each new gesture arrives inside the old 220ms lock window.
  for(let index=0;index<12;index++){
    position=wheel.move(position,100,index*130,400);
    const end=wheel.finish(position,400)!;
    assert.equal(end.page,index+1);assert.equal(wheel.active,false);
    position=end.page*400;
  }
  assert.equal(wrapPage(position/400,5),2);
});
test('an uninterrupted wheel stream can traverse more than one page',()=>{
  const wheel=new WheelPaging();let position=0;
  for(let index=0;index<12;index++)position=wheel.move(position,80,index*16,400);
  assert.equal(position,960);assert.equal(wheel.finish(position,400)!.page,3);
});
test('tiny momentum tails settle in place but never lock out the next deliberate scroll',()=>{
  const wheel=new WheelPaging();
  for(let index=0;index<6;index++){
    const position=wheel.move(400,3,index*130,400);
    assert.equal(wheel.finish(position,400)!.page,1);
  }
  assert.equal(wheel.finish(wheel.move(400,100,800,400),400)!.page,2);
});
test('reversing and circular boundaries work without restarting the input system',()=>{
  const wheel=new WheelPaging();
  assert.equal(wrapPage(wheel.finish(wheel.move(1600,100,0,400),400)!.page,5),0);
  assert.equal(wrapPage(wheel.finish(wheel.move(0,-100,130,400),400)!.page,5),4);
  wheel.move(0,50,260,400);wheel.clear();assert.equal(wheel.finish(50,400),undefined);
  assert.equal(wheel.finish(wheel.move(0,100,390,400),400)!.page,1);
});
