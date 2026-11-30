import { useCallback, useEffect, useRef } from 'react';
import { PAGER_SETTLE_MS, resistedPosition, springFrames, springSample } from './pager-motion.js';

export function pageAfterDrag(start: number, dx: number, dy: number, velocity: number, width: number, count: number): number {
  if (width <= 0 || Math.abs(dx) <= Math.abs(dy) * 1.2) return start;
  const passedDistance = Math.abs(dx) >= Math.min(96, Math.max(40, width * .2));
  const flicked = Math.abs(dx) >= 20 && Math.abs(velocity) >= .5 && Math.sign(velocity) === Math.sign(dx);
  return passedDistance || flicked ? Math.max(0, Math.min(count - 1, start + (dx < 0 ? 1 : -1))) : start;
}

/** One compositor-backed motion model for clicks, touch, mouse and trackpads. */
export function useCategoryPager(index: number, onChange: (index: number) => void, count: number) {
  const ref = useRef<HTMLDivElement>(null), trackRef = useRef<HTMLDivElement>(null);
  const selected = useRef(index); selected.current = index;
  const change = useRef(onChange); change.current = onChange;
  const controller = useRef<(next: number, immediate?: boolean) => void>(() => {});
  const goTo = useCallback((next: number, immediate = false) => controller.current(next, immediate), []);

  useEffect(() => {
    const row = ref.current, track = trackRef.current;
    if (!row || !track) return;
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    const measuredWidth = () => row.getBoundingClientRect().width;
    let width = measuredWidth(), position = selected.current * width, suppressClick = false;
    type Motion = { animation: Animation; from: number; to: number; velocity: number };
    type Grab = { id: number; x: number; y: number; start: number; page: number; lastX: number; lastAt: number; velocity: number; moved: boolean };
    let motion: Motion | undefined, grab: Grab | undefined;
    let wheelTimer: ReturnType<typeof setTimeout> | undefined;
    let wheelStart: { page: number; position: number; at: number; velocity: number } | undefined;
    const clamp = (page: number) => Math.max(0, Math.min(count - 1, page));
    const nearest = () => clamp(Math.round(position / Math.max(1, width)));
    const publish = (page: number) => {
      if (page !== selected.current && row.contains(document.activeElement)) row.focus({ preventScroll: true });
      selected.current = page; row.dataset.page = String(page); change.current(page);
    };
    const paint = (next: number) => { position = next; track.style.transform = `translate3d(${-position}px,0,0)`; };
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
    const settle = (page: number, immediate = false, releaseVelocity?: number) => {
      const inheritedVelocity = interrupt();
      page = clamp(page); publish(page);
      const to = page * width;
      const velocity = Math.max(-width * 6, Math.min(width * 6, releaseVelocity ?? inheritedVelocity));
      if (immediate || reduced.matches || Math.abs(position - to) < .5) {
        paint(to); track.style.willChange = ''; return;
      }
      const from = position;
      track.style.willChange = 'transform'; track.style.transform = `translate3d(${-to}px,0,0)`;
      row.dataset.animating = 'true';
      const animation = track.animate(springFrames(from, to, velocity), { duration: PAGER_SETTLE_MS, easing: 'linear', fill: 'both' });
      motion = { animation, from, to, velocity };
      animation.onfinish = () => {
        if (motion?.animation !== animation) return;
        paint(to); motion = undefined; animation.cancel();
        delete row.dataset.animating; track.style.willChange = '';
      };
    };
    controller.current = (page, immediate) => { clearTimeout(wheelTimer); wheelStart = undefined; settle(page, immediate); };
    const excluded = (target: EventTarget | null) => target instanceof Element && Boolean(target.closest('.native-palette-region,input,textarea,select'));
    const down = (event: PointerEvent) => {
      if (!event.isPrimary || event.button !== 0 || excluded(event.target) || grab) return;
      suppressClick = false; clearTimeout(wheelTimer); wheelStart = undefined; interrupt();
      grab = { id: event.pointerId, x: event.clientX, y: event.clientY, start: position, page: nearest(), lastX: event.clientX, lastAt: event.timeStamp, velocity: 0, moved: false };
    };
    const move = (event: PointerEvent) => {
      if (!grab || grab.id !== event.pointerId) return;
      const dx = event.clientX - grab.x, dy = event.clientY - grab.y;
      if (!grab.moved) {
        if (Math.abs(dy) > 7 && Math.abs(dy) >= Math.abs(dx)) { const page = grab.page; grab = undefined; settle(page); return; }
        if (Math.abs(dx) < 7) return;
        grab.moved = true; row.focus({ preventScroll: true });
        row.dataset.dragging = 'true'; track.style.willChange = 'transform'; row.setPointerCapture(event.pointerId);
      }
      event.preventDefault();
      const instant = (event.clientX - grab.lastX) / Math.max(1, event.timeStamp - grab.lastAt);
      grab.velocity = grab.velocity * .4 + instant * .6; grab.lastX = event.clientX; grab.lastAt = event.timeStamp;
      const next = Math.max((grab.page - 1) * width, Math.min((grab.page + 1) * width, grab.start - dx));
      paint(resistedPosition(next, width, count)); publish(nearest());
    };
    const end = (event: PointerEvent) => {
      if (!grab || event.pointerId !== grab.id || (event.type === 'lostpointercapture' && event.target !== row)) return;
      const current = grab; grab = undefined; delete row.dataset.dragging;
      if (row.hasPointerCapture(event.pointerId)) row.releasePointerCapture(event.pointerId);
      if (!current.moved) { if (Math.abs(position - nearest() * width) > .5) settle(nearest()); return; }
      suppressClick = true;
      const velocity = event.timeStamp - current.lastAt <= 100 ? current.velocity : 0;
      const page = event.type === 'pointerup' ? pageAfterDrag(current.page, event.clientX - current.x, event.clientY - current.y, velocity, width, count) : current.page;
      settle(page, false, -velocity * 1000);
    };
    const click = (event: MouseEvent) => {
      if (suppressClick && event.detail !== 0) { suppressClick = false; event.preventDefault(); event.stopPropagation(); }
    };
    const wheel = (event: WheelEvent) => {
      if (event.ctrlKey || excluded(event.target) || Math.abs(event.deltaX) <= Math.abs(event.deltaY) || grab) return;
      event.preventDefault();
      if (!wheelStart) { interrupt(); wheelStart = { page: nearest(), position, at: event.timeStamp - 16, velocity: 0 }; }
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? width : 1;
      const delta = event.deltaX * unit;
      wheelStart.velocity = delta / Math.max(1, event.timeStamp - wheelStart.at); wheelStart.at = event.timeStamp;
      const next = Math.max((wheelStart.page - 1) * width, Math.min((wheelStart.page + 1) * width, position + delta));
      paint(resistedPosition(next, width, count)); publish(nearest()); clearTimeout(wheelTimer);
      wheelTimer = setTimeout(() => {
        const gesture = wheelStart; wheelStart = undefined;
        if (gesture) settle(pageAfterDrag(gesture.page, gesture.position - position, 0, -gesture.velocity, width, count), false, gesture.velocity * 1000);
      }, 75);
    };
    const observer = new ResizeObserver(() => {
      const nextWidth = measuredWidth();
      if (width === nextWidth) return;
      interrupt(); grab = undefined; delete row.dataset.dragging;
      clearTimeout(wheelTimer); wheelStart = undefined;
      width = nextWidth; paint(selected.current * width); track.style.willChange = '';
    });
    const reduce = () => { if (reduced.matches) settle(selected.current, true); };
    paint(position); row.dataset.page = String(selected.current); observer.observe(row);
    row.addEventListener('pointerdown', down); row.addEventListener('pointermove', move, { passive: false });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) row.addEventListener(type, end);
    row.addEventListener('click', click, true); row.addEventListener('wheel', wheel, { passive: false }); reduced.addEventListener('change', reduce);
    return () => {
      controller.current = () => {}; clearTimeout(wheelTimer); observer.disconnect(); interrupt();
      const pointer = grab?.id; grab = undefined;
      if (pointer !== undefined && row.hasPointerCapture(pointer)) row.releasePointerCapture(pointer);
      delete row.dataset.dragging; track.style.willChange = '';
      row.removeEventListener('pointerdown', down); row.removeEventListener('pointermove', move);
      for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) row.removeEventListener(type, end);
      row.removeEventListener('click', click, true); row.removeEventListener('wheel', wheel); reduced.removeEventListener('change', reduce);
    };
  }, [count]);
  return { ref, trackRef, goTo };
}
