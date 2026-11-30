import { applyCustomColor, clearCustomColor, isNamedAppearance, normalizeHexColor, readCustomColor, readHistoricalBodyColor } from './native/custom-colors.js';
import type { DotActivity, DotCatalog, DotCategory, DotHandle, DotOptions, DotPreview, DotReaction, InspectionView } from './types.js';
export type * from './types.js';

export const Category = { Shape: 0, Color: 1, Eyes: 2, Eyewear: 3, Accessory: 4 } as const;
export const Activity = { Play: 0, Working: 1, Searching: 2, Creating: 3, Payment: 4, Thinking: 5, NeedsInput: 6, Ready: 7, Paused: 8, Error: 9 } as const;
export const defaultView: Readonly<InspectionView> = Object.freeze({ mode: 'play', zoom: 1, yaw: 0, pitch: 0, panX: 0, panY: 0 });
const FRAME_PATH = 'renderer/frame.html';
const READY_TIMEOUT = 35000;
const COMMAND_TIMEOUT = 20000;
const catalogs = new Map<string, Promise<DotCatalog>>();
const defaults = new Map<string, Promise<Uint8Array>>();

function assetsURL(value = '/dots-kit/', documentURL?: string): URL {
  const base = documentURL ?? (typeof location === 'undefined' ? undefined : location.href);
  let url: URL;
  try { url = new URL(value, base); }
  catch { throw new Error('Use an absolute assetsBase URL outside the browser.'); }
  if (!['http:', 'https:'].includes(url.protocol) || url.search || url.hash) throw new Error('assetsBase must be an HTTP(S) directory URL without a query or fragment.');
  if (!url.pathname.endsWith('/')) url.pathname += '/';
  return url;
}

export function encodeAppearance(bytes: Uint8Array): string {
  if (!(bytes instanceof Uint8Array)) throw new TypeError('Appearance must be Uint8Array native state.');
  return btoa(Array.from(bytes, byte => String.fromCharCode(byte)).join(''));
}
export function decodeAppearance(encoded: string): Uint8Array {
  if (typeof encoded !== 'string' || encoded.length > 90000 || !/^[A-Za-z0-9+/]*={0,2}$/.test(encoded)) throw new Error('Invalid native character state.');
  let bytes: Uint8Array;
  try { bytes = Uint8Array.from(atob(encoded), character => character.charCodeAt(0)); }
  catch { throw new Error('Invalid native character state.'); }
  if (bytes.length < 8 || bytes.length > 65536 || ![79,82,66,65,83,84,49,0].every((byte, index) => bytes[index] === byte)) throw new Error('Invalid native character state.');
  return bytes;
}

/** Fetches metadata only; does not initialize WASM, WebGL, or React. */
export function loadCatalog(assetsBase = '/dots-kit/'): Promise<DotCatalog> {
  const base = assetsURL(assetsBase).href;
  let request = catalogs.get(base);
  if (!request) {
    request = fetch(new URL('catalog.json', base)).then(async response => {
      if (!response.ok) throw new Error('The character catalog could not load.');
      const catalog = await response.json() as DotCatalog;
      if (!Array.isArray(catalog.catalogs) || catalog.catalogs.length !== 5 || !Array.isArray(catalog.presets)) throw new Error('The character catalog is invalid.');
      return catalog;
    }).catch(error => { catalogs.delete(base); throw error; });
    catalogs.set(base, request);
  }
  return request;
}

/** Returns an owned copy of the selected preset or the plain default appearance. */
export async function loadAppearance(preset?: string, assetsBase = '/dots-kit/'): Promise<Uint8Array> {
  const base = assetsURL(assetsBase).href;
  if (preset !== undefined) {
    const catalog = await loadCatalog(base);
    const entry = catalog.presets.find(item => item.id === preset);
    if (!entry) throw new Error(`Unknown character preset: ${preset}`);
    return decodeAppearance(entry.appearance);
  }
  let request = defaults.get(base);
  if (!request) {
    request = fetch(new URL('default-appearance.json', base)).then(async response => {
      if (!response.ok) throw new Error('The default character could not load.');
      const value = await response.json() as { state?: unknown };
      if (typeof value.state !== 'string') throw new Error('The default character is invalid.');
      return decodeAppearance(value.state);
    }).catch(error => { defaults.delete(base); throw error; });
    defaults.set(base, request);
  }
  return Uint8Array.from(await request);
}

