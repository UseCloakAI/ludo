/* The wanted level, top right: the stars, and under them a symbol for each lead that ties you to the crime.

   The stars say where the police are with you (evidence.js starState):
     hollow  reported, but nobody can describe you       chase  solid white: they have eyes on you
     lost    flashing: they had, a moment ago            hunt   red: out of sight, and what they know still fits you
     clear   hollow red: out of sight, and nothing on file fits you any more
   The symbols are the leads that fit you right now. A new one drops in with a ring of red round it. One you've broken
   goes dark, gets a line through it, then leaves, and the others close up. When the case ends they all just fade.

   Everything is built once. After that a change is a class or a custom property, and CSS moves it with transform and
   opacity, so it costs nothing between changes. */
import { LEADS, WEAPON } from "./evidence.js?v=dev";

const STAR = "M12 1.9l3.05 6.55 7.1.86-5.24 4.9 1.37 7.05L12 17.8l-6.28 3.46 1.37-7.05-5.24-4.9 7.1-.86z";
const ICON = {
  face: `<circle cx="12" cy="7.6" r="4.2"/><path d="M3.6 21c.6-5 4-7.6 8.4-7.6s7.8 2.6 8.4 7.6z"/>`,
  clothes: `<path class="ln" d="M9.6 6.3a2.5 2.5 0 1 1 3.7 2.2c-.8.45-1.3.9-1.3 1.9v.5l8.4 5.2c1.3.8.8 2.4-.7 2.4H4.3c-1.5 0-2-1.6-.7-2.4l8.4-5.2"/>`,
  car: `<path fill-rule="evenodd" d="M7 4.6h10c.8 0 1.4.4 1.7 1.2l1.5 4.3c1 .4 1.6 1.3 1.6 2.4v4.7c0 .5-.4.9-.9.9h-.7v1.1c0 .6-.4 1-1 1h-1.3c-.6 0-1-.4-1-1v-1.1H7.1v1.1c0 .6-.4 1-1 1H4.8c-.6 0-1-.4-1-1v-1.1h-.7c-.5 0-.9-.4-.9-.9v-4.7c0-1.1.6-2 1.6-2.4l1.5-4.3C5.6 5 6.2 4.6 7 4.6zM7.5 6.6 6.3 10h11.4l-1.2-3.4zM6.2 12.4a1.45 1.45 0 1 0 0 2.9 1.45 1.45 0 0 0 0-2.9zM17.8 12.4a1.45 1.45 0 1 0 0 2.9 1.45 1.45 0 0 0 0-2.9z"/>`,
  camera: `<path d="M2 7.5l13.5-3.6 1.6 6L3.6 13.5z"/><path d="M17.4 8.4l4.2-1.6v5.6l-4-.6z"/><path d="M8.2 12.6l1 3.6H5.6v3.4H4v-5z"/>`
};
const SAYS = { hollow: "reported, no description", chase: "they can see you", lost: "they just lost sight of you", hunt: "searching for you", clear: "nothing they know fits you" };
const NAMES = { face: "your face", clothes: "your clothes", car: "your car", weapon: "your weapon", camera: "camera footage" };
const CUT = 780, OUT = 260;   // ms: how long a broken lead stays up crossed out, and how long it takes to go

export class WantedHud {
  constructor(root) {
    this.root = root; this.starsEl = root.querySelector(".stars"); this.leadsEl = root.querySelector(".leads"); this.box = root.querySelector(".hud-tr");
    this.n = 0; this.order = [];
    if (this.starsEl) {
      const one = (i) => `<svg viewBox="-1.5 -1.5 27 27" style="--i:${i}" aria-hidden="true"><path class="edge" d="${STAR}"/><path class="fill" d="${STAR}"/><path class="rim" d="${STAR}"/></svg>`;
      this.starsEl.innerHTML = [0, 1, 2, 3, 4, 5].map(one).join("");
      this.starsEl.setAttribute("role", "img");
      this.stars = [...this.starsEl.children]; this.stars[5].classList.add("six");
    }
    if (this.leadsEl) {
      this.leadsEl.setAttribute("role", "img");
      this.leadsEl.innerHTML = LEADS.map(([, k]) => `<span class="lead" data-k="${k}"><i><svg viewBox="0 0 24 24" aria-hidden="true">${ICON[k] || ""}</svg><svg class="cut" viewBox="0 0 24 24" aria-hidden="true"><path pathLength="1" d="M4.2 19.8 19.8 4.2"/><path pathLength="1" d="M4.2 19.8 19.8 4.2"/></svg></i></span>`).join("");
      this.badge = {};
      for (const [bit, k] of LEADS) this.badge[k] = { k, bit, el: this.leadsEl.querySelector(`[data-k="${k}"]`), on: false, timer: 0 };
    }
    this.level(0);
  }

