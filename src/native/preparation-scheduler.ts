/** Keep speculative 3D fitting off the input and page-settling path. */
export class PreparationScheduler {
  private timer?: ReturnType<typeof setTimeout>;
  private category = -1;
  private priority?: string;
  private moving = false;
  private stopped = true;

  constructor(private prepare: (category: number, value?: string) => void, private delay = 350) {}

  request(category: number) {
    if (this.category !== category) { this.stop(); this.priority = undefined; }
    this.category = category;
    this.schedule();
  }

  interaction(moving: boolean) {
    if (this.moving === moving) return;
    this.moving = moving;
    if (moving) this.stop();
    else this.schedule();
  }

  prioritize(category: number, value: string) {
    // Pointer-enter fires as thumbnails move under a stationary cursor too.
    if (this.moving || category !== this.category) return;
    this.priority = value;
    if (!this.timer) { this.stopped = false; this.prepare(category, value); }
  }

  /** Native vertical scrolling does not run through the horizontal pager. */
  defer() { this.stop(); this.schedule(); }

  private stop() {
    clearTimeout(this.timer); this.timer = undefined;
    if (!this.stopped) this.prepare(-1);
    this.stopped = true;
  }

  private schedule() {
    clearTimeout(this.timer); this.timer = undefined;
    if (this.moving || this.category < 0) return;
    this.timer = setTimeout(() => {
      this.timer = undefined; this.stopped = false;
      this.prepare(this.category, this.priority);
    }, this.delay);
  }

  clear() { this.stop(); this.category = -1; this.priority = undefined; this.moving = false; }
}