function normalizedView(value: Partial<InspectionView> = {}): InspectionView {
  const finite = (value: unknown, fallback: number) => typeof value === 'number' && Number.isFinite(value) ? value : fallback;
  const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
  return {
    mode: value.mode === 'orbit' || value.mode === 'pan' ? value.mode : 'play',
    yaw: ((finite(value.yaw, 0) + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI,
    pitch: clamp(finite(value.pitch, 0), -Math.PI * .45, Math.PI * .45),
    zoom: clamp(finite(value.zoom, 1), .5, 3), panX: clamp(finite(value.panX, 0), -1, 1), panY: clamp(finite(value.panY, 0), -1, 1),
  };
}

interface Reply { preview?: DotPreview; state?: Uint8Array; png?: Uint8Array; error?: boolean; rejected?: boolean; reaction?: number; }
type Request = { action: string; category?: DotCategory; value?: string; accessory?: string; state?: Uint8Array; thumbnails?: boolean };
type Waiter = { resolve(): void; reject(error: Error): void; timer: ReturnType<typeof setTimeout> };

/** Mount one native character inside an element with a defined width and height. */
export async function createDot(host: HTMLElement, options: DotOptions = {}): Promise<DotHandle> {
  if (!host || !host.ownerDocument?.defaultView || typeof host.appendChild !== 'function') throw new TypeError('createDot needs a browser HTMLElement host.');
  const doc = host.ownerDocument, win = doc.defaultView!;
  const base = assetsURL(options.assetsBase, win.location.href);
  if (base.origin !== win.location.origin) throw new Error('The native frame requires same-origin assetsBase. Serve the Dots Kit asset directory from your own site.');
  let appearance = options.appearance !== undefined
    ? decodeAppearance(encodeAppearance(options.appearance))
    : await loadAppearance(options.preset, base.href);
  const owner = `dot-${win.crypto.randomUUID?.() ?? Array.from(win.crypto.getRandomValues(new Uint32Array(4)), value => value.toString(16).padStart(8, '0')).join('')}`;
  const wrapper = doc.createElement('div');
  wrapper.style.cssText = 'position:relative;width:100%;height:100%;overflow:hidden;';
  const frame = doc.createElement('iframe');
  frame.style.cssText = 'position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);display:block;border:0;background:transparent;';
  frame.title = 'Interactive character. Drag to play.';
  let activity: DotActivity = 0, view = normalizedView(options.view), inspection = options.view !== undefined;
  let fit = 1, started = false, ready = false, destroyed = false, preview: DotPreview | undefined;
  let failure: Error | undefined;
  let preparing = false;
  let nextId = 0, queue = Promise.resolve<unknown>(undefined);
  const pending = new Map<number, { resolve(reply: Reply): void; reject(error: Error): void; timer: ReturnType<typeof setTimeout> }>();
  const waiting = new Set<Waiter>();
  const media = win.matchMedia?.('(prefers-reduced-motion: reduce)');
  const post = (message: Record<string, unknown>) => frame.contentWindow?.postMessage({ ...message, ownerId: owner }, base.origin);
  const closedError = () => failure ?? new Error('The character has been destroyed.');
  const assertOpen = () => { if (destroyed) throw closedError(); };
  const isReady = () => ready && preview !== undefined && !preparing;
  const settle = () => {
    if (!isReady()) return;
    for (const waiter of waiting) { clearTimeout(waiter.timer); waiter.resolve(); }
    waiting.clear();
  };
  function whenReady(): Promise<void> {
    if (destroyed) return Promise.reject(closedError());
    if (isReady()) return Promise.resolve();
    return new Promise<void>((resolve, reject) => {
      const waiter: Waiter = { resolve, reject, timer: setTimeout(() => {
        waiting.delete(waiter); reject(new Error('The native character did not become ready in time.'));
      }, READY_TIMEOUT) };
      waiting.add(waiter);
    });
  }
  function send(request: Request): Promise<Reply> {
    if (destroyed) return Promise.reject(closedError());
    return new Promise<Reply>((resolve, reject) => {
      const id = ++nextId;
      const timer = setTimeout(() => { pending.delete(id); reject(new Error('The character command timed out.')); }, COMMAND_TIMEOUT);
      pending.set(id, { resolve, reject, timer });
      post({ type: 'orbit-character-editor', id, ...request });
    });
  }
  function enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const result = queue.then(async () => { assertOpen(); await whenReady(); return operation(); });
    queue = result.catch(() => undefined);
    return result;
  }
  function command(request: Request): Promise<Reply> {
    return enqueue(async () => {
      const reply = await send(request);
      if (!reply.rejected) await whenReady();
      return reply;
    });
  }
  async function settledRequest(request: Request): Promise<Reply> {
    const reply = await send(request);
    if (!reply.rejected) await whenReady();
    return reply;
  }
  function customColor(target: 'body' | { accessory: string }): string | null {
    // Historic models that the bounded material editor cannot parse still retain
    // their original native palette controls.
    try { return readCustomColor(appearance, target); } catch { return null; }
  }
  async function clearColor(target: 'body' | { accessory: string }): Promise<boolean> {
    // Named presets are immutable native appearances until select() performs
    // their own customization transition. Never rewrite authored hero bytes.
    if (isNamedAppearance(appearance)) return true;
    if (!customColor(target)) return true;
    return !(await settledRequest({ action: 'restore', state: clearCustomColor(appearance, target) })).rejected;
  }
  function updateView() {
    frame.title = view.mode === 'orbit' ? 'Character canvas. Drag to rotate; scroll to zoom.' : view.mode === 'pan' ? 'Character canvas. Drag to pan; scroll to zoom.' : 'Interactive character. Drag to play.';
    post({ type: 'orbit-character-inspection', view: inspection ? view : {}, viewportScale: fit });
  }
  function resize() {
    const rect = wrapper.getBoundingClientRect();
    const min = Math.max(1, Math.min(rect.width, rect.height)), max = Math.max(min, rect.width, rect.height);
    const side = inspection ? max : min;
    fit = inspection ? min / max : 1;
    frame.style.width = frame.style.height = `${side}px`;
    if (started) updateView();
  }
  function present(requestReady: boolean) {
    post({ type: 'orbit-character', presentation: activity ? 'avatar' : 'editor', active: !doc.hidden,
      reducedMotion: media?.matches ?? false, state: Uint8Array.from(appearance), framing: 'activity',
      ...(requestReady ? { requestReady: true } : {}),
      ...(activity ? { activity: { kind: activity, turnId: owner } } : {}),
    });
    updateView();
  }
  function start(force = false) { if (destroyed || (started && !force)) return; started = true; present(true); }
  function cleanup(error: Error) {
    post({ type: 'orbit-character-dispose' });
    destroyed = true;
    observer?.disconnect();
    win.removeEventListener('message', receive);
    win.removeEventListener('resize', resize);
    doc.removeEventListener('visibilitychange', visibility);
    media?.removeEventListener('change', visibility);
    frame.removeEventListener('load', loaded);
    for (const request of pending.values()) { clearTimeout(request.timer); request.reject(error); }
    pending.clear();
    for (const waiter of waiting) { clearTimeout(waiter.timer); waiter.reject(error); }
    waiting.clear();
    wrapper.remove();
  }
  function fail(message: string) {
    if (destroyed) return;
    failure = new Error(message); cleanup(failure); options.onError?.(message);
  }
  function receive(event: MessageEvent) {
    if (destroyed || event.origin !== base.origin || event.source !== frame.contentWindow || !event.data || typeof event.data !== 'object') return;
    const data = event.data;
    if (data.type === 'orbit-character' && data.status === 'loaded') { start(true); return; }
    if (data.ownerId !== owner) return;
    if (data.type === 'orbit-character-inspection' && data.view) {
      view = normalizedView(data.view); options.onViewChange?.({ ...view }); return;
    }
    if (data.type === 'orbit-character') {
      if (data.status === 'failed') { fail(`The native renderer could not start (${data.reason ?? 'renderer'}).`); return; }
      if (data.status === 'ready') {
        ready = true;
        void send({ action: 'catalog', thumbnails: false }).catch(error => fail(error.message));
      }
      return;
    }
    if (data.type !== 'orbit-character-editor') return;
    if (data.preview && data.preview.state instanceof Uint8Array) {
      appearance = Uint8Array.from(data.preview.state);
      const nextPreview = { ...data.preview, state: Uint8Array.from(appearance) } as DotPreview;
      preview = nextPreview;
      preparing = Boolean(nextPreview.preparation?.pending);
      settle();
    } else if (data.state instanceof Uint8Array) appearance = Uint8Array.from(data.state);
    const request = pending.get(data.id);
    if (request) {
      clearTimeout(request.timer); pending.delete(data.id);
      if (data.error) request.reject(new Error('The native character could not complete this command.'));
      else request.resolve(data as Reply);
    }
    if (preview && data.preview) options.onChange?.(Uint8Array.from(appearance), structuredClone(preview));
  }
  function visibility() { if (started && !destroyed) present(false); }
  function loaded() {
    if (frame.contentDocument) {
      const scheme = win.getComputedStyle(frame).colorScheme;
      frame.contentDocument.documentElement.style.colorScheme = scheme;
      frame.contentDocument.body.style.colorScheme = scheme;
    }
    start();
  }
  const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(resize);
  const handle: DotHandle = {
    async select(category, id) {
      if (![0,1,2,3,4].includes(category) || typeof id !== 'string') throw new TypeError('Choose a native category and option ID.');
      return enqueue(async () => {
        if (category === 1 && !await clearColor('body')) return false;
        return !(await settledRequest({ action: 'select', category, value: id })).rejected;
      });
    },
    async restore(bytes) {
      const state = decodeAppearance(encodeAppearance(bytes));
      return !(await command({ action: 'restore', state })).rejected;
    },
    async accessoryColor(accessory, id) {
      if (typeof accessory !== 'string' || typeof id !== 'string') throw new TypeError('Choose native accessory and color IDs.');
      return enqueue(async () => {
        if (!await clearColor({ accessory })) return false;
        return !(await settledRequest({ action: 'color', accessory, value: id })).rejected;
      });
    },
    color(hex, target = 'body') {
      return enqueue(async () => {
        const color = normalizeHexColor(hex);
        if (target !== 'body' && !preview?.catalog[4]?.some(option => option.id === target.accessory && option.selected)) {
          throw new Error('Select the accessory before changing its color.');
        }
        const before = Uint8Array.from(appearance);
        let transitioned = false;
        const rollback = async () => { if (transitioned && !destroyed) await settledRequest({ action: 'restore', state: before }); };
        try {
          if (isNamedAppearance(appearance)) {
            const selected = preview?.catalog[1]?.find(option => option.selected);
            const originalBody = customColor('body') ?? selected?.color ?? readHistoricalBodyColor(appearance);
            if (target !== 'body' && !originalBody) throw new Error('Choose a native body color before recoloring this historical character.');
            const alternate = selected?.id === 'pink' ? 'blue' : 'pink';
            if ((await settledRequest({ action: 'select', category: 1, value: alternate })).rejected) return false;
            transitioned = true;
            if (target !== 'body') {
              const restoredBody = applyCustomColor(appearance, originalBody!, 'body');
              if ((await settledRequest({ action: 'restore', state: restoredBody })).rejected) { await rollback(); return false; }
            }
          }
          const state = applyCustomColor(appearance, color, target);
          const reply = await settledRequest({ action: 'restore', state });
          if (reply.rejected) { await rollback(); return false; }
          return true;
        } catch (error) { await rollback(); throw error; }
      });
    },
    async reaction(kind: DotReaction) {
      if (kind !== 'wave' && kind !== 'signature') throw new TypeError('Choose Wave or Signature.');
      return (await command({ action: 'reaction', value: kind })).reaction ?? 3;
    },
    state() { assertOpen(); return Uint8Array.from(appearance); },
    snapshot() { return enqueue(async () => {
      const reply = await send({ action: 'snapshot' });
      if (!(reply.png instanceof Uint8Array) || !(reply.state instanceof Uint8Array)) throw new Error('The native snapshot could not be captured.');
      return { state: Uint8Array.from(reply.state), png: Uint8Array.from(reply.png) };
    }); },
    setView(nextView) { assertOpen(); inspection = true; view = normalizedView(nextView); resize(); },
    setActivity(nextActivity) {
      if (!Number.isInteger(nextActivity) || nextActivity < 0 || nextActivity > 9) return Promise.reject(new TypeError('Choose a native activity from 0 to 9.'));
      return enqueue(async () => { if (activity === nextActivity) return; activity = nextActivity; ready = false; present(true); await whenReady(); });
    },
    destroy() { if (!destroyed) cleanup(new Error('The character has been destroyed.')); },
  };
  win.addEventListener('message', receive);
  win.addEventListener('resize', resize);
  doc.addEventListener('visibilitychange', visibility);
  media?.addEventListener('change', visibility);
  frame.addEventListener('load', loaded);
  wrapper.appendChild(frame); host.appendChild(wrapper); resize(); observer?.observe(wrapper);
  frame.src = new URL(FRAME_PATH, base).href;
  try { await whenReady(); return handle; }
  catch (error) { if (!destroyed) fail(error instanceof Error ? error.message : String(error)); throw error; }
}
