/* Getting over things on foot: Space facing a wall, fence, hedge, car-park barrier or crate goes over it instead of
   bouncing off it. Low things are vaulted without breaking stride; higher ones are a jump, a grab, a pull and a leg over.

   planClimb() only looks: from the collision grid and the ground, is there something in front that a person could get
   over, and somewhere to come down? It returns where the hands go and where the feet land. pathAt() is the move itself,
   a function of time alone, so it's the same at any frame rate. Neither knows about three or the page. */
export const LOW = .5, VAULT = 1.22, HIGH = 2.35;
const REACH = 1.05, DEEP = 1.7, R = .32, BODY = 1.7;

const inside = (o, x, z, r) => {
  if (o.r) return Math.hypot(x - o.x, z - o.z) < o.r + r;
  let lx = x, lz = z, x0 = o.x0, x1 = o.x1, z0 = o.z0, z1 = o.z1;
  if (o.ob) { const dx = x - o.cx, dz = z - o.cz; lx = dx * o.cs + dz * o.sn; lz = -dx * o.sn + dz * o.cs; x0 = -o.hx; x1 = o.hx; z0 = -o.hz; z1 = o.hz; }
  const cx = Math.max(x0, Math.min(lx, x1)), cz = Math.max(z0, Math.min(lz, z1));
  return Math.hypot(lx - cx, lz - cz) < r;
};

export function planClimb(world, pos, yaw) {
  const fx = Math.sin(yaw), fz = Math.cos(yaw), y = pos.y, mx = pos.x + fx * 1.6, mz = pos.z + fz * 1.6, near = [];
  if (!world.grid.forEachNear) return null;   // nothing solid to ask about
  world.grid.forEachNear(mx - 2.6, mz - 2.6, mx + 2.6, mz + 2.6, (o) => { if (o.h > y + LOW - .1 && (o.y0 ?? -20) < y + HIGH + BODY) near.push(o); });
  let front = 0, back = 0, top = -1e9;
  for (let d = .1; d <= REACH + DEEP + .1; d += .1) {
    const x = pos.x + fx * d, z = pos.z + fz * d; let hit = false;
    for (const o of near) if (inside(o, x, z, .06)) { if ((o.y0 ?? -20) > y + .9) return null; hit = true; top = Math.max(top, o.h); }   // an overhang: not a wall to climb
    if (hit) { if (!front) { if (d > REACH) return null; front = d; } back = d; }
    else if (front && d > back + 2 * R + .1) break;
  }
  if (!front) return null;
  const rise = top - y;
  if (rise < LOW || rise > HIGH || back - front > DEEP) return null;
  // room for the body all the way across, and clear ground to come down on
  const reach = back + R + .14, clear = (d, base) => { const x = pos.x + fx * d, z = pos.z + fz * d; return !near.some((o) => o.h > base + .06 && (o.y0 ?? -20) < base + BODY && inside(o, x, z, R * .9)); };
  for (let d = Math.max(.05, front - R); d <= reach; d += .12) if (!clear(d, top)) return null;
  // on top, when the top is a floor in its own right; otherwise down the far side
  const on = back - front > .8 && world.heightAt(pos.x + fx * (front + .55), pos.z + fz * (front + .55)), stand = on !== false && Math.abs(on - top) < .12;
  const d = stand ? front + .55 : reach, x = pos.x + fx * d, z = pos.z + fz * d, ground = stand ? on : world.heightAt(x, z);
  if (ground > top + .1 || ground < y - 4.5 || !clear(d, ground)) return null;
  const water = world.waterAt?.(x, z); if (water && water.y - water.bed > .9) return null;
  return { kind: rise <= VAULT ? "vault" : "climb", rise, top, yaw, front, back, dist: d, ground,
    from: { x: pos.x, y, z: pos.z }, to: { x, y: ground, z }, grab: { x: pos.x + fx * (front + .06), y: top, z: pos.z + fz * (front + .06) } };
}

const ss = (a, b, x) => { x = Math.max(0, Math.min(1, (x - a) / (b - a))); return x * x * (3 - 2 * x); };
export const climbTime = (c, speed = 0) => c.kind === "vault" ? .74 - .16 * Math.min(1, speed / 6) + .12 * (c.rise - LOW) : Math.max(1.02 + .2 * (c.rise - VAULT), .95 * Math.sqrt(Math.max(0, c.top - c.ground)));
/* where the feet are at u (0..1), how far the hands have taken hold, and how far the legs are tucked */
export function pathAt(c, u, out = {}) {
  // up to the wall, across once the feet are high enough, down once they're past the far edge
  const high = c.kind === "climb", near = Math.max(0, c.front - R - .04) / c.dist, u0 = high ? .46 : .3, u1 = high ? .86 : .9, over = high ? .6 : .42;
  const s = u < u0 ? near * (high ? ss(0, .2, u) : u / u0) : near + (1 - near) * Math.min(1, (u - u0) / (u1 - u0));
  const past = Math.max(over, u0 + (u1 - u0) * Math.min(.9, (c.back / c.dist - near) / (1 - near))), crest = c.top + (high ? .04 : .1);
  const up = high ? .3 * ss(0, .24, u) + .7 * ss(.26, over, u) : ss(0, over, u), fall = Math.max(0, (u - past) / (1 - past));
  out.x = c.from.x + (c.to.x - c.from.x) * s; out.z = c.from.z + (c.to.z - c.from.z) * s;
  out.y = u < past ? c.from.y + (crest - c.from.y) * up : crest + (c.to.y - crest) * fall * fall;
  out.hands = ss(high ? .06 : .04, high ? .2 : .26, u) * (1 - ss(high ? .66 : .55, high ? .82 : .78, u));
  out.tuck = ss(high ? .28 : .1, over, u) * (1 - ss(past, .95, u));
  return out;
}
