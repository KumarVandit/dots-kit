export const SAVED_COLORS_KEY = 'dots-kit:colors:v1';
export const SAVED_COLORS_LIMIT = 16;
export const DEFAULT_CUSTOM_COLOR = '#F56BB2';

export interface ColorStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}
export interface HSV { h: number; s: number; v: number; }

/** Accept RGB shorthand or a six-digit RGB value; store one canonical format. */
export function normalizeHex(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  let hex = value.trim().replace(/^#/, '');
  if (/^[\da-f]{3}$/i.test(hex)) hex = [...hex].map(character => character + character).join('');
  return /^[\da-f]{6}$/i.test(hex) ? `#${hex.toUpperCase()}` : null;
}

export function normalizeSavedColors(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const colors: string[] = [];
  for (const item of value) {
    const hex = normalizeHex(item);
    if (hex && !colors.includes(hex)) colors.push(hex);
    if (colors.length === SAVED_COLORS_LIMIT) break;
  }
  return colors;
}

function browserStorage(): ColorStorage | null {
  if (typeof window === 'undefined') return null;
  try { return window.localStorage; } catch { return null; }
}

export function readSavedColors(storage: ColorStorage | null = browserStorage()): string[] {
  try { return normalizeSavedColors(JSON.parse(storage?.getItem(SAVED_COLORS_KEY) ?? '[]')); }
  catch { return []; }
}

export function writeSavedColors(colors: unknown, storage: ColorStorage | null = browserStorage()): string[] {
  const normalized = normalizeSavedColors(colors);
  try { storage?.setItem(SAVED_COLORS_KEY, JSON.stringify(normalized)); } catch { /* A blocked storage area must not disable color editing. */ }
  return normalized;
}

/** The most recently saved color stays visible when the palette reaches its limit. */
export function addSavedColor(colors: readonly string[], value: string): string[] {
  const hex = normalizeHex(value);
  return normalizeSavedColors(hex ? [hex, ...colors] : colors);
}

export function removeSavedColor(colors: readonly string[], value: string): string[] {
  const hex = normalizeHex(value);
  return normalizeSavedColors(colors).filter(color => color !== hex);
}

export function hexToHSV(value: string): HSV {
  const hex = normalizeHex(value) ?? DEFAULT_CUSTOM_COLOR;
  const [r, g, b] = [1, 3, 5].map(index => parseInt(hex.slice(index, index + 2), 16) / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b), delta = max - min;
  let h = 0;
  if (delta) {
    if (max === r) h = 60 * (((g - b) / delta) % 6);
    else if (max === g) h = 60 * ((b - r) / delta + 2);
    else h = 60 * ((r - g) / delta + 4);
  }
  return { h: (h + 360) % 360, s: max ? delta / max : 0, v: max };
}

export function hsvToHex({ h, s, v }: HSV): string {
  const hue = ((h % 360) + 360) % 360 / 60;
  const saturation = Math.max(0, Math.min(1, s)), value = Math.max(0, Math.min(1, v));
  const chroma = value * saturation, x = chroma * (1 - Math.abs(hue % 2 - 1)), offset = value - chroma;
  const rgb = hue < 1 ? [chroma, x, 0] : hue < 2 ? [x, chroma, 0] : hue < 3 ? [0, chroma, x] : hue < 4 ? [0, x, chroma] : hue < 5 ? [x, 0, chroma] : [chroma, 0, x];
  return `#${rgb.map(channel => Math.round((channel + offset) * 255).toString(16).padStart(2, '0')).join('').toUpperCase()}`;
}
