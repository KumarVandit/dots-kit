/** Small, prop-free idle motions, baked into clips rather than computed by visitors. */
export const IDLE_MOTIONS=['look-around','nod','float','sway','bounce'];
export function idleMotion(id){let hash=2166136261;for(const point of id){hash=Math.imul(hash^point.codePointAt(0),16777619);}return IDLE_MOTIONS[(hash>>>0)%IDLE_MOTIONS.length];}
export function idlePose(id,index,frames){
 const phase=2*Math.PI*index/frames,s=Math.sin(phase),c=Math.cos(phase),motion=idleMotion(id);
 const pose={mode:'orbit',zoom:.5,yaw:0,pitch:0,panX:0,panY:0,roll:0};
 if(motion==='look-around'){pose.yaw=.17*s;pose.pitch=.018*Math.sin(2*phase);}
 if(motion==='nod'){pose.pitch=.085*s;pose.yaw=.035*c;}
 if(motion==='float'){pose.panY=.012*s;pose.zoom=.5*(1+.008*c);pose.yaw=.04*s;}
 if(motion==='sway'){pose.roll=.045*s;pose.yaw=.085*s;}
 if(motion==='bounce'){pose.panY=.016*(1-Math.cos(2*phase))/2;pose.pitch=.035*s;pose.zoom=.5*(1-.006*Math.cos(2*phase));}
 return pose;
}
