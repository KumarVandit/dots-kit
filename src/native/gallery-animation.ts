export const GALLERY_MOTION_VERSION=3;
export const GALLERY_ANIMATIONS=['idle','signature','wave','working','searching','creating','thinking','payment','needs-input','ready','paused','error'] as const;
export type GalleryAnimation=typeof GALLERY_ANIMATIONS[number];
export function isGalleryAnimation(value:unknown):value is GalleryAnimation{return typeof value==='string'&&(GALLERY_ANIMATIONS as readonly string[]).includes(value);}
export function galleryAnimation(value:unknown):GalleryAnimation{return isGalleryAnimation(value)?value:'idle';}

export const GALLERY_ACTIVITY_KINDS:Readonly<Record<string,number>>={working:1,searching:2,creating:3,payment:4,thinking:5,'needs-input':6,ready:7,paused:8,error:9};

export function galleryPreviewScale(animation:unknown){return GALLERY_ACTIVITY_KINDS[galleryAnimation(animation)]?0.65:0.8;}
