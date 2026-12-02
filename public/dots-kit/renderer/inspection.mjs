import { inspectFrame, normalizeInspection } from './inspection-math.mjs';
import { createPreviewTap } from './preview-tap.mjs';

// An adapter for Orbit 0.12.0, scoped to this owned iframe and registered live
// canvases. The native WASM and shader bytes remain unchanged. A reflected UBO
// layout gate prevents applying these offsets to a different engine version.
const views = new WeakMap();
const cameras = new WeakSet();
const proto = WebGL2RenderingContext.prototype;
const bindBlock = proto.uniformBlockBinding;
proto.uniformBlockBinding = function(program, index, binding) {
  if (this.getActiveUniformBlockName(program, index) === 'FrameBlock' &&
      this.getActiveUniformBlockParameter(program, index, this.UNIFORM_BLOCK_DATA_SIZE) === 464) {
    const indices = this.getActiveUniformBlockParameter(program,index,this.UNIFORM_BLOCK_ACTIVE_UNIFORM_INDICES);
    const offsets = this.getActiveUniforms(program, indices, this.UNIFORM_OFFSET);
    const fields = new Map(Array.from(indices, (id, i) => [this.getActiveUniform(program,id).name.split('.').pop(),offsets[i]]));
    if (fields.get('viewProjection') === 0 && fields.get('inverseViewProjection') === 64 && fields.get('cameraPosition') === 192) cameras.add(this);
  }
  return bindBlock.call(this, program, index, binding);
};
for (const method of ['bufferData', 'bufferSubData']) {
  const upload = proto[method];
  proto[method] = function(...args) {
    const state = views.get(this.canvas);
    const position = method === 'bufferData' ? 1 : 2;
    const data = args[position];
    if (state && cameras.has(this) && args[0] === this.UNIFORM_BUFFER && ArrayBuffer.isView(data)) {
      const start = (args[3] ?? 0) * data.BYTES_PER_ELEMENT;
      const bytes = (args[4] ?? data.length - (args[3] ?? 0)) * data.BYTES_PER_ELEMENT;
      if (bytes === 464 && (method === 'bufferData' || args[1] === 0)) {
        const source = new Float32Array(data.buffer, data.byteOffset + start, 116);
        const adjusted = inspectFrame(source, state);
        if (method === 'bufferData') return upload.call(this, args[0], adjusted, args[2]);
        return upload.call(this, args[0], args[1], adjusted);
      }
    }
    return upload.apply(this, args);
  };
}

/** Give hidden captures a wider camera without adding input handlers. */
export function captureProjection(canvas,zoom=.5){
  const state=normalizeInspection({zoom});views.set(canvas,state);
  return {dispose(){views.delete(canvas);},neutral(capture){views.delete(canvas);try{return capture();}finally{views.set(canvas,state);}}};
}

