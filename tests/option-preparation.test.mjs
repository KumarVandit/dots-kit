import test from 'node:test';
import assert from 'node:assert/strict';
import {OptionPreparation} from '../public/dots-kit/renderer/option-preparation.mjs';

class Character {
  constructor(state=0){this.value=state;this.cache=new Set([state]);this.ticks=0;this.dirty=false;this.compiled=0;}
  state(){return Uint8Array.of(this.value);}
  setQuality(){}
  restore(state){this.value=state[0];this.ticks=this.cache.has(this.value)?0:3;this.dirty=true;return '';}
  select(category,value){this.value=Number(value);this.ticks=this.cache.has(this.value)?0:3;this.dirty=true;return true;}
  render(){if(this.ticks>0){this.ticks--;if(!this.ticks){this.cache.add(this.value);this.compiled++;}}this.dirty=this.ticks>0;return true;}
  preparationStats(){return{pending:this.ticks>0,failed:false};}
  hasPendingUpdate(){return this.dirty;}
}
function fixture(Type=Character,initial=0){
  const main=new Type(initial),shown=[],resources=[];let clock=0,preparer,committed=initial;
  preparer=new OptionPreparation({getCharacter:()=>main,getState:()=>main.state(),getSelected:()=>String((preparer.readCharacter??main).value),getSelections:()=>{const character=preparer.readCharacter??main;return character.selected?.()??[String(character.value)];},getQuality:()=>2,canRun:()=>!main.ticks,now:()=>clock,
    createPreview(state){const character=new Type(state[0]);const resource={character,disposed:false,show(){shown.push(character.value);},dispose(){resource.disposed=true;}};resources.push(resource);return resource;},
    async wait(){clock+=25;if(!preparer.render(clock/1000))main.render();},
    onProgress(){if(preparer?.covered&&!preparer.foreground)assert.equal(preparer.readCharacter.value,committed,'uncommitted alternatives must stay behind the live preview');},
  });
  return{main,preparer,shown,resources,set committed(value){committed=value;}};
}
async function until(condition){for(let i=0;i<1000;i++){if(condition())return;await Promise.resolve();}assert.fail('preparation did not reach expected state');}
async function finish(preparer){for(let i=0;i<20&&preparer.running;i++)await preparer.running;assert.equal(preparer.running,undefined);}

for(const [category,label] of [[2,'eyes'],[3,'glasses'],[4,'accessories']])test(`${label} prepare in the actual editor cache without replacing the committed appearance`,async()=>{
  const f=fixture();f.preparer.request(category,['1','2']);await finish(f.preparer);
  assert.deepEqual([...f.main.cache],[0,1,2]);assert.equal(f.main.value,0);assert.equal(f.main.compiled,2);
  assert.equal(f.preparer.covered,false);assert.ok(f.shown.length);assert.equal(f.resources.length,1);assert.ok(f.resources[0].disposed);
  const compiled=f.main.compiled;f.main.select(category,'2');f.main.render();assert.equal(f.main.compiled,compiled,'first visible choice uses its already prepared cache');
  f.preparer.dispose();
});
test('an in-flight matching choice finishes once without duplicating CPU preparation',async()=>{
  const f=fixture();f.preparer.request(3,['1','2']);await until(()=>f.preparer.active?.value==='1');
  await f.preparer.beforeEdit(3,'1');assert.ok(f.main.cache.has(1));assert.equal(f.preparer.foreground,true);
  f.main.select(3,'1');f.main.render();assert.equal(f.main.ticks,0);assert.equal(f.main.compiled,1);
  f.preparer.dispose();await finish(f.preparer);
});
test('all shape alternatives warm without selecting them, and subsequent shape edits reuse preparation',async()=>{
  const f=fixture();f.preparer.request(0,['1','2']);await finish(f.preparer);
  assert.equal(f.main.value,0);assert.equal(f.main.compiled,2);
  await f.preparer.beforeEdit(0,'2');f.main.select(0,'2');f.main.render();f.committed=2;
  f.preparer.resume();await finish(f.preparer);
  assert.equal(f.main.value,2);assert.equal(f.main.compiled,2);
  f.preparer.request(0,['1','2','3']);await finish(f.preparer);
  assert.equal(f.main.value,2);assert.equal(f.main.compiled,3);
  f.preparer.dispose();
});
test('a different foreground edit cancels speculative work and cannot be overwritten later',async()=>{
  const f=fixture();f.preparer.request(3,['1','2']);await until(()=>f.preparer.active?.value==='1');
  await f.preparer.beforeEdit(0,'9');f.main.select(0,'9');for(let i=0;i<4;i++)f.main.render();
  f.committed=9;
  f.preparer.resume();await finish(f.preparer);
  assert.equal(f.main.value,9);assert.equal(f.preparer.covered,false);assert.ok(f.resources[0].disposed);
  f.preparer.dispose();
});
test('disposal cancels background work, restores the committed state, and releases the live copy',async()=>{
  const f=fixture();f.preparer.request(3,['1','2']);await until(()=>f.preparer.active?.value==='1');f.preparer.dispose();await finish(f.preparer);
  assert.equal(f.main.value,0);assert.ok(f.resources[0].disposed);assert.equal(f.preparer.covered,false);
});
test('snapshot interruption restores the real appearance before reading state',async()=>{
  const f=fixture();f.preparer.request(3,['1','2']);await until(()=>f.preparer.active?.value==='1');
  await f.preparer.beforeEdit(undefined,undefined,true);assert.equal(f.main.value,0);
  f.preparer.dispose();await finish(f.preparer);
});
test('disposing after a foreground edit never rolls the requested appearance back',async()=>{
  const f=fixture();f.preparer.request(3,['1','2']);await until(()=>f.preparer.active?.value==='1');
  await f.preparer.beforeEdit(undefined,'restore');f.main.restore(Uint8Array.of(9));f.preparer.dispose();await finish(f.preparer);
  assert.equal(f.main.value,9);
});
test('leaving a customization category stops queued work without restarting it',async()=>{
  const f=fixture();f.preparer.request(3,['1','2']);await until(()=>f.preparer.active?.value==='1');
  f.preparer.stop();f.main.render();f.preparer.resume();await finish(f.preparer);
  assert.equal(f.main.value,0);assert.equal(f.preparer.queue.length,0);assert.equal(f.preparer.covered,false);assert.ok(f.resources[0].disposed);
  f.preparer.dispose();
});

test('accessory preparation caches individual removals and the complete None outfit',async()=>{
  class Outfit extends Character {
    selected(){return [1,2,4].filter(bit=>this.value&bit).map(String);}
    select(_category,value){return super.select(4,String(this.value^Number(value)));}
  }
  const f=fixture(Outfit,3);f.preparer.request(4,['1','2','4','none']);await finish(f.preparer);
  assert.equal(f.main.value,3);assert.equal(f.main.compiled,4);
  for(const value of [2,1,7,0])assert.ok(f.main.cache.has(value),`outfit ${value} is ready`);
  await f.preparer.beforeEdit(4,'4');f.main.select(4,'4');f.main.render();f.committed=7;
  assert.equal(f.main.compiled,4,'adding a prepared prop does not fit it again');
  f.preparer.resume();await finish(f.preparer);
  assert.equal(f.main.value,7);
  assert.ok(f.main.cache.has(6));assert.ok(f.main.cache.has(5));
  assert.equal(f.main.compiled,6,'remaining props are fitted against the new complete outfit');
  f.preparer.dispose();
});
