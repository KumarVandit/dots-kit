import manifest from '../../public/dots-kit/catalog-media.json';
export interface CatalogMedia {video:string;poster:string;width:number;height:number;fps:number;frames:number;motion?:string;preview?:{video:string;width:number;height:number;fps:number;frames:number};compact?:{video:string;width:number;height:number;fps:number;frames:number};}
export function catalogMedia(id?:string):CatalogMedia|undefined{return id?(manifest as Record<string,CatalogMedia>)[id]:undefined;}
/** Use at least the card's physical pixel count, including Retina density. */
export function galleryDeliverySide(cssPixels:number,pixelRatio:number):320|384|512{const pixels=Math.ceil(cssPixels*Math.max(1,pixelRatio));return pixels<=320?320:pixels<=384?384:512;}
