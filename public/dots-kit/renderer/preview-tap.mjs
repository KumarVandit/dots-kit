/** Distinguish an intentional tap from orbit, pan, pinch and cancelled input. */
export function createPreviewTap() {
  const pointers = new Set();
  let candidate;
  return {
    down(event, eligible = true) {
      pointers.add(event.pointerId);
      candidate = pointers.size === 1 && eligible
        ? { id: event.pointerId, x: event.clientX, y: event.clientY, at: event.timeStamp }
        : undefined;
    },
    move(event) {
      if (candidate?.id === event.pointerId && Math.hypot(event.clientX - candidate.x, event.clientY - candidate.y) > 7) candidate = undefined;
    },
    end(event) {
      pointers.delete(event.pointerId);
      const tap = candidate;
      if (tap?.id === event.pointerId) candidate = undefined;
      return Boolean(tap?.id === event.pointerId && pointers.size === 0 && event.type === 'pointerup' &&
        event.timeStamp - tap.at <= 500 && Math.hypot(event.clientX - tap.x, event.clientY - tap.y) <= 7);
    },
    clear() { pointers.clear(); candidate = undefined; },
  };
}
