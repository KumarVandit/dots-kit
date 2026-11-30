import { useCallback, useEffect, useRef } from 'react';

export function pageAfterDrag(start: number, dx: number, dy: number, velocity: number, width: number, count: number): number {
  if (width <= 0 || Math.abs(dx) <= Math.abs(dy) * 1.2) return start;
  const passedDistance = Math.abs(dx) >= Math.min(96, Math.max(40, width * .2));
  const flicked = Math.abs(dx) >= 20 && Math.abs(velocity) >= .5 && Math.sign(velocity) === Math.sign(dx);
  return passedDistance || flicked ? Math.max(0, Math.min(count - 1, start + (dx < 0 ? 1 : -1))) : start;
}

/** Native touch/trackpad paging with mouse dragging and click protection. */
export function useCategoryPager(index: number, onChange: (index: number) => void, count: number) {
  const ref = useRef<HTMLDivElement>(null);
  const selected = useRef(index); selected.current = index;
  const change = useRef(onChange); change.current = onChange;
  const goTo = useCallback((next: number) => {
    next = Math.max(0, Math.min(count - 1, next));
    selected.current = next;
    const row = ref.current;
    if (row?.contains(document.activeElement)) row.focus({ preventScroll: true });
    change.current(next);
    if (row) row.scrollTo({ left: next * row.clientWidth, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
  }, [count]);

  useEffect(() => {
    const row = ref.current;
    if (!row) return;
    type Grab = { id: number; x: number; y: number; left: number; page: number; lastX: number; lastAt: number; velocity: number; moved: boolean };
    let grab: Grab | undefined, suppressClick = false;
    let settled: ReturnType<typeof setTimeout> | undefined;
    let width = row.clientWidth;
    row.scrollLeft = selected.current * width;
    const down = (event: PointerEvent) => {
      suppressClick = false;
      if (event.pointerType !== 'mouse' || event.button !== 0 || !event.isPrimary) return;
      grab = { id: event.pointerId, x: event.clientX, y: event.clientY, left: row.scrollLeft, page: selected.current, lastX: event.clientX, lastAt: event.timeStamp, velocity: 0, moved: false };
    };
    const move = (event: PointerEvent) => {
      if (!grab || grab.id !== event.pointerId) return;
      const dx = event.clientX - grab.x, dy = event.clientY - grab.y;
      if (!grab.moved) {
        if (Math.abs(dy) > 7 && Math.abs(dy) >= Math.abs(dx)) { grab = undefined; return; }
        if (Math.abs(dx) < 7) return;
        grab.moved = true;
        row.focus({ preventScroll: true });
        row.dataset.dragging = 'true';
        row.setPointerCapture(event.pointerId);
      }
      event.preventDefault();
      grab.velocity = (event.clientX - grab.lastX) / Math.max(1, event.timeStamp - grab.lastAt);
      grab.lastX = event.clientX; grab.lastAt = event.timeStamp;
      row.scrollLeft = grab.left - dx;
    };
    const end = (event: PointerEvent) => {
      if (!grab || event.pointerId !== grab.id) return;
      const current = grab; grab = undefined;
      delete row.dataset.dragging;
      if (row.hasPointerCapture(event.pointerId)) row.releasePointerCapture(event.pointerId);
      if (!current.moved) return;
      suppressClick = true;
      const cancelled = event.type !== 'pointerup';
      const velocity = event.timeStamp - current.lastAt <= 100 ? current.velocity : 0;
      goTo(cancelled ? current.page : pageAfterDrag(current.page, event.clientX - current.x, event.clientY - current.y, velocity, row.clientWidth, count));
    };
    const click = (event: MouseEvent) => {
      if (!suppressClick || event.detail === 0) return;
      suppressClick = false;
      event.preventDefault(); event.stopPropagation();
    };
    const scroll = () => {
      clearTimeout(settled);
      settled = setTimeout(() => {
        if (grab || !row.clientWidth) return;
        const next = Math.max(0, Math.min(count - 1, Math.round(row.scrollLeft / row.clientWidth)));
        if (next !== selected.current) {
          if (row.contains(document.activeElement)) row.focus({ preventScroll: true });
          selected.current = next; change.current(next);
        }
      }, 120);
    };
    const observer = new ResizeObserver(() => {
      if (width === row.clientWidth) return;
      width = row.clientWidth;
      row.scrollTo({ left: selected.current * width, behavior: 'instant' });
    });
    observer.observe(row);
    row.addEventListener('pointerdown', down);
    row.addEventListener('pointermove', move, { passive: false });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) row.addEventListener(type, end);
    row.addEventListener('click', click, true);
    row.addEventListener('scroll', scroll, { passive: true });
    return () => {
      clearTimeout(settled); observer.disconnect();
      if (grab && row.hasPointerCapture(grab.id)) row.releasePointerCapture(grab.id);
      delete row.dataset.dragging;
      row.removeEventListener('pointerdown', down);
      row.removeEventListener('pointermove', move);
      for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) row.removeEventListener(type, end);
      row.removeEventListener('click', click, true);
      row.removeEventListener('scroll', scroll);
    };
  }, [count, goTo]);
  return { ref, goTo };
}
