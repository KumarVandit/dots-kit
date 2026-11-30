import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { applyCustomColor, clearCustomColor, readCustomColor, isNamedAppearance, NamedAppearanceError, normalizeHexColor } from '../src/native/custom-colors.ts';

const root = new URL('../', import.meta.url);
const runtime = new URL('public/dots-kit/runtime/single-thread/', root);
const catalog = JSON.parse(await readFile(new URL('public/dots-kit/catalog.json', root), 'utf8'));
const defaults = JSON.parse(await readFile(new URL('public/dots-kit/default-appearance.json', root), 'utf8'));
const decode = value => Uint8Array.from(Buffer.from(value, 'base64'));
let engine;

before(async () => {
  const originalFetch = globalThis.fetch, originalWindow = globalThis.window;
  globalThis.window = { encodeURIComponent, location: { pathname: '/' } };
  globalThis.fetch = async (input, ...args) => String(input).startsWith('file:')
    ? new Response(await readFile(fileURLToPath(String(input))), { headers: { 'Content-Type': String(input).endsWith('.wasm') ? 'application/wasm' : 'application/octet-stream' } })
    : originalFetch(input, ...args);
  try {
    const { default: createOrbitModule } = await import(new URL('orbit-characters.mjs', runtime).href);
    engine = await createOrbitModule({ locateFile: file => new URL(file, runtime).href, print: () => {}, printErr: () => {} });
  } finally {
    globalThis.fetch = originalFetch;
    if (originalWindow === undefined) delete globalThis.window; else globalThis.window = originalWindow;
  }
});

function selectedAccessories(bytes) {
  const source = Buffer.from(bytes);
  let offset = 8;
  const string = () => { const length = source.readUInt32LE(offset); offset += 4; const value = source.toString('utf8', offset, offset + length); offset += length; return value; };
  for (let field = 0; field < 4; field++) string();
  const count = source.readUInt32LE(offset); offset += 4;
  return Array.from({ length: count }, string);
}

function withAccessory(id, color) {
  const source = Buffer.from(defaults.state, 'base64');
  let offset = 8;
  for (let field = 0; field < 4; field++) offset += 4 + source.readUInt32LE(offset);
  const uint32 = value => { const bytes = Buffer.alloc(4); bytes.writeUInt32LE(value); return bytes; };
  const string = value => Buffer.concat([uint32(Buffer.byteLength(value)), Buffer.from(value)]);
  return Uint8Array.from(Buffer.concat([
    source.subarray(0, offset), uint32(1), string(id),
    uint32(color ? 1 : 0), ...(color ? [string(id), string(color)] : []),
    source.subarray(offset + 8),
  ]));
}

test('arbitrary body RGB is accepted by native WASM, retained exactly, and can be removed', () => {
  const original = decode(defaults.state);
  for (const hex of ['#1597D2', '#FF2807', '#00FF00', '#000000', '#FFFFFF', '#AA11EF']) {
    const modified = applyCustomColor(original, hex);
    assert.equal(engine.validateAppearance(modified), '', hex);
    assert.deepEqual(engine.normalizeAppearance(modified), modified, hex);
    assert.equal(readCustomColor(modified), hex);
    assert.deepEqual(clearCustomColor(modified), original, 'clearing the added model restores the original bytes');
    assert.deepEqual(original, decode(defaults.state), 'the source bytes are never mutated');
  }
});

test('all 100 editable presets retain authored fitting and other materials byte-for-byte', () => {
  let checked = 0;
  for (const preset of catalog.presets) {
    const original = decode(preset.appearance);
    if (isNamedAppearance(original)) continue;
    const modified = applyCustomColor(original, '#29C7A6');
    assert.equal(engine.validateAppearance(modified), '', preset.id);
    assert.deepEqual(engine.normalizeAppearance(modified), modified, preset.id);
    assert.equal(readCustomColor(modified), '#29C7A6', preset.id);
    assert.deepEqual(clearCustomColor(modified), original, `${preset.id}: fitting, original material surface fields, and rig metadata must be untouched`);
    checked++;
  }
  assert.equal(checked, 100);
});

test('every authored accessory supports exact custom RGB without changing body color', () => {
  let checked = 0;
  for (const preset of catalog.presets) {
    const original = decode(preset.appearance);
    if (isNamedAppearance(original)) continue;
    for (const accessory of selectedAccessories(original)) {
      const modified = applyCustomColor(original, '#A627E1', { accessory });
      assert.equal(engine.validateAppearance(modified), '', `${preset.id}/${accessory}`);
      assert.deepEqual(engine.normalizeAppearance(modified), modified, preset.id);
      assert.equal(readCustomColor(modified, { accessory }), '#A627E1');
      assert.equal(readCustomColor(modified), readCustomColor(original), 'a piece tint does not recolor the body');
      checked++;
    }
  }
  assert.ok(checked >= 60);
});

test('all eight new accessory overrides replace the named swatch and keep independent body RGB', () => {
  for (const accessory of catalog.catalogs[4]) {
    const original = withAccessory(accessory.id, 'violet');
    assert.equal(engine.validateAppearance(original), '', accessory.id);
    const body = applyCustomColor(original, '#137AF2');
    const dressed = applyCustomColor(body, '#FE6B31', { accessory: accessory.id });
    assert.equal(engine.validateAppearance(dressed), '', accessory.id);
    assert.deepEqual(engine.normalizeAppearance(dressed), dressed, accessory.id);
    assert.equal(readCustomColor(dressed), '#137AF2');
    assert.equal(readCustomColor(dressed, { accessory: accessory.id }), '#FE6B31');
    const clearedPiece = clearCustomColor(dressed, { accessory: accessory.id });
    assert.equal(engine.validateAppearance(clearedPiece), '', accessory.id);
    assert.equal(readCustomColor(clearedPiece), '#137AF2');
    assert.equal(readCustomColor(clearedPiece, { accessory: accessory.id }), null);
  }
});

test('named heroes require the native customization transition rather than losing their identity silently', () => {
  let named = 0;
  for (const preset of catalog.presets) {
    const original = decode(preset.appearance);
    if (!isNamedAppearance(original)) continue;
    assert.throws(() => applyCustomColor(original, '#DE127A'), error => error instanceof NamedAppearanceError && error.code === 'NATIVE_NAMED_APPEARANCE');
    assert.deepEqual(clearCustomColor(original), original);
    assert.equal(readCustomColor(original), null);
    named++;
  }
  assert.equal(named, 8);
});

test('hex input, malformed state and unavailable accessory targets are handled safely', () => {
  const original = decode(defaults.state);
  assert.equal(normalizeHexColor('#abc'), '#AABBCC');
  assert.equal(normalizeHexColor('  12aBef  '), '#12ABEF');
  for (const value of ['red', '#12', '#12345', '#12345678', 'javascript:alert(1)', null]) assert.throws(() => normalizeHexColor(value));
  assert.throws(() => applyCustomColor(original, '#ABCDEF', { accessory: 'beret' }), /Select the accessory/);
  assert.throws(() => applyCustomColor(original, '#ABCDEF', { accessory: '../body' }));
  for (const end of [0, 7, 8, 12, 25, original.length - 1]) assert.throws(() => applyCustomColor(original.subarray(0, end), '#ABCDEF'));
});

test('historical light-yellow body color remains available for preserved preset paint', async()=>{
  const {readHistoricalBodyColor}=await import('../src/native/custom-colors.ts');
  assert.equal(readHistoricalBodyColor(engine.presetAppearance('gus')),'#FFD838');
  assert.equal(readHistoricalBodyColor(engine.presetAppearance('alfred')),null);
});
