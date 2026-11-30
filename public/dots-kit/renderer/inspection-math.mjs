// Column-major transforms for the pinned native FrameBlock camera contract.
export function multiply(a, b) {
  const out = new Float32Array(16);
  for (let column = 0; column < 4; column++) for (let row = 0; row < 4; row++) {
    for (let k = 0; k < 4; k++) out[column * 4 + row] += a[k * 4 + row] * b[column * 4 + k];
  }
  return out;
}
export function rotation(yaw, pitch) {
  const y = Math.cos(yaw), s = Math.sin(yaw), p = Math.cos(pitch), t = Math.sin(pitch);
  return new Float32Array([y, 0, -s, 0, s*t, p, y*t, 0, s*p, -t, y*p, 0, 0, 0, 0, 1]);
}
export function transposeRotation(m) {
  return new Float32Array([m[0],m[4],m[8],0,m[1],m[5],m[9],0,m[2],m[6],m[10],0,0,0,0,1]);
}
export function normalizeInspection(value = {}) {
  if (!value || typeof value !== 'object') value = {};
  const finite = (v, fallback) => typeof v === 'number' && Number.isFinite(v) ? v : fallback;
  const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
  return {
    mode: ['orbit','pan'].includes(value.mode) ? value.mode : 'play',
    yaw: ((finite(value.yaw, 0) + Math.PI) % (Math.PI*2) + Math.PI*2) % (Math.PI*2) - Math.PI, pitch: clamp(finite(value.pitch, 0), -Math.PI*.45, Math.PI*.45),
    zoom: clamp(finite(value.zoom, 1), .5, 3),
    panX: clamp(finite(value.panX, 0), -1, 1), panY: clamp(finite(value.panY, 0), -1, 1),
  };
}
/** Preserve world transforms, skinning, groom, lights and shadows; move the camera. */
export function inspectFrame(source, state) {
  const out = new Float32Array(source);
  if (!state.yaw && !state.pitch && state.zoom === 1 && !state.panX && !state.panY) return out;
  const orbit = rotation(state.yaw, state.pitch), inverseOrbit = transposeRotation(orbit);
  const z = state.zoom, x = state.panX*2, y = -state.panY*2;
  const screen = new Float32Array([z,0,0,0,0,z,0,0,0,0,1,0,x,y,0,1]);
  const inverseScreen = new Float32Array([1/z,0,0,0,0,1/z,0,0,0,0,1,0,-x/z,-y/z,0,1]);
  out.set(multiply(screen, multiply(source.subarray(0,16), inverseOrbit)),0);
  out.set(multiply(orbit, multiply(source.subarray(16,32), inverseScreen)),16);
  for (let row = 0; row < 3; row++) out[48+row] = orbit[row]*source[48]+orbit[4+row]*source[49]+orbit[8+row]*source[50];
  return out;
}
