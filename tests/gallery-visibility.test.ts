import test from 'node:test';import assert from 'node:assert/strict';import{GalleryViewport}from'../src/native/gallery-visibility.js';
test('one observer group serves a whole gallery and any visible sliver can resume playback',()=>{
 const original=globalThis.IntersectionObserver;const instances:{callback:IntersectionObserverCallback;options?:IntersectionObserverInit;observed:Set<Element>;disconnected:boolean}[]=[];
 class Observer{data:{callback:IntersectionObserverCallback;options?:IntersectionObserverInit;observed:Set<Element>;disconnected:boolean};constructor(callback:IntersectionObserverCallback,options?:IntersectionObserverInit){this.data={callback,options,observed:new Set(),disconnected:false};instances.push(this.data);}observe(e:Element){this.data.observed.add(e);}unobserve(e:Element){this.data.observed.delete(e);}disconnect(){this.data.disconnected=true;this.data.observed.clear();}}
 globalThis.IntersectionObserver=Observer as unknown as typeof IntersectionObserver;
 try{const viewport=new GalleryViewport(),root={} as Element,elements=Array.from({length:108},()=>({closest:()=>root}) as unknown as Element),states:{visible:boolean;warm:boolean}[]=[];
 const cleanup=elements.map((element,i)=>viewport.watch(element,value=>{if(i===0)states.push(value);}));assert.equal(instances.length,2);assert.equal(instances[0].observed.size,108);assert.equal(instances[1].options?.rootMargin,'1200px 0px');
 const emit=(index:number,intersecting:boolean,ratio:number)=>instances[index].callback([{target:elements[0],isIntersecting:intersecting,intersectionRatio:ratio} as IntersectionObserverEntry],{} as IntersectionObserver);
 emit(1,true,0);emit(0,true,.05);assert.deepEqual(states.at(-1),{warm:true,visible:true});emit(0,false,0);assert.deepEqual(states.at(-1),{warm:true,visible:false});emit(1,false,0);assert.deepEqual(states.at(-1),{warm:false,visible:false});
 cleanup.forEach(fn=>fn());assert.ok(instances.every(instance=>instance.disconnected));viewport.watch(elements[0],()=>{});assert.equal(instances.length,4);viewport.dispose();
 }finally{globalThis.IntersectionObserver=original;}
});

test('look-ahead priority follows scroll direction and measures current card positions',()=>{
 const viewport=new GalleryViewport();
 const root={scrollTop:100,getBoundingClientRect:()=>({top:0,bottom:600,height:600})};
 // Geometry is measured at scheduling time rather than captured on intersection.
 Object.assign(viewport,{root,scrollTop:0});
 const above={getBoundingClientRect:()=>({top:-150,bottom:-50})} as Element;
 let nextTop=650;const below={getBoundingClientRect:()=>({top:nextTop,bottom:nextTop+100})} as Element;
 assert.equal(viewport.distance(above),1250);assert.equal(viewport.distance(below),50);
 nextTop=620;assert.equal(viewport.distance(below),20);
 root.scrollTop=50;assert.equal(viewport.distance(above),50);assert.equal(viewport.distance(below),1220);
});
