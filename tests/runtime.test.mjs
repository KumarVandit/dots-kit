import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { photoDotAppearance } from '../experiments/photo-dot/photo-match.ts';
import {PREPARATION_ID,identitySlot,identifyAssembly} from '../public/dots-kit/renderer/prepared-cache.mjs';

const root = new URL('../', import.meta.url);
const runtime = new URL('public/dots-kit/runtime/single-thread/', root);
const catalog = JSON.parse(await readFile(new URL('public/dots-kit/catalog.json', root), 'utf8'));
const defaults = JSON.parse(await readFile(new URL('public/dots-kit/default-appearance.json', root), 'utf8'));
let engine;

// Build minimal test appearances using the shipped default's ORBAST1 envelope.
// Keep its depth/model tail intact rather than inventing any model overrides.
function appearanceWith({ shape = 'rounded_triangle', eyes = 'oval', accessories = [], accessoryColors = [] } = {}) {
  const source = Buffer.from(defaults.state, 'base64');
  let offset = 8;
  for (let field = 0; field < 4; field++) { const size = source.readUInt32LE(offset); offset += 4 + size; }
  const count = source.readUInt32LE(offset); offset += 4;
  for (let item = 0; item < count; item++) { const size = source.readUInt32LE(offset); offset += 4 + size; }
  assert.equal(source.readUInt32LE(offset), 0, 'the default has no accessory color overrides');
  const uint32 = value => { const bytes = Buffer.alloc(4); bytes.writeUInt32LE(value); return bytes; };
  const string = value => { const bytes = Buffer.from(value); return Buffer.concat([uint32(bytes.length), bytes]); };
  return Uint8Array.from(Buffer.concat([
    source.subarray(0, 8), ...[shape, 'pink', eyes, 'none'].map(string),
    uint32(accessories.length), ...accessories.map(string),
    uint32(accessoryColors.length), ...accessoryColors.flatMap(pair => pair.map(string)),
    source.subarray(offset + 4),
  ]));
}

before(async () => {
  const originalFetch = globalThis.fetch, originalWindow = globalThis.window;
  globalThis.window = { encodeURIComponent, location: { pathname: '/' } };
  globalThis.fetch = async (input, ...args) => String(input).startsWith('file:')
    ? new Response(await readFile(fileURLToPath(String(input))), { headers: { 'Content-Type': String(input).endsWith('.wasm') ? 'application/wasm' : 'application/octet-stream' } })
    : originalFetch(input, ...args);
  try {
    const { default: createOrbitModule } = await import(new URL('orbit-characters.mjs', runtime).href);
    const module=await WebAssembly.compile(await readFile(new URL('orbit-characters.wasm',runtime)));
    engine = await createOrbitModule({ locateFile: file => new URL(file, runtime).href, print: () => {}, printErr: () => {},
      instantiateWasm(imports,receive){void WebAssembly.instantiate(module,imports).then(receive);},
    });
  } finally {
    globalThis.fetch = originalFetch;
    if (originalWindow === undefined) delete globalThis.window; else globalThis.window = originalWindow;
  }
});

test('native WASM exposes the complete shipped customization catalogs', () => {
  assert.deepEqual([0, 1, 2, 3, 4].map(category => engine.catalog(category).length), [11, 9, 9, 6, 8]);
  for (let category = 0; category < 5; category++) assert.deepEqual(engine.catalog(category), catalog.catalogs[category]);
  assert.deepEqual(engine.hereCharacters().map(item => item.title), ['Felipe', 'Alfred', 'Jojo', 'Todd', 'Iris', 'Thelma', 'Josh', 'Iggy']);
  assert.equal(engine.presets().length, 108);
});

