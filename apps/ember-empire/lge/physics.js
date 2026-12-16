import { CollisionGrid } from "./grid.js?v=dev";

// Ground-plane dynamics. Velocities use world units per second, angles use radians.
export class World {
  constructor({ cell = 16, gravityX = 0, gravityZ = 0 } = {}) {
    this.grid = new CollisionGrid(cell);
    this.bodies = new Set();
    this.gravityX = gravityX;
    this.gravityZ = gravityZ;
  }

  add({ x = 0, z = 0, vx = 0, vz = 0, radius = 1, mass = 1, bounce = 0, drag = 0 } = {}) {
    if (![x,z,vx,vz,radius,mass,bounce,drag].every(Number.isFinite) ||
        radius <= 0 || mass <= 0 || bounce < 0 || bounce > 1 || drag < 0)
      throw new RangeError("Invalid body parameters");
    const body = { x, z, vx, vz, radius, mass, bounce, drag };
    this.bodies.add(body);
    return body;
  }

  remove(body) { return this.bodies.delete(body); }

  step(dt) {
    if (!(dt > 0 && Number.isFinite(dt))) throw new RangeError("Invalid physics step");
    for (const b of this.bodies) {
      const decay = Math.exp(-b.drag * dt);
      b.vx = (b.vx + this.gravityX * dt) * decay;
      b.vz = (b.vz + this.gravityZ * dt) * decay;
      b.x += b.vx * dt;
      b.z += b.vz * dt;
    }
    // Small dynamic sets use pairwise contacts. Static scenery uses the spatial grid.
    for (const a of this.bodies) {
      for (const b of this.bodies) {
        if (a === b) break;
        resolvePair(a, b);
      }
    }
    for (const b of this.bodies) this.resolveStatic(b);
  }

  // Vehicles integrate their own position, so run only the wall response.
  resolveStatic(b) {
    const x = b.x, z = b.z;
    this.grid.resolve(b, b.radius);
    const dx = b.x - x, dz = b.z - z;
    if (!dx && !dz) return;
    const impulse = (1 + b.bounce) * Math.min(0, b.vx * dx + b.vz * dz) / (dx*dx + dz*dz);
    b.vx -= impulse * dx;
    b.vz -= impulse * dz;
  }
}

function resolvePair(a, b) {
  const dx = b.x - a.x, dz = b.z - a.z, r = a.radius + b.radius;
  if (dx*dx + dz*dz >= r*r) return;
  const d = Math.hypot(dx, dz), nx = d ? dx/d : 1, nz = d ? dz/d : 0;
  const wa = 1/a.mass, wb = 1/b.mass;
  const shift = (r - d) / (wa + wb);
  a.x -= nx * shift * wa; a.z -= nz * shift * wa;
  b.x += nx * shift * wb; b.z += nz * shift * wb;
  const speed = (b.vx-a.vx)*nx + (b.vz-a.vz)*nz;
  if (speed >= 0) return;
  const impulse = -(1 + Math.min(a.bounce,b.bounce)) * speed / (wa + wb);
  a.vx -= nx * impulse * wa; a.vz -= nz * impulse * wa;
  b.vx += nx * impulse * wb; b.vz += nz * impulse * wb;
}

// Arcade driving with separate longitudinal and lateral grip. Heading zero points along +x.
export function drive(body, throttle, steer, dt, { power = 16, grip = 9, turn = 2.6 } = {}) {
  const angle = body.heading ?? 0;
  const speed = body.vx * Math.cos(angle) + body.vz * Math.sin(angle);
  body.heading = angle + steer * turn * Math.tanh(speed / 5) * dt;
  const x = Math.cos(body.heading), z = Math.sin(body.heading);
  const slip = (body.vz*x - body.vx*z) * (1 - Math.exp(-grip * dt));
  body.vx += throttle * power * dt * x + slip * z;
  body.vz += throttle * power * dt * z - slip * x;
}
