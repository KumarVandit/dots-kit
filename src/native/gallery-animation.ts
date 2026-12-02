export const GALLERY_MOTION_VERSION=4;
export const GALLERY_ANIMATIONS=['idle','signature','wave','working','searching','creating','thinking','payment','needs-input','ready','paused','error'] as const;
export type GalleryAnimation=typeof GALLERY_ANIMATIONS[number];
export function isGalleryAnimation(value:unknown):value is GalleryAnimation{return typeof value==='string'&&(GALLERY_ANIMATIONS as readonly string[]).includes(value);}
export function galleryAnimation(value:unknown):GalleryAnimation{return isGalleryAnimation(value)?value:'idle';}

export const GALLERY_ACTIVITY_KINDS:Readonly<Record<string,number>>={working:1,searching:2,creating:3,payment:4,thinking:5,'needs-input':6,ready:7,paused:8,error:9};

export function isWideGalleryMotion(animation:unknown){return galleryAnimation(animation)!=='idle';}
export function galleryPreviewScale(animation:unknown){return isWideGalleryMotion(animation)?0.45:0.9;}
export function galleryPreviewSide(animation:unknown){return isWideGalleryMotion(animation)?768:384;}

/** H.264 level 3.1 also covers the 768px stages on MP4-only browsers. */
export function galleryRecordingMime(supported:(mime:string)=>boolean){return ['video/webm;codecs=vp9','video/webm;codecs=vp8','video/mp4;codecs=avc1.42E01F','video/mp4'].find(supported);}
