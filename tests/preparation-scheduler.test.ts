import test from 'node:test';
import assert from 'node:assert/strict';
import { PreparationScheduler } from '../src/native/preparation-scheduler.js';

test('continuous paging never starts speculative fitting, including hovered thumbnails', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const requests: unknown[] = [];
  const scheduler = new PreparationScheduler((...args) => requests.push(args));
  scheduler.interaction(true);
  for (let i=0;i<100;i++) {
    const category=2+i%3;
    scheduler.request(category); scheduler.prioritize(category,'hovered');
    t.mock.timers.tick(40);
  }
  assert.deepEqual(requests,[]);
  scheduler.interaction(false);
  t.mock.timers.tick(349); assert.deepEqual(requests,[]);
  t.mock.timers.tick(1); assert.deepEqual(requests,[[2,undefined]]);
  scheduler.clear();
});

test('a new gesture stops existing work once and cancels the idle deadline', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const requests: unknown[] = [];
  const scheduler = new PreparationScheduler((...args) => requests.push(args));
  scheduler.request(3); t.mock.timers.tick(350);
  scheduler.interaction(true); scheduler.interaction(true);
  assert.deepEqual(requests,[[3,undefined],[-1]]);
  scheduler.interaction(false); t.mock.timers.tick(300);
  scheduler.interaction(true); t.mock.timers.tick(1000);
  assert.equal(requests.length,2);
  scheduler.interaction(false); t.mock.timers.tick(350);
  assert.deepEqual(requests,[[3,undefined],[-1],[3,undefined]]);
  scheduler.clear();
});

test('only the final category warms and explicit hover priority survives the quiet period', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const requests: unknown[] = [];
  const scheduler = new PreparationScheduler((...args) => requests.push(args));
  scheduler.request(2); t.mock.timers.tick(200);
  scheduler.request(4); scheduler.prioritize(4,'beret');
  t.mock.timers.tick(350);
  assert.deepEqual(requests,[[4,'beret']]);
  scheduler.prioritize(4,'headphones');
  assert.deepEqual(requests.at(-1),[4,'headphones']);
  scheduler.request(-1); t.mock.timers.tick(1000);
  assert.deepEqual(requests.at(-1),[-1]);
  scheduler.request(2); scheduler.clear(); t.mock.timers.tick(1000);
  assert.equal(requests.length,3);
});

test('cleanup cannot restart work when the pager releases, and effect replay can request again', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const requests: unknown[] = [];
  const scheduler = new PreparationScheduler((...args) => requests.push(args));
  scheduler.request(2); scheduler.interaction(true); scheduler.clear();
  scheduler.interaction(false); t.mock.timers.tick(1000);
  assert.deepEqual(requests,[]);
  scheduler.request(4); t.mock.timers.tick(350);
  assert.deepEqual(requests,[[4,undefined]]);
  scheduler.clear();
});

test('continuous vertical scroll pauses warming until quiet without restarting during a swipe',t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const calls:unknown[]=[];const scheduler=new PreparationScheduler((...args)=>calls.push(args));
  scheduler.request(4);t.mock.timers.tick(350);
  for(let i=0;i<20;i++){scheduler.defer();t.mock.timers.tick(40);}
  assert.deepEqual(calls,[[4,undefined],[-1]]);
  t.mock.timers.tick(310);assert.deepEqual(calls.at(-1),[4,undefined]);
  scheduler.interaction(true);scheduler.defer();t.mock.timers.tick(1000);
  assert.deepEqual(calls.at(-1),[-1]);
  scheduler.interaction(false);t.mock.timers.tick(350);
  assert.deepEqual(calls.at(-1),[4,undefined]);scheduler.clear();
});
