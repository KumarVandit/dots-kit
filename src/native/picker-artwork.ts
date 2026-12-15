import type { OrbitPickerThumbnails } from './picker-thumbnails.mjs';

// One bounded store for the session: reopening the editor reuses both manifests
// and decoded layers. The provider caps retained pixels at 8 MiB.
let source: Promise<OrbitPickerThumbnails> | undefined;
export function pickerArtwork() {
  return source ??= import('./picker-thumbnails.mjs').then(module =>
    new module.OrbitPickerThumbnails(new URL('/dots-kit/runtime/orbit-thumbnails/', location.origin)),
  ).catch(error => { source = undefined; throw error; });
}

export function preloadPickerArtwork() { void pickerArtwork().catch(() => {}); }