test('preloaded assemblies preserve every native mesh, rig, material and motion byte at both quality tiers',()=>{
  const states=[Uint8Array.from(Buffer.from(defaults.state,'base64')),engine.presetAppearance(engine.presets()[0].id),engine.presetAppearance(engine.presets()[8].id),photoDotAppearance({shape:'heart',color:'#28AAE6'},'classic')];
  for(const state of states)for(const quality of [0,1])for(const[activities,readyOnly]of [[false,false],[false,true],[true,true],[true,false]]){
    const context=Buffer.from(state).toString('base64')+quality+activities+readyOnly;
    const prefetch=createHash('sha256').update('prefetch:'+context).digest('hex'),target=createHash('sha256').update('target:'+context).digest('hex')+':v1:body';
    const preloaded=engine.orbitPrepareAssembly(state,quality,prefetch,activities,readyOnly);
    const direct=engine.orbitPrepareAssembly(state,quality,target,activities,readyOnly);
    assert.equal(preloaded.error,undefined);assert.equal(direct.error,undefined);
    const slot=identitySlot(preloaded.bytes,prefetch);assert.ok(slot>=0);
    const identified=identifyAssembly(preloaded.bytes,slot,target);
    // Native fits can serialize padding differently on separate invocations.
    // Reuse must preserve every original payload byte outside the identity.
    assert.equal(identified.length,direct.bytes.length);
    assert.deepEqual(identified.subarray(0,slot-4),preloaded.bytes.subarray(0,slot-4));
    assert.deepEqual(identified.subarray(slot+target.length),preloaded.bytes.subarray(slot+prefetch.length));
    assert.equal(new TextDecoder().decode(preloaded.bytes.subarray(slot,slot+64)),prefetch,'shared cache bytes remain unchanged');
  }
});

test('every exported preset is byte-identical to the native state and validates', () => {
  for (const preset of catalog.presets) {
    const bytes = Uint8Array.from(Buffer.from(preset.appearance, 'base64'));
    assert.equal(engine.validateAppearance(bytes), '', preset.id);
    assert.deepEqual(bytes, engine.presetAppearance(preset.id), preset.id);
    assert.deepEqual(engine.normalizeAppearance(bytes), bytes, preset.id);
  }
  const bytes = Uint8Array.from(Buffer.from(defaults.state, 'base64'));
  assert.equal(engine.validateAppearance(bytes), '');
  assert.deepEqual(engine.normalizeAppearance(bytes), bytes);
  assert.equal(engine.isAvailable(0, 'missing-shape', bytes), false);
  assert.notEqual(engine.validateAppearance(new Uint8Array([1, 2, 3])), '');
});

test('photo matches remain valid native characters across every suggested shape and style',()=>{
 for(const shape of ['circle','capsule','heart','rounded_cube','rounded_diamond','rounded_triangle'])for(const style of ['simple','playful','classic']){
  const appearance=photoDotAppearance({shape,color:'#28AAE6'},style);
  assert.equal(engine.validateAppearance(appearance),'',`${shape}/${style}`);
  assert.deepEqual(engine.normalizeAppearance(appearance),appearance,`${shape}/${style}`);
 }
});

test('native accessory palettes and all shape thumbnails preserve the shipped resources', async () => {
  for (const accessory of catalog.catalogs[4]) assert.deepEqual(engine.accessoryColorsFor(accessory.id), catalog.accessoryColorsById[accessory.id]);
  for (const shape of catalog.catalogs[0]) {
    const copied = await readFile(new URL(`public/dots-kit/shapes/${shape.id}.png`, root));
    assert.deepEqual(copied, Buffer.from(engine.FS.readFile('/orbit/' + shape.thumbnail)));
  }
});

