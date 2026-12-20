/* Springs for Encore's moving surfaces (the sidebar, the now playing page), after Apple's motion:
   no bounce by default, and interruptible. A new target keeps the current velocity, so a tap mid-flight
   turns the motion around smoothly instead of restarting it. `response` is roughly the settle time in seconds,
   `damping` 1 = no overshoot. With Reduce Motion on, values jump straight to their target. */
const reduce = matchMedia('(prefers-reduced-motion: reduce)');
const STEP = 1 / 240;

export class Spring {
  constructor({ value = 0, response = 0.45, damping = 1, onUpdate = () => {}, onRest = () => {} } = {}) {
    this.value = value;
    this.target = value;
    this.velocity = 0;
    this.response = response;
    this.damping = damping;
    this.onUpdate = onUpdate;
    this.onRest = onRest;
    this.raf = 0;
    this.last = 0;
    this._tick = this._tick.bind(this);
  }

  get moving() { return this.raf !== 0; }

  /* Head for `target`. Options change the feel for this move only. */
  set(target, { response, damping, velocity } = {}) {
    this.target = target;
    if (response) this.response = response;
    if (damping) this.damping = damping;
    if (velocity !== undefined) this.velocity = velocity;
    if (reduce.matches) return this.jump(target);
    if (!this.raf) {
      this.last = performance.now();
      this.raf = requestAnimationFrame(this._tick);
    }
  }

  /* Go there now, with no motion (also used while a finger drags). */
  jump(value) {
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.value = this.target = value;
    this.velocity = 0;
    this.onUpdate(value);
    this.onRest(value);
  }

  /* Sit at `value` with no motion and no rest call (a finger is holding it). The next set() moves on from here. */
  hold(value) {
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.value = this.target = value;
    this.velocity = 0;
    this.onUpdate(value);
  }

  _tick(now) {
    const dt = Math.min((now - this.last) / 1000, 1 / 20);
    this.last = now;
    const k = (2 * Math.PI / this.response) ** 2;
    const c = 4 * Math.PI * this.damping / this.response;
    for (let t = 0; t < dt; t += STEP) {
      const h = Math.min(STEP, dt - t);
      this.velocity += (k * (this.target - this.value) - c * this.velocity) * h;
      this.value += this.velocity * h;
    }
    if (Math.abs(this.target - this.value) < 0.0006 && Math.abs(this.velocity) < 0.01) {
      this.value = this.target;
      this.velocity = 0;
      this.raf = 0;
      this.onUpdate(this.value);
      this.onRest(this.value);
      return;
    }
    this.onUpdate(this.value);
    this.raf = requestAnimationFrame(this._tick);
  }
}
