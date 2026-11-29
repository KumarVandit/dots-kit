import test from 'node:test';
import assert from 'node:assert/strict';
import { addSavedColor, hexToHSV, hsvToHex, normalizeHex, normalizeSavedColors, readSavedColors, removeSavedColor, SAVED_COLORS_KEY, SAVED_COLORS_LIMIT, writeSavedColors, type ColorStorage } from '../src/native/colors';

function memoryStorage() {
  const data = new Map<string, string>();
  const storage: ColorStorage = { getItem: key => data.get(key) ?? null, setItem: (key, value) => { data.set(key, value); } };
  return { data, storage };
}

test('normalizes shorthand and full RGB values; rejects CSS expressions and alpha', () => {
  assert.equal(normalizeHex(' #f6a '), '#FF66AA');
  assert.equal(normalizeHex('abcdef'), '#ABCDEF');
  for (const value of [null, 123, '', '#abcd', '#11223344', 'rgb(1,2,3)', 'red', '#12345g']) assert.equal(normalizeHex(value), null);
});

test('palette persistence validates, deduplicates, limits, and survives a new reader', () => {
  const { data, storage } = memoryStorage();
  const values = ['#f6a', '#FF66AA', 'bad!', ...Array.from({ length: 20 }, (_, index) => `#${index.toString(16).padStart(6, '0')}`)];
  const saved = writeSavedColors(values, storage);
  assert.equal(saved.length, SAVED_COLORS_LIMIT);
  assert.equal(saved[0], '#FF66AA');
  assert.equal(new Set(saved).size, saved.length);
  assert.deepEqual(readSavedColors(storage), saved);
  assert.deepEqual(JSON.parse(data.get(SAVED_COLORS_KEY)!), saved);
  assert.deepEqual(normalizeSavedColors({ colors: saved }), []);
});

test('saving moves a duplicate to the front; deleting removes only the requested color', () => {
  const { storage } = memoryStorage();
  writeSavedColors(['#112233', '#445566', '#778899'], storage);
  writeSavedColors(addSavedColor(readSavedColors(storage), '#456'), storage);
  assert.deepEqual(readSavedColors(storage), ['#445566', '#112233', '#778899']);
  writeSavedColors(removeSavedColor(readSavedColors(storage), '445566'), storage);
  assert.deepEqual(readSavedColors(storage), ['#112233', '#778899']);
  assert.deepEqual(removeSavedColor(readSavedColors(storage), 'invalid'), ['#112233', '#778899']);
});

test('invalid, inaccessible, and absent storage cannot break editing or server rendering', () => {
  const { data, storage } = memoryStorage();
  for (const value of ['not-json', '{}', 'null', '[null,1,"evil"]']) {
    data.set(SAVED_COLORS_KEY, value);
    assert.deepEqual(readSavedColors(storage), []);
  }
  const blocked = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } };
  assert.deepEqual(readSavedColors(blocked), []);
  assert.deepEqual(writeSavedColors(['#abc'], blocked), ['#AABBCC']);
  assert.deepEqual(readSavedColors(null), []);
  assert.deepEqual(writeSavedColors(['#abc'], null), ['#AABBCC']);
  assert.deepEqual(readSavedColors(), []);
});

test('HSV conversion preserves RGB, including greys and saturated colors', () => {
  const examples = ['#000000', '#FFFFFF', '#808080', '#FF0000', '#00FF00', '#0000FF', '#00FFFF', '#F56BB2', '#FDFEFF', '#010203'];
  for (const hex of examples) assert.equal(hsvToHex(hexToHSV(hex)), hex);
  for (let channel = 0; channel < 256; channel += 17) {
    const hex = `#${channel.toString(16).padStart(2, '0')}${(255 - channel).toString(16).padStart(2, '0')}73`.toUpperCase();
    assert.equal(hsvToHex(hexToHSV(hex)), hex);
  }
  assert.equal(hsvToHex({ h: 360, s: 1, v: 1 }), '#FF0000');
  assert.equal(hsvToHex({ h: -120, s: 1, v: 1 }), '#0000FF');
  assert.equal(hsvToHex({ h: 180, s: 4, v: -2 }), '#000000');
});
