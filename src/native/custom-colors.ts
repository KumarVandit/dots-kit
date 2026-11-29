export type CustomColorTarget = 'body' | { accessory: string };

export class NamedAppearanceError extends Error {
  readonly code = 'NATIVE_NAMED_APPEARANCE';
  constructor() {
    super('Customize this named character with a native palette choice before applying a custom color.');
    this.name = 'NamedAppearanceError';
  }
}

const text = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });
const MAGIC = text.encode('ORBAST1\0');
const RIG_MAGIC = text.encode('ORBRIG1');
const NAMED_MAGIC = text.encode('ORBHERE1');
const MAX_BYTES = 65536;

interface Material {
  id: string;
  flags: number;
  values: Uint8Array;
}
interface Header {
  bytes: Uint8Array;
  colorStart: number;
  colorEnd: number;
  colors: [string, string][];
  accessories: string[];
  modelFlag: number;
  named: boolean;
}
interface MaterialBlock {
  start: number;
  end: number;
  entries: Material[];
  existing: boolean;
}

function uint32(value: number) {
  const bytes = new Uint8Array(4);
  new DataView(bytes.buffer).setUint32(0, value, true);
  return bytes;
}
function float32(value: number) {
  const bytes = new Uint8Array(4);
  new DataView(bytes.buffer).setFloat32(0, value, true);
  return bytes;
}
function concat(...parts: Uint8Array[]) {
  const result = new Uint8Array(parts.reduce((size, part) => size + part.length, 0));
  let offset = 0;
  for (const part of parts) { result.set(part, offset); offset += part.length; }
  return result;
}
function stringBytes(value: string) {
  const bytes = text.encode(value);
  return concat(uint32(bytes.length), bytes);
}
function equals(left: Uint8Array, right: Uint8Array) {
  return left.length === right.length && left.every((value, index) => value === right[index]);
}
function indexOf(bytes: Uint8Array, needle: Uint8Array, start: number) {
  outer: for (let offset = start; offset <= bytes.length - needle.length; offset++) {
    for (let index = 0; index < needle.length; index++) if (bytes[offset + index] !== needle[index]) continue outer;
    return offset;
  }
  return -1;
}

class Reader {
  offset: number;
  private view: DataView;
  constructor(private bytes: Uint8Array, offset = 0, private end = bytes.length) {
    this.offset = offset;
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }
  take(length: number) {
    if (!Number.isInteger(length) || length < 0 || this.offset + length > this.end) throw new Error('Incomplete native appearance.');
    const value = this.bytes.subarray(this.offset, this.offset + length);
    this.offset += length;
    return value;
  }
  byte() { return this.take(1)[0]; }
  count(maximum: number) {
    const offset = this.offset;
    this.take(4);
    const count = this.view.getUint32(offset, true);
    if (count > maximum) throw new Error('Invalid native appearance count.');
    return count;
  }
  string() {
    const value = decoder.decode(this.take(this.count(63)));
    if (!value || !/^[a-zA-Z0-9_.-]+$/.test(value)) throw new Error('Invalid native appearance identifier.');
    return value;
  }
}

function header(state: Uint8Array): Header {
  if (!(state instanceof Uint8Array) || state.length < 14 || state.length > MAX_BYTES || !equals(state.subarray(0, 8), MAGIC)) {
    throw new Error('Choose valid native ORBAST1 appearance bytes.');
  }
  const reader = new Reader(state, 8);
  for (let index = 0; index < 4; index++) reader.string();
  const accessories = Array.from({ length: reader.count(32) }, () => reader.string());
  const colorStart = reader.offset;
  const colors = Array.from({ length: reader.count(32) }, () => [reader.string(), reader.string()] as [string, string]);
  const colorEnd = reader.offset;
  // Preserve the native depth/presentation envelope verbatim.
  reader.take(5);
  const modelFlag = reader.offset;
  if (reader.byte() > 1) throw new Error('Unsupported native material envelope.');
  return { bytes: state, colorStart, colorEnd, colors, accessories, modelFlag, named: indexOf(state, NAMED_MAGIC, reader.offset) >= 0 };
}

