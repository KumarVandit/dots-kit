import { useCallback, useLayoutEffect, useRef } from 'react';
import { PAGER_SETTLE_MS, closestPage, dragPageStep, springFrames, springSample, wrapPage } from './pager-motion.js';
import { WheelPaging } from './wheel-paging.js';
import { PagerGesture } from './pager-gesture.js';

export function pageAfterDrag(start: number, dx: number, dy: number, velocity: number, width: number, count: number): number {
  return wrapPage(start + dragPageStep(dx, dy, velocity, width), count);
}

/** One compositor-backed motion model for clicks, touch, mouse and trackpads. */
export function useCategoryPager(index: number, onChange: (index: number) => void, count: number, onMotionChange?: (moving: boolean) => void) {
  const ref = useRef<HTMLDivElement>(null), trackRef = useRef<HTMLDivElement>(null);
  const selected = useRef(index); selected.current = index;
  const change = useRef(onChange); change.current = onChange;
  const motionChange = useRef(onMotionChange); motionChange.current = onMotionChange;
  const controller = useRef<(next: number, immediate?: boolean) => void>(() => {});
  const goTo = useCallback((next: number, immediate = false) => controller.current(next, immediate), []);

  useLayoutEffect(() => {
    const row = ref.current, track = trackRef.current;
    if (!row || !track) return;
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    const measuredWidth = () => row.getBoundingClientRect().width;
    let width = measuredWidth(), position = selected.current * width, suppressClick = false, originPage = NaN;
    const pages = Array.from(track.children) as HTMLElement[];
    type Motion = { animation: Animation; from: number; to: number; velocity: number };
    type Grab = { id: number; capture: Element; start: number; page: number; lastX: number; lastAt: number; velocity: number; moved: boolean; gesture: PagerGesture };
    let motion: Motion | undefined, grab: Grab | undefined;
    let wheelTimer: ReturnType<typeof setTimeout> | undefined;
    const wheelPaging = new WheelPaging();
    let moving = false;
    const notifyMotion = (next: boolean) => {
      if (moving === next) return;
      moving = next; motionChange.current?.(next);
    };
    const nearest = () => Math.round(position / Math.max(1, width));
    const publish = (page: number) => {
      row.dataset.virtualPage=String(page);
      page = wrapPage(page, count);
      if (page !== selected.current && row.contains(document.activeElement)) row.focus({ preventScroll: true });
      selected.current = page; row.dataset.page = String(page); change.current(page);
    };
    // Rotate the same mounted pages outside the visible viewport. The virtual
    // position stays continuous through either end, without cloned controls.
    const paint = (next: number) => {
      position = next;
      const first = count > 1 ? Math.floor(position / Math.max(1,width)) - 1 : 0;
      if (first !== originPage) {
        originPage = first;
        pages.forEach((page,index) => { page.style.order = String(wrapPage(index-first,count)); });
      }
      track.style.transform = `translate3d(${originPage*width-position}px,0,0)`;
    };
    const interrupt = () => {
      let velocity = 0;
      if (motion) {
        const active = motion;
        const ms = typeof active.animation.currentTime === 'number' ? active.animation.currentTime : 0;
        const sample = springSample(active.from, active.to, active.velocity, Math.min(PAGER_SETTLE_MS, ms) / 1000);
        active.animation.onfinish = null;
        paint(sample.position); velocity = sample.velocity;
        active.animation.cancel(); motion = undefined;
      }
      delete row.dataset.animating;
      return velocity;
    };
    const settle = (page: number, immediate = false, releaseVelocity?: number, logical = false) => {
      const inheritedVelocity = interrupt();
      if(logical)page=closestPage(page,position/Math.max(1,width),count);
      publish(page);
      const to = page * width;
      const velocity = Math.max(-width * 6, Math.min(width * 6, releaseVelocity ?? inheritedVelocity));
      if (immediate || reduced.matches || Math.abs(position - to) < .5) {
        paint(to); track.style.willChange = ''; notifyMotion(false); return;
      }
      const from = position;
      const origin = originPage*width;
      track.style.willChange = 'transform'; track.style.transform = `translate3d(${origin-to}px,0,0)`;
      row.dataset.animating = 'true';
      notifyMotion(true);
      const animation = track.animate(springFrames(from, to, velocity, origin), { duration: PAGER_SETTLE_MS, easing: 'linear', fill: 'both' });
      motion = { animation, from, to, velocity };
      animation.onfinish = () => {
        if (motion?.animation !== animation) return;
        paint(to); motion = undefined; animation.cancel();
        delete row.dataset.animating; track.style.willChange = ''; notifyMotion(false);
      };
    };
    const releaseGrab = () => {
      const current=grab;grab=undefined;delete row.dataset.dragging;
      if(current?.capture.hasPointerCapture(current.id))current.capture.releasePointerCapture(current.id);
    };
    controller.current = (page, immediate) => { releaseGrab(); clearTimeout(wheelTimer); wheelPaging.clear(); settle(page, immediate, undefined, true); };
    const excluded = (target: EventTarget | null) => target instanceof Element && Boolean(target.closest('.native-palette-region,input,textarea,select'));
    const down = (event: PointerEvent) => {
      if(!event.isPrimary){
        if(grab){const page=grab.page;grab.gesture.cancel();releaseGrab();suppressClick=true;settle(page);}
        return;
      }
      // A new click, including one in the excluded color strip, must never
      // inherit suppression from the previous drag's generated click.
      suppressClick = false;
      if (event.button !== 0 || excluded(event.target) || grab) return;
      clearTimeout(wheelTimer); wheelPaging.clear(); interrupt();
      const capture=event.target instanceof Element?event.target.closest('button,a')??row:row;
      grab = { id: event.pointerId, capture, start: position, page: nearest(), lastX: event.clientX, lastAt: event.timeStamp, velocity: 0, moved: false, gesture: new PagerGesture(event.clientX,event.clientY) };
      capture.setPointerCapture(event.pointerId);
    };
    const move = (event: PointerEvent) => {
      if (!grab || grab.id !== event.pointerId) return;
      grab.gesture.move(event.clientX,event.clientY);
      const dx=grab.gesture.dx;
      if (!grab.moved) {
        if (grab.gesture.axis==='vertical') { const page=grab.page;suppressClick=true;releaseGrab();settle(page);return; }
        if (grab.gesture.axis!=='horizontal') return;
        grab.moved = true; row.focus({ preventScroll: true });
        notifyMotion(true);
        row.dataset.dragging = 'true'; track.style.willChange = 'transform'; grab.capture=row; row.setPointerCapture(event.pointerId);
      }
      event.preventDefault();
      const instant = (event.clientX - grab.lastX) / Math.max(1, event.timeStamp - grab.lastAt);
      grab.velocity = grab.velocity * .4 + instant * .6; grab.lastX = event.clientX; grab.lastAt = event.timeStamp;
      const next = Math.max((grab.page - 1) * width, Math.min((grab.page + 1) * width, grab.start - dx));
      paint(next); publish(nearest());
    };
    const end = (event: PointerEvent) => {
      if (!grab || event.pointerId !== grab.id || (event.type === 'lostpointercapture' && event.target !== grab.capture)) return;
      const current=grab;current.gesture.move(event.clientX,event.clientY);
      if(event.type!=='pointerup')current.gesture.cancel();
      releaseGrab();
      // Scrolling, cancelled touches and short drags also suppress the
      // compatibility click, even when no horizontal slide was painted.
      suppressClick=current.gesture.suppressClick;
      if(!suppressClick){settle(nearest());return;}
      const velocity=current.gesture.axis==='horizontal'&&event.timeStamp-current.lastAt<=100?current.velocity:0;
      const page=current.page+current.gesture.pageStep(width,velocity);
      settle(page, false, -velocity * 1000);
    };
    const nativeDrag = (event: DragEvent) => event.preventDefault();
    // Focus/scrollIntoView must not add a native scroll offset to our circular
    // transform. This also covers browsers that fall back from overflow:clip.
    const resetNativeScroll = () => { if(row.scrollLeft!==0)row.scrollLeft=0; };
    const click = (event: MouseEvent) => {
      if (suppressClick && event.detail !== 0) { suppressClick = false; event.preventDefault(); event.stopPropagation(); }
    };
    const wheel = (event: WheelEvent) => {
      const dx=event.deltaX||(event.shiftKey?event.deltaY:0),dy=event.shiftKey?0:event.deltaY;
      if (event.ctrlKey || excluded(event.target) || grab) return;
      if(Math.abs(dx)<=Math.abs(dy)){
        clearTimeout(wheelTimer);
        const end=wheelPaging.finish(position,width);
        if(end)settle(end.page,false,0);
        return;
      }
      event.preventDefault();
      notifyMotion(true);
      if(!wheelPaging.active)interrupt();
      track.style.willChange = 'transform';
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? width : 1;
      const delta = dx * unit;
      paint(wheelPaging.move(position,delta,event.timeStamp,width)); publish(nearest()); clearTimeout(wheelTimer);
      wheelTimer = setTimeout(() => {
        const end=wheelPaging.finish(position,width);
        if(end)settle(end.page,false,end.velocity);
      }, 100);
    };
    const observer = new ResizeObserver(() => {
      const nextWidth = measuredWidth();
      if (width === nextWidth) return;
      interrupt(); releaseGrab();
      clearTimeout(wheelTimer); wheelPaging.clear();
      width = nextWidth; paint(selected.current * width); track.style.willChange = ''; notifyMotion(false);
    });
    const cancel = () => { releaseGrab(); clearTimeout(wheelTimer); wheelPaging.clear(); suppressClick=true; interrupt(); settle(nearest()); };
    const reduce = () => { if (reduced.matches) { releaseGrab(); clearTimeout(wheelTimer);wheelPaging.clear();settle(selected.current, true, undefined, true); } };
    paint(position); row.dataset.page = String(selected.current); observer.observe(row);
    row.addEventListener('pointerdown', down); row.addEventListener('pointermove', move, { passive: false });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) row.addEventListener(type, end);
    row.addEventListener('dragstart', nativeDrag);
    row.addEventListener('scroll',resetNativeScroll,{passive:true});
    row.addEventListener('click', click, true); row.addEventListener('wheel', wheel, { passive: false }); reduced.addEventListener('change', reduce);
    window.addEventListener('blur',cancel);
    return () => {
      controller.current = () => {}; clearTimeout(wheelTimer); observer.disconnect(); interrupt();
      notifyMotion(false);
      releaseGrab();
      delete row.dataset.dragging; track.style.willChange = '';
      row.removeEventListener('pointerdown', down); row.removeEventListener('pointermove', move);
      for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) row.removeEventListener(type, end);
      row.removeEventListener('dragstart', nativeDrag);
      row.removeEventListener('scroll',resetNativeScroll);
      row.removeEventListener('click', click, true); row.removeEventListener('wheel', wheel); reduced.removeEventListener('change', reduce);
      window.removeEventListener('blur',cancel);
      pages.forEach(page=>{page.style.order='';});
    };
  }, [count]);
  return { ref, trackRef, goTo };
}
