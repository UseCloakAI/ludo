// Keep fractional deadlines across refreshes (e.g. 45 FPS on a 60 Hz display).
export class FramePacer {
  reset() { this.next = 0; }
  due(now, limit) {
    if (!limit) { this.reset(); return true; }
    const period = 1000 / limit;
    if (!this.next || limit !== this.limit || now >= this.next + period) {
      this.limit = limit;
      this.next = now + period;
      return true;
    }
    if (now + 0.25 < this.next) return false;
    this.next += period;
    return true;
  }
}
