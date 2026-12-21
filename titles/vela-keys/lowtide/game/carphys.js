// Vehicle dynamics are shared with standalone LGE games.
export * from "../lge/vehicle.js?v=dev";
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/* ---------------- collisions ----------------
   A car's outline: a box (half width hw, half length hl) about its centre. */
const corners = (c, out) => {
  const S = c.S, sn = Math.sin(c.a), cs = Math.cos(c.a), hw = S.hw, hl = S.hl;
  out.length = 0;
  for (const [lx, lz] of [[hw, hl], [-hw, hl], [-hw, -hl], [hw, -hl]]) out.push([c.x + lx * cs + lz * sn, c.z - lx * sn + lz * cs]);
  return out;
};
// corners as flat [x0, z0, x1, z1, ...] (no garbage: this runs for every pair of nearby boxes, every substep)
const _A = new Float64Array(8), _B = new Float64Array(8), _AX = new Float64Array(8), SX = [1, -1, -1, 1], SZ = [1, 1, -1, -1];
// separating axes between two turned boxes: { n: [x, z] from b toward a, depth, p: [x, z] contact } or null
export function boxBox(ax, az, aa, ahw, ahl, bx, bz, ba, bhw, bhl) {
  const A = boxPts(ax, az, aa, ahw, ahl, _A), B = boxPts(bx, bz, ba, bhw, bhl, _B), X = _AX;
  const sa = Math.sin(aa), ca = Math.cos(aa), sb = Math.sin(ba), cb = Math.cos(ba);
  X[0] = ca; X[1] = -sa; X[2] = sa; X[3] = ca; X[4] = cb; X[5] = -sb; X[6] = sb; X[7] = cb;
  let best = Infinity, n0 = 0, n1 = 0, plane = 0;
  for (let k = 0; k < 8; k += 2) {
    const nx = X[k], nz = X[k + 1];
    let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
    for (let i = 0; i < 8; i += 2) {
      const d = A[i] * nx + A[i + 1] * nz; if (d < a0) a0 = d; if (d > a1) a1 = d;
      const e = B[i] * nx + B[i + 1] * nz; if (e < b0) b0 = e; if (e > b1) b1 = e;
    }
    const o = Math.min(a1 - b0, b1 - a0); if (o <= 0) return null;
    if (o < best) {
      best = o;
      const s = (ax - bx) * nx + (az - bz) * nz >= 0 ? 1 : -1;
      n0 = nx * s; n1 = nz * s;
      // Separation depth includes the distance out of a containing box.
      // Slice inside the actual overlap so both footprints cross the plane.
      plane = s * (Math.max(a0, b0) + Math.min(a1, b1)) * .5;
    }
  }
  let left=-Infinity, right=Infinity;
  for (let box=0;box<2;box++) {
    const pts=box ? B : A;
    let lo=Infinity, hi=-Infinity;
    for (let i=0;i<8;i+=2) {
      const j=(i+2)&7, x=pts[i], z=pts[i+1];
      const d=x*n0+z*n1-plane, e=pts[j]*n0+pts[j+1]*n1-plane;
      // A zero-thickness wall or sub-precision overlap can lie on the plane.
      if (d === 0) {
        const along = x*n1-z*n0;
        lo = Math.min(lo, along); hi = Math.max(hi, along);
      }
      if ((d<0)===(e<0)) continue;
      const t=d/(d-e);
      const along=(x+(pts[j]-x)*t)*n1-(z+(pts[j+1]-z)*t)*n0;
      lo=Math.min(lo,along); hi=Math.max(hi,along);
    }
    left=Math.max(left,lo); right=Math.min(right,hi);
  }
  // A grazing touch (overlap near zero) can miss every edge in floating point: no span, so the
  // midpoint was NaN and the NaN spread through both cars, the player and the camera. Use the
  // deepest corner of a instead, as a point contact.
  if (!(left<=right) || !Number.isFinite(left+right)) {
    let k=0, m=Infinity; for (let i=0;i<8;i+=2) { const d=A[i]*n0+A[i+1]*n1; if (d<m) { m=d; k=i; } }
    return { n:[n0,n1], depth:best, p:[A[k],A[k+1]], width:0 };
  }
  const mid=(left+right)*.5;
  if (!Number.isFinite(mid) || !Number.isFinite(plane)) return null;
  return { n:[n0,n1], depth:best, p:[plane*n0+mid*n1,plane*n1-mid*n0], width:Math.max(0,right-left) };
}
function boxPts(x, z, a, hw, hl, out) { const sn = Math.sin(a), cs = Math.cos(a); for (let i = 0; i < 4; i++) { const lx = SX[i] * hw, lz = SZ[i] * hl; out[i * 2] = x + lx * cs + lz * sn; out[i * 2 + 1] = z - lx * sn + lz * cs; } return out; }
// a circle (a post) against a car: { n (from the post toward the car), depth, p } or null
export function circleBox(c, x, z, r) {
  const S = c.S, sn = Math.sin(c.a), cs = Math.cos(c.a), dx = x - c.x, dz = z - c.z, lx = dx * cs - dz * sn, lz = dx * sn + dz * cs;
  const qx = clamp(lx, -S.hw, S.hw), qz = clamp(lz, -S.hl, S.hl); let ex = lx - qx, ez = lz - qz, d = Math.hypot(ex, ez);
  let nlx, nlz, depth;
  if (d > 1e-6) { if (d >= r) return null; nlx = -ex / d; nlz = -ez / d; depth = r - d; }
  else { const px = S.hw - Math.abs(lx), pz = S.hl - Math.abs(lz); if (px < pz) { nlx = lx >= 0 ? -1 : 1; nlz = 0; depth = px + r; } else { nlx = 0; nlz = lz >= 0 ? -1 : 1; depth = pz + r; } }
  // back to the world (the normal points from the post into the car)
  const n = [nlx * cs + nlz * sn, -nlx * sn + nlz * cs], p = [c.x + qx * cs + qz * sn, c.z - qx * sn + qz * cs];
  return { n, depth, p, width: Math.min(2*r, 2*Math.sqrt(2*r*depth)) };
}
// a grid box (straight or turned) against a car, as two boxes
export function gridBox(c, o) {
  const S = c.S;
  if (o.ob) return boxBox(c.x, c.z, c.a, S.hw, S.hl, o.cx, o.cz, Math.atan2(-o.sn, o.cs), o.hx, o.hz);
  return boxBox(c.x, c.z, c.a, S.hw, S.hl, (o.x0 + o.x1) / 2, (o.z0 + o.z1) / 2, 0, (o.x1 - o.x0) / 2, (o.z1 - o.z0) / 2);
}

