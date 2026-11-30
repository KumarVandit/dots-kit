import test from 'node:test';
import assert from 'node:assert/strict';
import { createDot, decodeAppearance, encodeAppearance, loadAppearance, loadCatalog } from '../src/index.js';
import { readCustomColor } from '../src/native/custom-colors.js';

const fixture = decodeAppearance('T1JCQVNUMQAQAAAAcm91bmRlZF90cmlhbmdsZQQAAABwaW5rBAAAAG92YWwEAAAAbm9uZQAAAAAAAAAAAAAAAD8A');
const tick = () => new Promise(resolve => setImmediate(resolve));

class TrackedTarget extends EventTarget {
  registrations = new Map<string, Set<EventListenerOrEventListenerObject>>();
  override addEventListener(type: string, listener: EventListenerOrEventListenerObject | null, options?: AddEventListenerOptions | boolean) {
    if (listener) { if (!this.registrations.has(type)) this.registrations.set(type, new Set()); this.registrations.get(type)!.add(listener); }
    super.addEventListener(type, listener, options);
  }
  override removeEventListener(type: string, listener: EventListenerOrEventListenerObject | null, options?: EventListenerOptions | boolean) {
    if (listener) this.registrations.get(type)?.delete(listener);
    super.removeEventListener(type, listener, options);
  }
}

function environment({ fail = false } = {}) {
  const messages: any[] = [];
  const media = Object.assign(new TrackedTarget(), { matches: false });
  const win = Object.assign(new TrackedTarget(), {
    location: { href: 'https://dot.test/studio', origin: 'https://dot.test' }, crypto,
    matchMedia: () => media, getComputedStyle: () => ({ colorScheme: 'dark' }),
  });
  let nativeState = fixture.slice(), owner = '', frame: any;
  const controls = { holdEdits: false, respond: true };
  const paletteColor = () => new TextDecoder().decode(nativeState).includes('blue') ? 'blue' : 'pink';
  const preview = (pending = false) => ({ state: nativeState.slice(), catalog: [[], [
    { id: 'pink', selected: paletteColor() === 'pink', color: '#FF66AA' },
    { id: 'blue', selected: paletteColor() === 'blue', color: '#4488FF' },
  ], [], [], [{ id: 'beret', selected: new TextDecoder().decode(nativeState).includes('beret') }]], presets: [], depth: .5, preparation: { pending } });
  function emit(data: any, origin = 'https://dot.test', source = frame?.contentWindow) {
    const event = new Event('message'); Object.assign(event, { data, origin, source }); win.dispatchEvent(event);
  }
  const frameWindow = {
    postMessage(data: any, origin: string) {
      assert.equal(origin, 'https://dot.test'); messages.push(data);
      if (!controls.respond) return;
      if (data.type === 'orbit-character') {
        owner = data.ownerId; nativeState = data.state.slice();
        if (data.requestReady) queueMicrotask(() => emit({ type: 'orbit-character', status: fail ? 'failed' : 'ready', reason: 'renderer', ownerId: owner }));
      }
      if (data.type === 'orbit-character-editor') {
        if (data.action === 'catalog') queueMicrotask(() => emit({ type: data.type, id: data.id, ownerId: owner, preview: preview() }));
        else if (data.action === 'snapshot') queueMicrotask(() => emit({ type: data.type, id: data.id, ownerId: owner, state: nativeState.slice(), png: new Uint8Array([137,80,78,71]) }));
        else if (data.action === 'reaction') queueMicrotask(() => emit({ type: data.type, id: data.id, ownerId: owner, reaction: 0 }));
        else {
          if (data.action === 'restore') nativeState = data.state.slice();
          else if (data.category === 1 && ['pink', 'blue'].includes(data.value)) {
            let offset = 8; const bytes = Buffer.from(nativeState);
            offset += 4 + bytes.readUInt32LE(offset);
            const length = bytes.readUInt32LE(offset); offset += 4;
            if (length === data.value.length) bytes.write(data.value, offset);
            const named = bytes.indexOf('ORBHERE1'); nativeState = Uint8Array.from(named < 0 ? bytes : bytes.subarray(0, named));
          } else if (data.value !== 'missing') nativeState[nativeState.length - 1]++;
          queueMicrotask(() => {
            emit({ type: data.type, id: data.id, ownerId: owner, rejected: data.value === 'missing', preview: preview(controls.holdEdits) });
            if (!controls.holdEdits) emit({ type: data.type, id: 0, ownerId: owner, preview: preview() });
          });
        }
      }
    },
  };
  class Element extends TrackedTarget {
    children: Element[] = [];
    parentElement?: Element;
    style: any = {};
    title = '';
    ownerDocument: any;
    contentWindow?: typeof frameWindow;
    contentDocument: any = { documentElement: { style: {} }, body: { style: {} } };
    private source = '';
    constructor(readonly tag: string) { super(); this.ownerDocument = doc; if (tag === 'iframe') { frame = this; this.contentWindow = frameWindow; } }
    appendChild(element: Element) { this.children.push(element); element.parentElement = this; return element; }
    remove() { if (this.parentElement) this.parentElement.children = this.parentElement.children.filter(child => child !== this); this.parentElement = undefined; }
    getBoundingClientRect(): any { return this.parentElement?.getBoundingClientRect() ?? { width: 640, height: 320, left: 0, top: 0 }; }
    set src(value: string) { this.source = value; queueMicrotask(() => emit({ type: 'orbit-character', status: 'loaded' })); }
    get src() { return this.source; }
  }
  const doc = Object.assign(new TrackedTarget(), { defaultView: win, hidden: false, createElement: (tag: string) => new Element(tag) });
  const host = new Element('div') as unknown as HTMLElement;
  const previousObserver = globalThis.ResizeObserver;
  let disconnected = false;
  globalThis.ResizeObserver = class { observe() {} disconnect() { disconnected = true; } } as any;
  return {
    host, win, doc, media, controls, messages, emit, preview,
    get frame() { return frame; }, get owner() { return owner; }, get disconnected() { return disconnected; },
    release() { emit({ type: 'orbit-character-editor', id: 0, ownerId: owner, preview: preview() }); },
    restore() { if (previousObserver === undefined) delete (globalThis as any).ResizeObserver; else globalThis.ResizeObserver = previousObserver; },
  };
}

