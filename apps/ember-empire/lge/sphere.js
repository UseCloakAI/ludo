// Ember & Empire's addition to its LGE copy: physics on a round planet.
// Gravity points at the planet's centre and the ground is a height function over directions, so bodies fall,
// land, slide and rest anywhere on the sphere. Same style as physics.js: plain objects, no allocation per step.

const EPS = 1e-9;

export class SphereWorld {
  // groundAt(nx, ny, nz) -> distance from the centre to the surface along that unit direction (land or sea level)
  constructor({ groundAt, gravity = 9.8, friction = 6 } = {}) {
    if (typeof groundAt !== "function") throw new TypeError("groundAt(nx, ny, nz) is required");
    this.groundAt = groundAt;
    this.gravity = gravity;
    this.friction = friction;
    this.bodies = [];
  }

  add({ x = 0, y = 0, z = 0, vx = 0, vy = 0, vz = 0, radius = 0.5, mass = 1, bounce = 0.2, drag = 0.02 } = {}) {
    if (!(radius > 0) || !(mass > 0)) throw new RangeError("radius and mass must be positive");
    const b = { x, y, z, vx, vy, vz, px: x, py: y, pz: z, radius, mass, bounce: Math.max(0, Math.min(1, bounce)), drag, grounded: false, walking: false, altitude: Infinity };
    this.bodies.push(b);
    return b;
  }

  remove(body) {
    const i = this.bodies.indexOf(body);
    if (i >= 0) this.bodies.splice(i, 1);
  }

  step(dt) {
    if (!(dt > 0)) return;
    const g = this.gravity;
    for (const b of this.bodies) {
      b.px = b.x; b.py = b.y; b.pz = b.z;
      const r = Math.hypot(b.x, b.y, b.z) || EPS, ux = b.x / r, uy = b.y / r, uz = b.z / r;
      // gravity toward the centre, then drag
      b.vx -= ux * g * dt; b.vy -= uy * g * dt; b.vz -= uz * g * dt;
      const k = Math.max(0, 1 - b.drag * dt);
      b.vx *= k; b.vy *= k; b.vz *= k;
      b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
      this.#ground(b, dt);
    }
    this.#pairs();
  }

  #ground(b, dt) {
    const r = Math.hypot(b.x, b.y, b.z) || EPS, ux = b.x / r, uy = b.y / r, uz = b.z / r;
    const floor = this.groundAt(ux, uy, uz) + b.radius;
    b.altitude = r - floor;
    if (r >= floor) { b.grounded = false; return; }
    b.x = ux * floor; b.y = uy * floor; b.z = uz * floor;
    const vn = b.vx * ux + b.vy * uy + b.vz * uz;
    if (vn < 0) {
      const out = -vn * b.bounce < 0.5 ? 0 : -vn * b.bounce;   // small bounces settle
      b.vx += ux * (out - vn); b.vy += uy * (out - vn); b.vz += uz * (out - vn);
    }
    // friction on the sliding part
    const f = b.walking ? 1 : Math.max(0, 1 - this.friction * dt);
    const n2 = b.vx * ux + b.vy * uy + b.vz * uz;
    const tx = b.vx - ux * n2, ty = b.vy - uy * n2, tz = b.vz - uz * n2;
    b.vx = ux * n2 + tx * f; b.vy = uy * n2 + ty * f; b.vz = uz * n2 + tz * f;
    b.grounded = true; b.altitude = 0; b.walking = false;
  }

  #pairs() {
    const list = this.bodies;
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
      const a = list[i], c = list[j];
      const dx = c.x - a.x, dy = c.y - a.y, dz = c.z - a.z, min = a.radius + c.radius;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 >= min * min || d2 < EPS) continue;
      const d = Math.sqrt(d2), nx = dx / d, ny = dy / d, nz = dz / d, push = min - d;
      const wa = c.mass / (a.mass + c.mass), wc = 1 - wa;
      a.x -= nx * push * wa; a.y -= ny * push * wa; a.z -= nz * push * wa;
      c.x += nx * push * wc; c.y += ny * push * wc; c.z += nz * push * wc;
      const rv = (c.vx - a.vx) * nx + (c.vy - a.vy) * ny + (c.vz - a.vz) * nz;
      if (rv < 0) {
        const imp = -(1 + Math.min(a.bounce, c.bounce)) * rv / (1 / a.mass + 1 / c.mass);
        a.vx -= nx * imp / a.mass; a.vy -= ny * imp / a.mass; a.vz -= nz * imp / a.mass;
        c.vx += nx * imp / c.mass; c.vy += ny * imp / c.mass; c.vz += nz * imp / c.mass;
      }
    }
  }
}

// Local frame at a point on the sphere: up (away from the centre), east and north along the surface.
export function surfaceFrame(x, y, z, out = { up: [0, 1, 0], east: [1, 0, 0], north: [0, 0, 1] }) {
  const r = Math.hypot(x, y, z) || EPS, ux = x / r, uy = y / r, uz = z / r;
  let ex = uz, ey = 0, ez = -ux;            // up x worldY, flattened
  let el = Math.hypot(ex, ey, ez);
  if (el < 1e-6) { ex = 1; ey = 0; ez = 0; el = 1; }   // at a pole
  ex /= el; ey /= el; ez /= el;
  out.up[0] = ux; out.up[1] = uy; out.up[2] = uz;
  out.east[0] = ex; out.east[1] = ey; out.east[2] = ez;
  out.north[0] = uy * ez - uz * ey; out.north[1] = uz * ex - ux * ez; out.north[2] = ux * ey - uy * ex;
  return out;
}

// Walk a body along the surface: east / north in metres per second, applied as tangential velocity.
export function walk(body, east, north, frame = surfaceFrame(body.x, body.y, body.z)) {
  const u = frame.up, e = frame.east, n = frame.north;
  const vn = body.vx * u[0] + body.vy * u[1] + body.vz * u[2];
  body.vx = u[0] * vn + e[0] * east + n[0] * north;
  body.vy = u[1] * vn + e[1] * east + n[1] * north;
  body.vz = u[2] * vn + e[2] * east + n[2] * north;
  body.walking = true;   // ground friction skips this step
}
