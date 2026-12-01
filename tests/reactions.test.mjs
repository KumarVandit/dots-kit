import test from 'node:test';
import assert from 'node:assert/strict';
import { playPreviewReaction } from '../public/dots-kit/renderer/reactions.mjs';

test('named characters use their authored signature and custom characters fall back without changing the selected motion', () => {
  const calls=[];
  assert.equal(playPreviewReaction({playReaction(kind){calls.push(kind);return 0;}},'signature'),0);
  assert.deepEqual(calls,[2]);
  calls.length=0;
  assert.equal(playPreviewReaction({playReaction(kind){calls.push(kind);return kind===2?2:0;}},'signature'),0);
  assert.deepEqual(calls,[2,1]);
});

test('changing or replaying a reaction interrupts the previous release instead of dropping the click', () => {
  let playing=true;const calls=[];
  const character={playReaction(kind){calls.push(kind);return playing?1:0;},setActive(value){calls.push(value);if(!value)playing=false;}};
  assert.equal(playPreviewReaction(character,'wave'),0);
  assert.deepEqual(calls,[1,false,true,1]);
});

test('signature fallback retries the correct reaction after a busy custom wave', () => {
  let busy=true;const calls=[];
  const character={playReaction(kind){calls.push(kind);return kind===2?2:busy?1:0;},setActive(value){if(!value)busy=false;}};
  assert.equal(playPreviewReaction(character,'signature'),0);
  assert.deepEqual(calls,[2,1,2,1]);
});

test('unavailable renderers are never reactivated', () => {
  assert.equal(playPreviewReaction({playReaction(){return 3;},setActive(){assert.fail('must not reactivate unavailable renderers');}},'wave'),3);
});