export function createInspection(canvas, { changed, invalidate, cancelNative, activate }) {
  let state = normalizeInspection();
  let viewportScale = 1;
  const cameraState = () => ({...state, zoom:state.zoom*viewportScale});
  views.set(canvas, cameraState());
  const events = new AbortController();
  const pointers = new Map();
  const tap = createPreviewTap();
  const mirrors = new Set();
  let pinch;
  let dragging = false;
  const describe = () => {
    canvas.tabIndex=state.mode==='play'?-1:0;
    if(state.mode==='play')canvas.setAttribute('aria-hidden','true');
    else {
      canvas.removeAttribute('aria-hidden');canvas.setAttribute('role',activate?'button':'img');
      canvas.setAttribute('aria-label','Character preview');
      canvas.setAttribute('aria-description','Click or press Enter to play the selected animation. Drag to rotate. Shift or right-drag to move. Scroll or pinch to zoom. Arrow keys rotate; Shift and arrows move; plus and minus zoom; Home or double-click resets.');
    }
  };
  const syncViews = () => {views.set(canvas,cameraState());for(const mirror of mirrors)views.set(mirror,cameraState());};
  const notify = () => { syncViews(); invalidate(); changed(state); };
  const reset = () => {state=normalizeInspection({mode:state.mode});notify();};
  const clearPointers = () => {
    const ids=[...pointers.keys()];pointers.clear();tap.clear();pinch=undefined;dragging=false;
    for(const id of ids)if(canvas.hasPointerCapture(id))canvas.releasePointerCapture(id);
    canvas.style.cursor=state.mode==='play'?'default':'grab';
  };
  const update = (patch, fit = viewportScale) => {
    if (patch && normalizeInspection(patch).mode !== state.mode) {
      cancelNative();
      clearPointers();
    }
    viewportScale=Number.isFinite(fit)?Math.max(.05,Math.min(1,fit)):1;
    if(patch)state=normalizeInspection(patch);
    canvas.style.cursor=state.mode==='play'?'default':pointers.size?'grabbing':'grab';describe();
    syncViews();invalidate();
  };
  const stop = event => { event.preventDefault(); event.stopImmediatePropagation(); };
  const options = { signal: events.signal, capture:true };
  canvas.addEventListener('pointerdown', event => {
    if (state.mode === 'play' || ![0,1,2].includes(event.button)) return;
    stop(event); cancelNative(); canvas.focus({preventScroll:true}); canvas.setPointerCapture(event.pointerId);
    if(pointers.size===0)dragging=false;
    pointers.set(event.pointerId, {x:event.clientX,y:event.clientY,startX:event.clientX,startY:event.clientY,pan:event.shiftKey||event.button!==0});
    tap.down(event, event.button===0&&!event.shiftKey&&state.mode!=='pan');
    canvas.style.cursor='grabbing'; pinch=undefined;
    if(pointers.size===2){const[a,b]=[...pointers.values()];pinch={distance:Math.hypot(a.x-b.x,a.y-b.y),cx:(a.x+b.x)/2,cy:(a.y+b.y)/2};dragging=true;}
  }, options);
  canvas.addEventListener('pointermove', event => {
    if (state.mode === 'play') return;
    stop(event);
    const previous=pointers.get(event.pointerId); if(!previous) return;
    tap.move(event);
    const dx=event.clientX-previous.x,dy=event.clientY-previous.y;
    pointers.set(event.pointerId,{...previous,x:event.clientX,y:event.clientY});
    if(pointers.size===1&&!dragging){
      if(Math.hypot(event.clientX-previous.startX,event.clientY-previous.startY)<=7)return;
      dragging=true;
    }
    if(pointers.size===2) {
      const [a,b]=[...pointers.values()],distance=Math.hypot(a.x-b.x,a.y-b.y),cx=(a.x+b.x)/2,cy=(a.y+b.y)/2;
      if(pinch) state=normalizeInspection({...state,zoom:state.zoom*distance/Math.max(1,pinch.distance),panX:state.panX+(cx-pinch.cx)/canvas.clientWidth,panY:state.panY+(cy-pinch.cy)/canvas.clientHeight});
      pinch={distance,cx,cy};
    } else if(pointers.size===1) {
      pinch=undefined;
      state=normalizeInspection(previous.pan||state.mode==='pan'
        ? {...state,panX:state.panX+dx/canvas.clientWidth,panY:state.panY+dy/canvas.clientHeight}
        : {...state,yaw:state.yaw-dx/canvas.clientWidth*Math.PI*2,pitch:state.pitch-dy/canvas.clientHeight*Math.PI});
    }
    notify();
  }, options);
  const end = event => {
    if(!pointers.has(event.pointerId)) return;
    stop(event);pointers.delete(event.pointerId);pinch=undefined;
    const activateTap=tap.end(event);
    if(canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
    canvas.style.cursor=pointers.size?'grabbing':'grab';
    if(!pointers.size)dragging=false;
    if(activateTap)activate?.();
  };
  for(const kind of ['pointerup','pointercancel','lostpointercapture']) canvas.addEventListener(kind,end,options);
  canvas.addEventListener('wheel',event=>{
    // Keep page scrolling in Play; inspection gestures act within the preview.
    if(state.mode==='play') return;
    stop(event);state=normalizeInspection({...state,zoom:state.zoom*Math.exp(-Math.max(-100,Math.min(100,event.deltaY))*.002)});notify();
  },{...options,passive:false});
  canvas.addEventListener('dblclick',event=>{
    if(state.mode==='play')return;stop(event);reset();
  },options);
  canvas.addEventListener('keydown',event=>{
    if(state.mode==='play'||event.altKey||event.ctrlKey||event.metaKey)return;
    const key=event.key,step=Math.PI/12;
    if(key==='Enter'||key===' '){stop(event);if(!event.repeat)activate?.();return;}
    if(['Home','0'].includes(key)){stop(event);reset();return;}
    if(['+','=','-','_'].includes(key)){
      stop(event);state=normalizeInspection({...state,zoom:state.zoom*(['-','_'].includes(key)?1/1.1:1.1)});notify();return;
    }
    if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(key))return;
    stop(event);
    const x=key==='ArrowLeft'?-1:key==='ArrowRight'?1:0,y=key==='ArrowUp'?-1:key==='ArrowDown'?1:0;
    state=normalizeInspection(event.shiftKey||state.mode==='pan'
      ? {...state,panX:state.panX+x*.05,panY:state.panY+y*.05}
      : {...state,yaw:state.yaw+x*step,pitch:state.pitch+y*step});
    notify();
  },options);
  canvas.addEventListener('contextmenu',event=>{if(state.mode!=='play')stop(event);},options);
  addEventListener('blur',clearPointers,{signal:events.signal});
  document.addEventListener('visibilitychange',()=>{if(document.hidden)clearPointers();},{signal:events.signal});
  return { update,
    interacting(){return pointers.size>0;},
    mirror(target){mirrors.add(target);views.set(target,cameraState());return()=>{mirrors.delete(target);views.delete(target);};},
    pointer(x,y) { return {x:(x-.5-state.panX)/(state.zoom*viewportScale)+.5,y:(y-.5-state.panY)/(state.zoom*viewportScale)+.5}; },
    neutral(capture) { views.delete(canvas);try { return capture(); } finally {views.set(canvas,cameraState());} },
    dispose(){events.abort();pointers.clear();tap.clear();for(const mirror of mirrors)views.delete(mirror);mirrors.clear();views.delete(canvas);} };
}
