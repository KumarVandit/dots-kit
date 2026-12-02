/** Read opaque geometry, excluding the floor shadow and transparent padding. */
export function galleryBodyAnchor(pixels,width,height){
  let left=width,top=height,right=-1,bottom=-1;
  for(let y=0;y<height;y++)for(let x=0;x<width;x++)if(pixels[(y*width+x)*4+3]>=128){left=Math.min(left,x);top=Math.min(top,y);right=Math.max(right,x);bottom=Math.max(bottom,y);}
  return right<left?null:{left:left/width,top:top/height,right:(right+1)/width,bottom:(bottom+1)/height};
}
/** Native activity rest poses have their own scale. Align them to the studio body. */
export function alignGalleryBody(reference,live){
  const scale=Math.max(reference.right-reference.left,reference.bottom-reference.top)/Math.max(live.right-live.left,live.bottom-live.top);
  return {scale,translateX:(reference.left+reference.right)/2-scale*(live.left+live.right)/2,translateY:(reference.top+reference.bottom)/2-scale*(live.top+live.bottom)/2};
}
/** Same body scale as the starters, with a larger stage for hands and props. */
export function galleryCaptureLayout(reference,wide,alignment={scale:2,translateX:-.5,translateY:-.5}){
  const scale=wide ? .45 : .9,centerX=wide ? .425 : .5;
  return {
    scale:reference.scale*scale*alignment.scale,
    translateX:centerX-scale*.5+scale*(reference.translateX+reference.scale*alignment.translateX),
    translateY:.5-scale*.5+scale*(reference.translateY+reference.scale*alignment.translateY),
  };
}