// The native optional-model defaults: no placement overrides, unit scales.
// Existing authored models never use this envelope; their bytes stay intact.
const EMPTY_MODEL_PREFIX = concat(
  float32(0), float32(1), float32(1), float32(1), float32(.35), float32(1),
  new Uint8Array(7),
  ...Array.from({ length: 6 }, () => float32(1)),
  new Uint8Array(6),
);
const EMPTY_MODEL_SUFFIX = concat(new Uint8Array(1), float32(1), float32(1), float32(1));

function readMaterialBlock(source: Header): MaterialBlock {
  const { bytes, modelFlag } = source;
  if (!bytes[modelFlag]) return { start: modelFlag + 1, end: modelFlag + 1, entries: [], existing: false };
  const modelStart = modelFlag + 1;
  const rig = indexOf(bytes, RIG_MAGIC, modelStart);
  const named = indexOf(bytes, NAMED_MAGIC, modelStart);
  const modelEnd = rig >= 0 ? rig : named >= 0 ? named : bytes.length;
  const end = modelEnd - EMPTY_MODEL_SUFFIX.length;
  if (end < modelStart + EMPTY_MODEL_PREFIX.length + 4) throw new Error('Unsupported native material envelope.');

  const candidates: MaterialBlock[] = [];
  for (let start = modelStart + EMPTY_MODEL_PREFIX.length; start <= end - 4; start++) {
    try {
      const reader = new Reader(bytes, start, end);
      const count = reader.count(32);
      if (count === 0 && start !== end - 4) continue;
      const entries: Material[] = [];
      for (let index = 0; index < count; index++) {
        const id = reader.string();
        if (entries.some(entry => entry.id === id)) throw new Error('Repeated material.');
        const flags = reader.byte();
        if (flags > 7) throw new Error('Unsupported material fields.');
        const valueCount = (flags & 1 ? 3 : 0) + (flags & 2 ? 1 : 0) + (flags & 4 ? 1 : 0);
        const values = reader.take(valueCount * 4);
        const view = new DataView(values.buffer, values.byteOffset, values.byteLength);
        for (let offset = 0; offset < values.length; offset += 4) {
          const value = view.getFloat32(offset, true);
          if (!Number.isFinite(value) || value < 0 || value > 1) throw new Error('Invalid native material value.');
        }
        entries.push({ id, flags, values });
      }
      if (reader.offset === end) candidates.push({ start, end, entries, existing: true });
    } catch { /* Only an exact, bounded material map can be edited. */ }
  }
  const populated = candidates.filter(candidate => candidate.entries.length > 0);
  const usable = populated.length ? populated : candidates;
  if (usable.length !== 1) throw new Error('This native material layout cannot be edited safely.');
  return usable[0];
}

function materialName(target: CustomColorTarget) {
  if (target === 'body') return 'body';
  if (!target || typeof target.accessory !== 'string' || !/^[a-z0-9_]{1,63}$/.test(target.accessory)) throw new Error('Choose a native accessory.');
  return target.accessory;
}

/** Normalize a three- or six-digit hex value; alpha colors are not accepted. */
export function normalizeHexColor(hex: string): string {
  if (typeof hex !== 'string') throw new Error('Use a three- or six-digit hex color.');
  const match = /^#?([a-f\d]{3}|[a-f\d]{6})$/i.exec(hex.trim());
  if (!match) throw new Error('Use a three- or six-digit hex color.');
  const value = match[1].length === 3 ? Array.from(match[1], digit => digit + digit).join('') : match[1];
  return '#' + value.toUpperCase();
}

/** Named hero presets must first pass through the native editor's customization transition. */
export function isNamedAppearance(state: Uint8Array): boolean { return header(state).named; }

