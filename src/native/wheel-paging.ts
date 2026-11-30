import { dragPageStep } from './pager-motion.js';

/** Consume every wheel delta; a quiet period ends a session instead of locking it. */
export class WheelPaging {
  private session?: { start: number; page: number; at: number; velocity: number };
  get active() { return this.session !== undefined; }
  clear() { this.session = undefined; }
  move(position: number, delta: number, at: number, width: number) {
    this.session ??= { start: position, page: Math.round(position / Math.max(1,width)), at: at-16, velocity: 0 };
    this.session.velocity = delta / Math.max(1,at-this.session.at);
    this.session.at = at;
    return position+delta;
  }
  finish(position: number, width: number) {
    const session=this.session;this.clear();
    if(!session||width<=0)return;
    const nearest=Math.round(position/width);
    const step=dragPageStep(session.start-position,0,-session.velocity,width);
    const projection=Math.max(-width*.2,Math.min(width*.2,session.velocity*50));
    const page=nearest===session.page&&step!==0 ? session.page+step : Math.round((position+projection)/width);
    return { page, velocity: session.velocity*1000 };
  }
}
