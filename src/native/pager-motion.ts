/** Critically damped: preserve release velocity without a decorative bounce. */
export function springSample(from: number, to: number, velocity: number, seconds: number) {
  const frequency = 32, delta = from - to, b = velocity + frequency * delta;
  const decay = Math.exp(-frequency * seconds);
  return { position: to + (delta + b * seconds) * decay, velocity: (velocity - frequency * b * seconds) * decay };
}
export function resistedPosition(position: number, width: number, count: number) {
  const max = Math.max(0, (count - 1) * width);
  const edge = position < 0 ? 0 : position > max ? max : position;
  const distance = position - edge;
  return edge + distance * .55 * width / Math.max(1, width + Math.abs(distance) * .55);
}
export const PAGER_SETTLE_MS = 300;
export function springFrames(from: number, to: number, velocity: number): Keyframe[] {
  return Array.from({ length: 61 }, (_, index) => {
    const offset = index / 60;
    const position = index === 60 ? to : springSample(from, to, velocity, offset * PAGER_SETTLE_MS / 1000).position;
    return { offset, transform: `translate3d(${-position}px,0,0)` };
  });
}
