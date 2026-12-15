import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

// Run the frame's real message router with CPU/GPU dependencies replaced. This
// exercises delayed readiness without compiling meshes or needing a GL context.
async function frame(){
  const listeners=new Map(),presentations=[],messages=[],warmups=[],preparationEvents=[],parent={postMessage:message=>messages.push(message)};
  const origin='https://example.test';
  const createPresentation=options=>{
    const presentation={options,hidden:false,setLease(lease,retain=false){this.lease=lease;this.hidden=!lease&&!retain;},hide(){this.hidden=true;},
      async receive({data}){if(data.action==='preview-animation')options.prepareOpening(-1);},ready(lease=this.lease){options.send({type:'orbit-character',status:'ready'},lease);},dispose(){}};
    presentations.push(presentation);return presentation;
  };
  class PreparationClient{pause(){preparationEvents.push('pause');}resume(delay){preparationEvents.push(['resume',delay]);}invalidate(){}warm(value){if(value)warmups.push(value);}edited(){}dispose(){}}
  const url=new URL('../public/dots-kit/renderer/frame.mjs',import.meta.url);
  const source=(await readFile(url,'utf8')).replace(/^import .*;\n/gm,'').replaceAll('import.meta.url',JSON.stringify(url.href));
  const run=new Function('createPresentation','PreparationClient','location','document','parent','addEventListener',source);
  run(createPresentation,PreparationClient,{origin,search:''},{hidden:false,querySelector:()=>({}),createElement:()=>({setAttribute(){}}),body:{append(){}}},parent,(name,handler)=>listeners.set(name,handler));
  return{presentations,messages,warmups,preparationEvents,command(ownerId,action){listeners.get('message')({source:parent,origin,data:{type:'orbit-character-editor',id:1,ownerId,action,value:'working'}});},open(ownerId,presentation){listeners.get('message')({source:parent,origin,data:{type:'orbit-character',ownerId,presentation,active:true,reducedMotion:false,requestReady:true,state:Uint8Array.of(1)}});},dispose(){listeners.get('pagehide')();}};
}

test('opening another character in the same retained renderer never hides the incoming canvas',async()=>{
  const f=await frame();f.open('first','editor');const editor=f.presentations[0],oldLease=editor.lease;editor.ready();
  f.open('second','editor');assert.equal(f.presentations.length,1);editor.ready();
  assert.equal(editor.hidden,false,'readiness must not hide itself as the outgoing presentation');
  const count=f.messages.length;editor.ready(oldLease);assert.equal(f.messages.length,count,'late readiness belongs to the old character');
  assert.equal(editor.hidden,false);f.dispose();
});

test('late motion readiness cannot hide a newer editor after a rapid round trip',async()=>{
  const f=await frame();f.open('first','editor');const editor=f.presentations[0];editor.ready();
  f.open('motion','avatar');const avatar=f.presentations[1],oldMotion=avatar.lease;
  f.open('latest','editor');editor.ready();
  assert.equal(editor.hidden,false);assert.equal(avatar.hidden,true);
  avatar.ready(oldMotion);assert.equal(editor.hidden,false);assert.equal(avatar.hidden,true);
  f.dispose();
});

test('accepted appearances queue their next fits before final painting; old sessions cannot queue stale appearances',async()=>{
  const f=await frame();f.open('first','editor');const editor=f.presentations[0],oldLease=editor.lease;
  const snapshot={state:Uint8Array.of(2),quality:2,activities:false};
  editor.options.send({type:'orbit-character',status:'edit-accepted',category:0,snapshot},editor.lease);
  assert.deepEqual(f.warmups,[snapshot]);
  f.open('second','editor');editor.options.send({type:'orbit-character',status:'edit-accepted',category:4,snapshot:{state:Uint8Array.of(9)}},oldLease);
  assert.deepEqual(f.warmups,[snapshot]);f.dispose();
});

test('motion playback resumes preparation after its internal stop instead of leaving future choices cold',async()=>{
  const f=await frame();f.open('current','avatar');f.preparationEvents.length=0;
  f.command('current','preview-animation');await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(f.preparationEvents,['pause','pause',['resume',350]]);f.dispose();
});

test('finishing a background activity kit starts preparation if the first Ready timer was too early',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const f=await frame();f.open('current','avatar');const avatar=f.presentations[0],snapshot={state:Uint8Array.of(3),quality:2,activities:true};
  avatar.warmupState=snapshot;
  avatar.options.send({type:'orbit-character-editor',id:0,preview:{preparation:{pending:true}}},avatar.lease);
  t.mock.timers.tick(24);assert.equal(f.warmups.length,0);
  avatar.options.send({type:'orbit-character-editor',id:0,preview:{preparation:{pending:false}}},avatar.lease);
  t.mock.timers.tick(24);assert.deepEqual(f.warmups,[snapshot]);f.dispose();
});
