type Visibility={visible:boolean;nearby:boolean};
/** Two observers per collection, shared by every card instead of per-card observers. */
export class GalleryViewport {
 private listeners=new Map<Element,{state:Visibility;update(value:Visibility):void}>();
 private visible?:IntersectionObserver;
 private nearby?:IntersectionObserver;
 watch(element:Element,update:(value:Visibility)=>void){
  if(!this.visible){const root=element.closest('.native-library-content');
   this.visible=new IntersectionObserver(entries=>{for(const entry of entries)this.set(entry.target,'visible',entry.isIntersecting&&entry.intersectionRatio>0);},{root,threshold:0});
   this.nearby=new IntersectionObserver(entries=>{for(const entry of entries)this.set(entry.target,'nearby',entry.isIntersecting);},{root,rootMargin:'200px 0px',threshold:0});
  }
  this.listeners.set(element,{state:{visible:false,nearby:false},update});this.visible.observe(element);this.nearby!.observe(element);
  return()=>{this.visible?.unobserve(element);this.nearby?.unobserve(element);this.listeners.delete(element);if(!this.listeners.size)this.dispose();};
 }
 private set(element:Element,key:keyof Visibility,value:boolean){const item=this.listeners.get(element);if(!item||item.state[key]===value)return;item.state={...item.state,[key]:value};item.update(item.state);}
 dispose(){this.visible?.disconnect();this.nearby?.disconnect();this.visible=this.nearby=undefined;this.listeners.clear();}
}