/* an impulse between car a and b (b null: the world) at contact p along n (pointing toward a).
   Returns the closing speed. e: restitution, f: friction (scrape) */
export function impulse(a, b, n, p, e = 0.18, f = 0.35, width, result) {
  const [nx, nz] = n, rax = p[0] - a.x, raz = p[1] - a.z;
  // velocity of the contact point on each body: v + w x r (w about y: (w*rz, -w*rx))
  let vax = a.vx + a.om * raz, vaz = a.vz - a.om * rax, vbx = 0, vbz = 0, rbx = 0, rbz = 0;
  if (b) { rbx = p[0] - b.x; rbz = p[1] - b.z; vbx = b.vx + b.om * rbz; vbz = b.vz - b.om * rbx; }
  const rvx = vax - vbx, rvz = vaz - vbz, vn = rvx * nx + rvz * nz;
  if (vn >= 0) return 0;
  // Plastic crushing absorbs rebound as closing speed increases. Retain
  // the original response for low-speed nudges and narrow grazing hits.
  if (width!=null) e*=1-(b ? .25 : .63)*clamp((-vn-7)/10,0,1)*clamp(width/.65,.45,1);
  const ia = 1 / a.S.mass, Ia = 1 / a.S.Iz, ib = b ? 1 / b.S.mass : 0, Ib = b ? 1 / b.S.Iz : 0;
  // r x n (scalar, about y, with this frame's sign): rz*nx - rx*nz
  const ran = raz * nx - rax * nz, rbn = rbz * nx - rbx * nz;
  const k = ia + ran * ran * Ia + ib + rbn * rbn * Ib, j = -(1 + e) * vn / k;
  apply(a, j * nx, j * nz, raz, rax, ia, Ia, 1);
  if (b) apply(b, j * nx, j * nz, rbz, rbx, ib, Ib, -1);
  // friction along the contact
  const tx = -nz, tz = nx, rat = raz * tx - rax * tz, rbt = rbz * tx - rbx * tz;
  // Evaluate slip *after* the off-centre normal impulse changed yaw.
  const vt=rvx*tx+rvz*tz+j*(ran*rat*Ia+rbn*rbt*Ib);
  const kt = ia + rat * rat * Ia + ib + rbt * rbt * Ib; let jt = -vt / kt; jt = clamp(jt, -f * j, f * j);
  apply(a, jt * tx, jt * tz, raz, rax, ia, Ia, 1);
  if (b) apply(b, jt * tx, jt * tz, rbz, rbx, ib, Ib, -1);
  if (result) {
    result.jx=j*nx+jt*tx; result.jz=j*nz+jt*tz;
    result.ta=ran*j+rat*jt; result.tb=rbn*j+rbt*jt;
  }
  if (width!=null && -vn>3) {
    // Split the energy lost along the normal by inverse mass. Off-centre
    // hits already spent some of their momentum spinning the vehicles.
    const loss=.5*j*(-vn)*(1-e)/(ia+ib);
    crash(a,n,j*ia,p,width,b,loss*ia*ia);
    if (b) crash(b,n,-j*ib,p,width,a,loss*ib*ib);
  }
  return -vn;
}
function apply(c, jx, jz, rz, rx, im, Ii, s) { c.vx += s * jx * im; c.vz += s * jz * im; c.om += s * (rz * jx - rx * jz) * Ii; }

/* a kinematic car (traffic on rails): moved by its speed and steering on the bicycle model, with its
   velocity and yaw rate kept up to date so it can be handed to the full model at any moment */
