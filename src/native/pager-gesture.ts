import {dragPageStep} from './pager-motion.js';

/** Separate gesture intent from tap eligibility, even before a swipe locks. */
export class PagerGesture {
  axis:'pending'|'horizontal'|'vertical'='pending';
  dragged=false;
  cancelled=false;
  dx=0;
  dy=0;
  constructor(private readonly x:number,private readonly y:number){}

  move(x:number,y:number){
    this.dx=x-this.x;this.dy=y-this.y;
    const horizontal=Math.abs(this.dx),vertical=Math.abs(this.dy);
    if(Math.max(horizontal,vertical)>7)this.dragged=true;
    if(this.axis!=='pending'||!this.dragged)return;
    // Give vertical scrolling priority; ambiguous diagonals stay unclaimed.
    if(vertical>=horizontal)this.axis='vertical';
    else if(horizontal>vertical*1.2)this.axis='horizontal';
  }
  cancel(){this.cancelled=true;}
  get suppressClick(){return this.dragged||this.cancelled;}
  pageStep(width:number,velocity:number){
    return this.cancelled||this.axis!=='horizontal'?0:dragPageStep(this.dx,this.dy,velocity,width);
  }
}