test('SDK import and absolute metadata loading work without a browser or renderer', async () => {
  assert.equal(typeof document, 'undefined');
  const original = globalThis.fetch;
  const calls: string[] = [];
  globalThis.fetch = async input => {
    const url = String(input); calls.push(url);
    return new Response(JSON.stringify(url.endsWith('catalog.json')
      ? { catalogs: [[], [], [], [], []], presets: [{ id: 'example', title: 'Example', appearance: encodeAppearance(fixture) }] }
      : { state: encodeAppearance(fixture) }), { headers: { 'Content-Type': 'application/json' } });
  };
  try {
    const base = 'https://metadata.test/characters/';
    await Promise.all([loadCatalog(base), loadCatalog(base)]);
    assert.equal(calls.filter(url => url.endsWith('catalog.json')).length, 1);
    const first = await loadAppearance(undefined, base); first[8] = 99;
    assert.deepEqual(await loadAppearance(undefined, base), fixture);
    assert.equal(calls.filter(url => url.endsWith('default-appearance.json')).length, 1);
    assert.deepEqual(await loadAppearance('example', base), fixture);
    await assert.rejects(loadAppearance('missing', base), /Unknown character preset/);
    await loadCatalog('https://metadata.test/other/');
    assert.equal(calls.filter(url => url.endsWith('catalog.json')).length, 2);
    assert.deepEqual(decodeAppearance(encodeAppearance(fixture)), fixture);
    assert.throws(() => decodeAppearance(encodeAppearance(new Uint8Array([79,82,66,65,83,84,49,1]))), /Invalid native character/);
  } finally { globalThis.fetch = original; }
});

test('owned iframe filters foreign messages, keeps square proportions, and copies state', async () => {
  const env = environment();
  try {
    const input = fixture.slice();
    const mounting = createDot(env.host, { appearance: input }); input[8] = 99;
    const dot = await mounting;
    assert.deepEqual(dot.state(), fixture);
    assert.equal(env.frame.style.width, '320px'); assert.equal(env.frame.style.height, '320px');
    assert.equal(env.frame.src, 'https://dot.test/dots-kit/renderer/frame.html');
    const bad = fixture.slice(); bad[8] = 88;
    for (const [owner, origin, source] of [[env.owner, 'https://other.test', env.frame.contentWindow], ['someone-else', 'https://dot.test', env.frame.contentWindow], [env.owner, 'https://dot.test', {}]]) {
      env.emit({ type: 'orbit-character-editor', ownerId: owner, preview: { ...env.preview(), state: bad } }, origin as string, source);
    }
    assert.deepEqual(dot.state(), fixture);
    const returned = dot.state(); returned[8] = 66; assert.deepEqual(dot.state(), fixture);
    dot.setView({ mode: 'orbit', zoom: 2 });
    assert.equal(env.frame.style.width, '640px'); assert.equal(env.frame.style.height, '640px');
    const inspection = env.messages.filter(message => message.type === 'orbit-character-inspection').at(-1);
    assert.equal(inspection.viewportScale, .5); assert.equal(inspection.view.zoom, 2);
    const snapshot = await dot.snapshot(); snapshot.state[8] = 77;
    assert.deepEqual(dot.state(), fixture); assert.deepEqual(snapshot.png, new Uint8Array([137,80,78,71]));
    const restored = fixture.slice(); restored[8] = 42;
    const restoring = dot.restore(restored); restored[8] = 100;
    assert.equal(await restoring, true); assert.equal(dot.state()[8], 42);
    dot.destroy(); dot.destroy();
    assert.equal((env.host as any).children.length, 0); assert.equal(env.disconnected, true);
    assert.equal(env.win.registrations.get('message')?.size, 0); assert.equal(env.media.registrations.get('change')?.size, 0);
    assert.throws(() => dot.state(), /destroyed/);
  } finally { env.restore(); }
});

