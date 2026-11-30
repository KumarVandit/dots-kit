import test from 'node:test';
import assert from 'node:assert/strict';
import { createPreviewTap } from '../public/dots-kit/renderer/preview-tap.mjs';
import { CharacterActivityController } from '../public/dots-kit/renderer/activity.mjs';

const pointer = (type, x=20, y=30, timeStamp=100, pointerId=1) => ({type,clientX:x,clientY:y,timeStamp,pointerId});

test('a short preview tap activates once, allowing small hand movement',()=>{
  const tap=createPreviewTap();
  tap.down(pointer('pointerdown'));tap.move(pointer('pointermove',23,32,120));
  assert.equal(tap.end(pointer('pointerup',23,32,180)),true);
  assert.equal(tap.end(pointer('lostpointercapture',23,32,181)),false);
});
test('orbit drags stay drags even when the pointer returns to its starting point',()=>{
  const tap=createPreviewTap();tap.down(pointer('pointerdown'));
  tap.move(pointer('pointermove',90,30,130));tap.move(pointer('pointermove',20,30,150));
  assert.equal(tap.end(pointer('pointerup',20,30,180)),false);
});
test('pinching, panning, long presses and cancellations never play an animation',()=>{
  const tap=createPreviewTap();
  tap.down(pointer('pointerdown'));tap.down(pointer('pointerdown',40,30,110,2));
  assert.equal(tap.end(pointer('pointerup',40,30,150,2)),false);
  assert.equal(tap.end(pointer('pointerup',20,30,180)),false);
  tap.down(pointer('pointerdown'),false);assert.equal(tap.end(pointer('pointerup')),false);
  tap.down(pointer('pointerdown'));assert.equal(tap.end(pointer('pointerup',20,30,700)),false);
  tap.down(pointer('pointerdown'));assert.equal(tap.end(pointer('pointercancel')),false);
  tap.down(pointer('pointerdown'));tap.clear();assert.equal(tap.end(pointer('pointerup')),false);
});
test('activity previews restart explicitly, stop cleanly, and defer while framing',()=>{
  const controller=new CharacterActivityController(),commands=[];
  const character={applyActivity(command){commands.push(command);return 0;}};
  assert.equal(controller.bind(character),true);
  controller.requested={kind:5,turnId:'preview-1'};
  assert.equal(controller.apply(character,true),true);assert.equal(commands.length,1);
  assert.equal(controller.apply(character,false),true);
  const first=commands.at(-1);assert.equal(first.activity,5);assert.equal(first.command,1);
  controller.apply(character,false);assert.equal(commands.length,2);
  controller.requested={kind:5,turnId:'preview-2'};controller.apply(character,false);
  assert.ok(commands.at(-1).episodeId>first.episodeId);
  controller.requested={kind:0,turnId:null};controller.apply(character,false);
  assert.equal(commands.at(-1).command,2);assert.equal(commands.at(-1).activity,5);
});
