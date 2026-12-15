import {preloadPickerArtwork} from './picker-artwork.js';

/** Fetch the engine and picker module on editing intent. */
export function preloadRuntime(){
  preloadPickerArtwork();
  const version=document.querySelector<HTMLMetaElement>('meta[name="dots-runtime"]')?.content;
  if(!version||document.querySelector('[data-dot-preload]'))return;
  const base=`/dots-kit/engine/${version}/${crossOriginIsolated&&typeof SharedArrayBuffer!=='undefined'?'':'single-thread/'}`;
  for(const ext of ['mjs','wasm','data']){
    const link=document.createElement('link');link.dataset.dotPreload='';link.rel=ext==='mjs'?'modulepreload':'preload';if(ext!=='mjs')link.as='fetch';link.crossOrigin='anonymous';link.href=`${base}orbit-characters.${ext}`;document.head.append(link);
  }
}