test('mutations wait for native preparation, visibility uses latest state, and activities hand off', async () => {
  const env = environment();
  try {
    const dot = await createDot(env.host, { appearance: fixture });
    env.controls.holdEdits = true;
    const first = dot.select(0, 'heart'), second = dot.accessoryColor('bow', 'pink');
    await tick();
    assert.deepEqual(env.messages.filter(message => message.type === 'orbit-character-editor' && message.action !== 'catalog').map(message => message.action), ['select']);
    env.release(); assert.equal(await first, true); await tick();
    assert.deepEqual(env.messages.filter(message => message.type === 'orbit-character-editor' && message.action !== 'catalog').map(message => message.action), ['select', 'color']);
    env.release(); assert.equal(await second, true);
    env.controls.holdEdits = false;
    assert.equal(await dot.select(0, 'missing'), false);
    env.doc.hidden = true; env.doc.dispatchEvent(new Event('visibilitychange'));
    assert.deepEqual(env.messages.filter(message => message.type === 'orbit-character').at(-1).state, dot.state());
    env.doc.hidden = false;
    await dot.setActivity(5);
    assert.equal(env.messages.filter(message => message.type === 'orbit-character').at(-1).presentation, 'avatar');
    await dot.setActivity(0);
    assert.equal(env.messages.filter(message => message.type === 'orbit-character').at(-1).presentation, 'editor');
    dot.destroy();
  } finally { env.restore(); }
});

test('destroy rejects an in-flight request and native startup failures remove the mount', async () => {
  const env = environment();
  try {
    const dot = await createDot(env.host, { appearance: fixture });
    env.controls.respond = false;
    const pending = dot.reaction('wave'); await tick(); dot.destroy();
    await assert.rejects(pending, /destroyed/);
    assert.equal((env.host as any).children.length, 0);
  } finally { env.restore(); }
  const failed = environment({ fail: true });
  try {
    const errors: string[] = [];
    await assert.rejects(createDot(failed.host, { appearance: fixture, onError: error => errors.push(error) }), /could not start/);
    assert.equal(errors.length, 1); assert.equal((failed.host as any).children.length, 0);
    await assert.rejects(createDot(failed.host, { assetsBase: 'https://foreign.test/characters/', appearance: fixture }), /same-origin/);
    assert.equal((failed.host as any).children.length, 0);
  } finally { failed.restore(); }
});


test('custom body colors restore native bytes and built-in swatches remove custom albedo', async () => {
  const env = environment();
  try {
    const dot = await createDot(env.host, { appearance: fixture });
    assert.equal(await dot.color('#123456'), true);
    assert.equal(readCustomColor(dot.state()), '#123456');
    assert.equal(await dot.select(1, 'blue'), true);
    assert.equal(readCustomColor(dot.state()), null);
    await assert.rejects(dot.color('#ABCDEF', { accessory: 'beret' }), /Select the accessory/);
    await assert.rejects(dot.color('not-a-color'), /hex color/);
    dot.destroy();
  } finally { env.restore(); }
});

test('named accessory recoloring uses a native customization transition and preserves body paint', async () => {
  const env = environment();
  try {
    const named = decodeAppearance('T1JCQVNUMQAQAAAAc2l4X2xvYmVkX2Zsb3dlcgQAAABibHVlBAAAAG92YWwEAAAAbm9uZQEAAAAFAAAAYmVyZXQAAAAAAAAAAAAAAD8AT1JCSEVSRTEKAAAAYmx1ZV9iZXJldAYAAABGZWxpcGU=');
    const dot = await createDot(env.host, { appearance: named });
    assert.equal(await dot.color('#ABCDEF', { accessory: 'beret' }), true);
    assert.equal(readCustomColor(dot.state(), { accessory: 'beret' }), '#ABCDEF');
    assert.equal(readCustomColor(dot.state()), '#4488FF');
    const edits = env.messages.filter(message => message.type === 'orbit-character-editor' && message.action !== 'catalog');
    assert.equal(edits[0].action, 'select'); assert.equal(edits[0].category, 1);
    assert.ok(edits.slice(1).every(message => message.action === 'restore'));
    dot.destroy();
  } finally { env.restore(); }
});