test('native fitting supports all accessories and enforces the two ear-shape restrictions', () => {
  let supported = 0, unavailable = 0;
  for (const shape of catalog.catalogs[0]) {
    const ears = shape.id === 'rounded_head_two_ears' || shape.id === 'circle_two_ears';
    const eyes = shape.id === 'rounded_head_two_ears' ? 'round_inset' : 'oval';
    const neutral = appearanceWith({ shape: shape.id, eyes });
    assert.equal(engine.validateAppearance(neutral), '', shape.id);
    for (const accessory of catalog.catalogs[4]) {
      const expected = !ears || accessory.id === 'headphones' || accessory.id === 'bow';
      const label = `${shape.id}/${accessory.id}`;
      assert.equal(engine.isAvailable(4, accessory.id, neutral), expected, label);
      const selected = appearanceWith({ shape: shape.id, eyes, accessories: [accessory.id] });
      const diagnostic = engine.validateAppearance(selected);
      if (expected) {
        assert.equal(diagnostic, '', label);
        assert.deepEqual(engine.normalizeAppearance(selected), selected, label);
        supported++;
      } else {
        assert.notEqual(diagnostic, '', label);
        unavailable++;
      }
    }
  }
  assert.deepEqual([supported, unavailable], [76, 12]);
  assert.match(engine.validateAppearance(appearanceWith({ shape: 'rounded_head_two_ears' })), /Eye style is unavailable/);
});

test('every native accessory recolor normalizes correctly and invalid colors are rejected', () => {
  let checked = 0;
  for (const accessory of catalog.catalogs[4]) {
    for (const color of engine.accessoryColorsFor(accessory.id)) {
      const selected = appearanceWith({ accessories: [accessory.id], accessoryColors: [[accessory.id, color.id]] });
      assert.equal(engine.validateAppearance(selected), '', `${accessory.id}/${color.id}`);
      // Charcoal is the native original paint for these pieces; the engine
      // removes a redundant override, exactly as setAccessoryColor does.
      const resetsOriginal = color.id === 'charcoal' && accessory.id !== 'three_lobe' && accessory.id !== 'crown';
      const expected = resetsOriginal ? appearanceWith({ accessories: [accessory.id] }) : selected;
      assert.deepEqual(engine.normalizeAppearance(selected), expected, `${accessory.id}/${color.id}`);
      checked++;
    }
    const invalid = appearanceWith({ accessories: [accessory.id], accessoryColors: [[accessory.id, 'missing-color']] });
    assert.match(engine.validateAppearance(invalid), /Unknown accessory color/);
  }
  assert.equal(checked, 88);
});

test('native appearances reject accessory stacking even across different slots', () => {
  const accessories = catalog.catalogs[4];
  let checked = 0;
  for (let first = 0; first < accessories.length; first++) {
    for (let second = first + 1; second < accessories.length; second++) {
      const selected = appearanceWith({ accessories: [accessories[first].id, accessories[second].id] });
      assert.match(engine.validateAppearance(selected), /Select at most one accessory/);
      checked++;
    }
  }
  assert.equal(checked, 28);
});

test('all shipped WASM, data, picker images, and runtime modules match the original manifest', async () => {
  const base = new URL('public/dots-kit/runtime/', root);
  const manifest = JSON.parse(await readFile(new URL('bundle.json', base), 'utf8'));
  let checked = 0;
  for (const [path, expected] of Object.entries(manifest.files)) {
    let bytes;
    try { bytes = await readFile(new URL(path, base)); }
    catch (error) {
      if (error.code === 'ENOENT' && (path === 'index.html' || path === 'README.md' || path === 'THIRD_PARTY_NOTICES.md' || path.startsWith('third_party/'))) continue;
      throw error;
    }
    assert.equal(bytes.length, expected.bytes, path);
    assert.equal(createHash('sha256').update(bytes).digest('hex'), expected.sha256, path);
    checked++;
  }
  assert.equal(checked, 547);
});

test('the reusable native component renders on the server without fetching or WebGL', async () => {
  const { createElement } = await import('react');
  const { renderToString } = await import('react-dom/server');
  const { Dot } = await import('../src/react.tsx');
  const originalFetch = globalThis.fetch;
  let fetches = 0;
  globalThis.fetch = async () => { fetches++; throw new Error('SSR must not fetch the engine'); };
  try {
    const html = renderToString(createElement(Dot, { preset: 'alfred' }));
    assert.ok(html.includes('width:400px') && html.includes('height:400px'));
    assert.equal(fetches, 0);
    assert.ok(!html.includes('<iframe'));
  } finally { globalThis.fetch = originalFetch; }
});
