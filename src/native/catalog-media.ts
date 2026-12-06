import manifest from '../../public/dots-kit/catalog-media.json';
export interface CatalogMedia {video:string;poster:string;width:number;height:number;fps:number;frames:number;}
export function catalogMedia(id?:string):CatalogMedia|undefined{return id?(manifest as Record<string,CatalogMedia>)[id]:undefined;}