export function kin(c, h) {
  const S = c.S, L = S.L, w = c.speed / L * Math.tan(c.steer || 0), u0 = c._u ?? c.speed;
  c.a += w * h; const sn = Math.sin(c.a), cs = Math.cos(c.a);
  c.vx = sn * c.speed; c.vz = cs * c.speed; c.om = w;
  c.x += c.vx * h; c.z += c.vz * h;
  c.axF += ((c.speed - u0) / Math.max(h, 1e-4) - c.axF) * Math.min(1, h * 6); c.ayF += (c.speed * w - c.ayF) * Math.min(1, h * 6); c.ayS = c.ayF;
  c._u = c.speed; c.wheelRot += c.speed / S.R * h;
}

// Specific roll inertia of the body about the longitudinal axis.
const rollInertia=(S,roof)=>(4*S.hw*S.hw+roof*roof)/12;

// dv is the signed change of normal velocity. Only engaged metal can
// transmit a lifting torque. A scraped corner primarily yaws the car.
export function crash(c,n,dv,p,width=2,other=null,loss=.5*dv*dv) {
  if (!c.S || c.airT>0 || c.flip || c.wet || Math.abs(dv)<2) return;
  const S=c.S, cs=Math.cos(c.a), sn=Math.sin(c.a);
  const lateral=(n[0]*cs-n[1]*sn)*dv, axial=(n[0]*sn+n[1]*cs)*dv;
  const roof=c.m?.cab?.roof || 1.5, I=rollInertia(S,roof);
  const engaged=clamp(width/(1.3*S.hw),.12,1);
  const z=p ? (p[0]-c.x)*sn+(p[1]-c.z)*cs : 0;
  const nearAxle=clamp(1-Math.abs(Math.abs(z)-S.L*.5)/.65,0,1);
  // A higher chassis can ride over a low nose. Equal-height bumpers
  // absorb longitudinal hits without pitching the cars into the air.
  const rise=other ? S.h-other.S.h+(c.y||0)-(other.y||0) : 0;
  const override=clamp((rise-.09)*2.5,0,.7);
  // A flat barrier contacts the whole flank. It has less leverage
  // beneath the sill than another vehicle's nose.
  const leverage=other || !p ? 1 : .38;
  const trip=Math.max(0,Math.abs(lateral)-6.5)*engaged*leverage*(1+.22*nearAxle);
  const climb=Math.max(0,Math.abs(axial)-9)*engaged*override;
  const roll=-Math.sign(lateral)*trip*S.h/(I+.25*S.track*S.track);
  const lift=trip*.315+climb*.42;
  const pitch=-Math.sign(z)*climb*S.hl/((4*S.hl*S.hl+roof*roof)/12)*.21;
  c.rv=clamp((c.rv||0)-lateral*.08,-2,2);
  c.pv=clamp((c.pv||0)-axial*.065,-1.8,1.8);
  if (lift<.65) return;
  const energy=.5*(lift*lift+I*roll*roll+pitch*pitch*(4*S.hl*S.hl+roof*roof)/12);
  const scale=Math.min(1,Math.sqrt(.32*loss/energy),6/lift,9/Math.max(.01,Math.abs(roll)));
  c.vy=lift*scale;
  c.flipV=roll*scale;
  c.airPitchV=clamp(pitch*scale,-.65,.65);
  c.airT=.001;
  c.tip=c.tipV=0;
}

// A grounded car rocks around the supporting tyre, sill or roof edge.
// Differentiate the height of its centre of mass to get gravity torque.
// At a change of support the collision dissipates angular momentum.
export function tumble(c,h,land) {
  if (c.righting) return;
  if (c.airPitchV) {
    if (c.airT>0) c.pitch=clamp(c.pitch+c.airPitchV*h,-.34,.34);
    else { c.pv+=c.airPitchV; c.airPitchV=0; }
  }
  if (!c.flipV && !c.flip) return;
  let a=c.flip || 0, w=c.flipV || 0;
  const q=Math.PI/2;
  if (c.airT>0) {
    w*=1-.08*h;
  } else {
    if (land>0) w*=.72;
    const S=c.S, roof=c.m?.cab?.roof || 1.5;
    const co=Math.cos(a), si=Math.sin(a), reach=co>0 ? S.h : roof-S.h;
    const edge=S.hw*co*Math.sign(si)-reach*si*Math.sign(co);
    w-=h*(9.81*edge/(rollInertia(S,roof)+reach*reach+S.hw*S.hw)+.84*w);
    const support=Math.round(a/q)*q;
    if ((a-support)*(a+w*h-support)<0) {
      const remaining=h-(support-a)/w;
      a=support;
      h=remaining;
      w*=.46;
    }
    if (Math.abs(w)<.27 && Math.abs(a-support)<.01) {
      c.flip=support || 0; c.flipV=0; return;
    }
  }
  a+=w*h;
  c.flip=a>Math.PI ? a-2*Math.PI : a< -Math.PI ? a+2*Math.PI : a;
  c.flipV=w;
}