  // how many stars. A sixth place only exists once you've earned it: nothing hints at it before
  level(n) {
    const was = this.n; this.n = n;
    if (!this.stars) return;
    this.stars.forEach((s, i) => {
      s.classList.toggle("on", i < n);
      if (i < n && i >= was) { s.classList.remove("new"); void s.getBoundingClientRect(); s.classList.add("new"); s.style.setProperty("--k", i - was); }
      else if (i >= n) s.classList.remove("new");
    });
    this.starsEl.classList.toggle("up", n > 0); this.starsEl.classList.toggle("max", n >= 6);
    this.say();
  }
  // "" | hollow | chase | lost | hunt | clear. The last look stays on while the row fades out
  state(s) {
    this.st = s;
    if (this.stars && s) this.starsEl.dataset.s = s;
    this.say();
  }
  say() {
    if (!this.starsEl) return;
    this.starsEl.setAttribute("aria-label", this.n ? this.n + (this.n > 1 ? " stars" : " star") + (this.st ? ", " + SAYS[this.st] : "") : "");
  }

  // the leads that fit you now. over: the case is done, so they fade rather than get crossed out
  leads(bits, over = false, weapon = "") {
    if (!this.badge) return;
    if (bits & WEAPON) this.arm(weapon);
    let k = 0;
    for (const [bit, name] of LEADS) {
      const b = this.badge[name], want = !!(bits & bit);
      if (want === b.on) continue;
      b.on = want;
      if (want) this.show(b, k++); else this.drop(b, over);
    }
    this.place();
    this.leadsEl.setAttribute("aria-label", bits ? "They have " + LEADS.filter(([bit]) => bits & bit).map(([, n]) => NAMES[n]).join(", ") : "");
  }
  show(b, wait = 0) {
    clearTimeout(b.timer); b.timer = 0;
    const c = b.el.classList;
    c.remove("cut", "out");
    if (this.order.includes(b)) { c.add("on"); return; }   // it was on its way out: back it comes, where it was
    this.order.push(b);
    b.el.style.setProperty("--x", this.order.length - 1); b.el.style.setProperty("--d", wait * 90 + "ms");
    c.add("still"); c.remove("on"); void b.el.offsetWidth; c.remove("still"); c.add("on");
  }
  drop(b, over) {
    clearTimeout(b.timer);
    const c = b.el.classList, gone = () => { b.timer = 0; c.remove("on", "cut", "out"); this.order = this.order.filter((q) => q !== b); this.place(); };
    const leave = () => { c.add("out"); b.timer = setTimeout(gone, OUT); };
    if (over) { leave(); return; }
    c.add("cut"); b.timer = setTimeout(leave, CUT);
  }
  // each one's place along the row, first in nearest the edge; the cash and the weapon step down while there are any
  place() {
    this.order.forEach((b, i) => b.el.style.setProperty("--x", i));
    this.box?.classList.toggle("has-leads", this.order.length > 0);
  }
  // the weapon they're looking for, drawn as the weapon you've got out
  arm(id) {
    if (!id || id === this.armed) return;
    const from = this.root.querySelector(".weapon .i-" + id), to = this.badge.weapon.el.querySelector("svg");
    if (!from || !to) return;
    this.armed = id; to.innerHTML = from.innerHTML; to.setAttribute("viewBox", from.getAttribute("viewBox"));
    to.classList.toggle("long", id !== "pistol");
  }
}
