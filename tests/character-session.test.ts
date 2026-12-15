import test from 'node:test';
import assert from 'node:assert/strict';
import {CharacterSession} from '../src/native/character-session.js';

test('delayed props and animation replies cannot cross editor -> motion -> editor handoffs',()=>{
  const session=new CharacterSession(),state=Uint8Array.of(1);
  session.enter(state,false);
  const oldProps={ownerId:session.id,presentation:'editor'};
  assert.ok(session.accepts(oldProps));
  session.enter(state,true);
  const oldMotion={ownerId:session.id,presentation:'avatar'};
  assert.equal(session.accepts(oldProps),false);
  session.enter(state,false);
  assert.equal(session.accepts(oldProps),false,'returning to the same mode is a different lease');
  assert.equal(session.accepts(oldMotion),false);
  assert.ok(session.accepts({ownerId:session.id,presentation:'editor'}));
});

test('another character gets a new lease while ordinary tabs, edits and motions retain theirs',()=>{
  const session=new CharacterSession(),first=Uint8Array.of(1);
  session.enter(first,true);const id=session.id;
  for(let n=0;n<10;n++)assert.equal(session.enter(first,true),false);
  assert.equal(session.id,id,'same activity renderer keeps its scene and clock');
  assert.equal(session.enter(first.slice(),true),true);
  assert.equal(session.accepts({ownerId:id,presentation:'avatar'}),false);
});