function write(source: Header, block: MaterialBlock, entries: Material[], clearPaletteFor?: string) {
  const colors = clearPaletteFor ? source.colors.filter(([accessory]) => accessory !== clearPaletteFor) : source.colors;
  const palette = concat(uint32(colors.length), ...colors.flatMap(([id, color]) => [stringBytes(id), stringBytes(color)]));
  const beginning = concat(source.bytes.subarray(0, source.colorStart), palette, source.bytes.subarray(source.colorEnd, source.modelFlag));
  const ordered = entries.slice().sort((left, right) => left.id < right.id ? -1 : left.id > right.id ? 1 : 0);
  const materials = concat(uint32(ordered.length), ...ordered.map(entry => concat(stringBytes(entry.id), Uint8Array.of(entry.flags), entry.values)));
  const prefix = block.existing ? source.bytes.subarray(source.modelFlag + 1, block.start) : EMPTY_MODEL_PREFIX;
  const suffix = block.existing ? source.bytes.subarray(block.end) : EMPTY_MODEL_SUFFIX;
  // Removing the last added override restores a plain model-free appearance.
  if (!ordered.length && equals(prefix, EMPTY_MODEL_PREFIX) && equals(suffix, EMPTY_MODEL_SUFFIX)) return concat(beginning, Uint8Array.of(0));
  const result = concat(beginning, Uint8Array.of(1), prefix, materials, suffix);
  if (result.length > MAX_BYTES) throw new Error('The native appearance is too large.');
  return result;
}

/** Recolor one native material, retaining every authored placement and surface field. */
export function applyCustomColor(state: Uint8Array, hex: string, target: CustomColorTarget = 'body'): Uint8Array {
  const source = header(state);
  if (source.named) throw new NamedAppearanceError();
  const id = materialName(target);
  if (id !== 'body' && !source.accessories.includes(id)) throw new Error('Select the accessory before changing its color.');
  const value = normalizeHexColor(hex).slice(1);
  const rgb = concat(...[0, 2, 4].map(offset => float32(parseInt(value.slice(offset, offset + 2), 16) / 255)));
  const block = readMaterialBlock(source);
  const entries = block.entries.map(entry => ({ ...entry }));
  const previous = entries.find(entry => entry.id === id);
  if (previous) {
    previous.values = concat(rgb, previous.values.subarray(previous.flags & 1 ? 12 : 0));
    previous.flags |= 1;
  } else entries.push({ id, flags: 1, values: rgb });
  // A named accessory swatch would otherwise override its authored albedo.
  return write(source, block, entries, id === 'body' ? undefined : id);
}

/** Read the actual material albedo, including existing authored custom colors. */
export function readCustomColor(state: Uint8Array, target: CustomColorTarget = 'body'): string | null {
  const source = header(state), id = materialName(target);
  const material = readMaterialBlock(source).entries.find(entry => entry.id === id);
  if (!material || !(material.flags & 1)) return null;
  const view = new DataView(material.values.buffer, material.values.byteOffset, material.values.byteLength);
  return '#' + [0, 4, 8].map(offset => Math.round(view.getFloat32(offset, true) * 255).toString(16).padStart(2, '0')).join('').toUpperCase();
}

/** Clear albedo before selecting a built-in native swatch; keep fitting/roughness intact. */
export function clearCustomColor(state: Uint8Array, target: CustomColorTarget = 'body'): Uint8Array {
  const source = header(state), id = materialName(target);
  if (!source.bytes[source.modelFlag]) return state.slice();
  const block = readMaterialBlock(source);
  const entries = block.entries.flatMap(entry => {
    if (entry.id !== id || !(entry.flags & 1)) return [entry];
    const flags = entry.flags & ~1;
    return flags ? [{ id, flags, values: entry.values.subarray(12) }] : [];
  });
  return write(source, block, entries);
}

/** Original RGB for palette entries retained only by historical presets. */
export function readHistoricalBodyColor(state:Uint8Array):string|null {
  const source=header(state),reader=new Reader(source.bytes,8);
  reader.string();
  return reader.string()==='light_yellow'?'#FFD838':null;
}
