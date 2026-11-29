export interface NativeSave { version: 1; name: string; appearance: string; }
const STORAGE = 'dots-kit:active:v1';

export function decodeAppearance(value: string): Uint8Array {
  if (value.length > 90000 || !/^[A-Za-z0-9+/]*={0,2}$/.test(value)) throw new Error('Invalid character state.');
  const bytes = Uint8Array.from(atob(value), character => character.charCodeAt(0));
  if (bytes.length < 8 || bytes.length > 65536 || new TextDecoder().decode(bytes.slice(0, 7)) !== 'ORBAST1') throw new Error('Invalid character state.');
  return bytes;
}
export function encodeAppearance(value: Uint8Array): string {
  return btoa(Array.from(value, byte => String.fromCharCode(byte)).join(''));
}
export function readNativeSave(): NativeSave | null {
  try {
    const value = JSON.parse(localStorage.getItem(STORAGE) ?? 'null');
    if (!value || value.version !== 1 || typeof value.name !== 'string' || value.name.length > 32 || typeof value.appearance !== 'string') return null;
    decodeAppearance(value.appearance); return value;
  } catch { return null; }
}
export function writeNativeSave(save: NativeSave) {
  try { localStorage.setItem(STORAGE, JSON.stringify(save)); } catch { /* JSON export remains available. */ }
}

export function clearNativeSave() { try { localStorage.removeItem(STORAGE); } catch {} }
