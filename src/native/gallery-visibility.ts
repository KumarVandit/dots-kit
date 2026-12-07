type Visibility={visible:boolean;warm:boolean};
/** Two observers per collection, shared by every card instead of per-card observers. */
export class GalleryViewport {
 private listeners=new Map<Element,{state:Visibility;update(value:Visibility):void}>();
 private visible?:IntersectionObserver;
 private warm?:IntersectionObserver;
 private root?:Element;
 private scrollTop=0;
 private direction=1;
 watch(element:Element,update:(value:Visibility)=>void){
  if(!this.visible){const root=element.closest('.native-library-content');this.root=root??undefined;this.scrollTop=root?.scrollTop??0;
   this.visible=new IntersectionObserver(entries=>{for(const entry of entries)this.set(entry.target,'visible',entry.isIntersecting&&entry.intersectionRatio>0);},{root,threshold:0});
   this.warm=new IntersectionObserver(entries=>{for(const entry of entries)this.set(entry.target,'warm',entry.isIntersecting);},{root,rootMargin:'1200px 0px',threshold:0});
  }
  this.listeners.set(element,{state:{visible:false,warm:false},update});this.visible.observe(element);this.warm!.observe(element);
  return()=>{this.visible?.unobserve(element);this.warm?.unobserve(element);this.listeners.delete(element);if(!this.listeners.size)this.dispose();};
 }
 private set(element:Element,key:keyof Visibility,value:boolean){const item=this.listeners.get(element);if(!item||item.state[key]===value)return;item.state={...item.state,[key]:value};item.update(item.state);}
 /** Re-measure when the pool changes, not on every scroll frame. Favor the
  * direction of travel instead of downloading skipped cards behind the user. */
 distance(element:Element){
  const root=this.root;if(!root)return Infinity;
  if(root.scrollTop!==this.scrollTop){this.direction=root.scrollTop>this.scrollTop?1:-1;this.scrollTop=root.scrollTop;}
  const bounds=element.getBoundingClientRect(),viewport=root.getBoundingClientRect();
  const behind=this.direction>0?bounds.bottom<viewport.top:bounds.top>viewport.bottom;
  return Math.max(0,viewport.top-bounds.bottom,bounds.top-viewport.bottom)+(behind?viewport.height*2:0);
 }
 dispose(){this.visible?.disconnect();this.warm?.disconnect();this.visible=this.warm=undefined;this.root=undefined;this.direction=1;this.listeners.clear();}
}
