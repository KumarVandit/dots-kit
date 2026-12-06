import test from 'node:test';import assert from 'node:assert/strict';import{readFileSync}from'node:fs';
import{idlePose,idleMotion,IDLE_MOTIONS}from'../scripts/gallery-idle.mjs';
test('all catalog characters use varied, bounded, prop-free idle loops',()=>{
 const presets=JSON.parse(readFileSync(new URL('../public/dots-kit/catalog.json',import.meta.url))).presets,motions=new Set();
 for(const preset of presets){motions.add(idleMotion(preset.id));const start=idlePose(preset.id,0,180),end=idlePose(preset.id,180,180);
  for(let frame=0;frame<180;frame++){const p=idlePose(preset.id,frame,180);assert.ok(Math.abs(p.yaw)<=.18&&Math.abs(p.pitch)<=.1);assert.ok(Math.abs(p.panY)<=.02&&Math.abs(p.roll)<=.05);assert.ok(p.zoom>=.49&&p.zoom<=.51);}
  for(const key of ['yaw','pitch','panY','roll','zoom'])assert.ok(Math.abs(start[key]-end[key])<1e-10,'the loop must close smoothly');
 }
 assert.deepEqual(motions,new Set(IDLE_MOTIONS));
});
