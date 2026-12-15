import test from 'node:test';
import assert from 'node:assert/strict';
import {AssemblyCompiler} from '../public/dots-kit/renderer/assembly-compiler.mjs';

function fixture(t){
  t.mock.timers.enable({apis:['setTimeout']});
  const workers=[];
  const compiler=new AssemblyCompiler({base:'https://example.test/runtime/',createWorker:()=>{
    const worker={messages:[],postMessage(value){this.messages.push(value);},terminate(){this.terminated=true;},emit(data){this.onmessage({data});}};
    workers.push(worker);return worker;
  }});
  t.after(()=>compiler.dispose());
  return{compiler,workers};
}
const job=(type='prefetch')=>({type,appearance:Uint8Array.of(1),quality:1,key:'key',activities:false,readyOnly:false});

test('long unrelated speculation has a bounded wait, with only one CPU worker alive at a time',async t=>{
  const{compiler,workers}=fixture(t);workers[0].emit({type:'ready'});
  const old=compiler.compile(job(),'old-shape');await Promise.resolve();
  const module={compiled:'shared'};workers[0].emit({type:'compiled',module});
  compiler.foreground('selected-outfit');t.mock.timers.tick(79);assert.equal(workers.length,1);
  t.mock.timers.tick(1);assert.equal(workers[0].terminated,true);assert.equal(workers.length,2);
  assert.equal(workers[1].messages[0].module,module,'replacement reuses compiled code instead of compiling the engine again');
  assert.equal((await old).cancelled,true);
  const selected=compiler.compile(job('prepare'),'selected-outfit');workers[1].emit({type:'ready'});await Promise.resolve();
  const id=workers[1].messages.at(-1).id;
  workers[0].emit({type:'complete',id,bytes:Uint8Array.of(99)});
  workers[1].emit({type:'complete',id,bytes:Uint8Array.of(2),milliseconds:7});
  assert.deepEqual((await selected).bytes,Uint8Array.of(2),'an old worker cannot supply the latest fit');
});

test('matching speculation and short fits are reused rather than restarting the engine',async t=>{
  const{compiler,workers}=fixture(t);workers[0].emit({type:'ready'});
  const fitting=compiler.compile(job(),'same');await Promise.resolve();const id=workers[0].messages.at(-1).id;
  compiler.foreground('same');t.mock.timers.tick(500);assert.equal(workers.length,1);
  compiler.foreground('different');t.mock.timers.tick(20);
  workers[0].emit({type:'complete',id,bytes:Uint8Array.of(1)});await fitting;
  t.mock.timers.tick(100);assert.equal(workers.length,1,'completion cancels the interrupt timer');
});

test('foreground fits are never aborted by another selection; disposal releases a pending request',async t=>{
  const{compiler,workers}=fixture(t);workers[0].emit({type:'ready'});
  const fitting=compiler.compile(job('prepare'),'selected');await Promise.resolve();compiler.foreground('another');
  t.mock.timers.tick(500);assert.equal(workers.length,1);
  compiler.dispose();assert.equal((await fitting).cancelled,true);assert.equal(workers[0].terminated,true);
});
