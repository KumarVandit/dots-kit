/** Critically damped: preserve release velocity without a decorative bounce. */
export function springSample(from: number, to: number, velocity: number, seconds: number) {
  const frequency = 32, delta = from - to, b = velocity + frequency * delta;
  const decay = Math.exp(-frequency * seconds);
  return { position: to + (delta + b * seconds) * decay, velocity: (velocity - frequency * b * seconds) * decay };
}
export function wrapPage(page: number, count: number) {
  return count > 0 ? ((page % count) + count) % count : 0;
}
/** The closest occurrence in an infinite, circular page sequence. */
export function closestPage(page: number, current: number, count: number) {
  if (count <= 1) return 0;
  return page + Math.round((current - page) / count) * count;
}
export function dragPageStep(dx: number, dy: number, velocity: number, width: number) {
  if (width <= 0 || Math.abs(dx) <= Math.abs(dy) * 1.2) return 0;
  const passedDistance = Math.abs(dx) >= Math.min(96, Math.max(40, width * .2));
  const flicked = Math.abs(dx) >= 20 && Math.abs(velocity) >= .5 && Math.sign(velocity) === Math.sign(dx);
  return passedDistance || flicked ? dx < 0 ? 1 : -1 : 0;
}
export const PAGER_SETTLE_MS = 300;
export function springFrames(from: number, to: number, velocity: number, origin = 0): Keyframe[] {
  return Array.from({ length: 61 }, (_, index) => {
    const offset = index / 60;
    const position = index === 60 ? to : springSample(from, to, velocity, offset * PAGER_SETTLE_MS / 1000).position;
    return { offset, transform: `translate3d(${origin-position}px,0,0)` };
  });
}
