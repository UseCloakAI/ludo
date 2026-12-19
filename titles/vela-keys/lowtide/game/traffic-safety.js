// Distances in the driver's path coordinates. The tangent comes from the
// lane at the pedestrian, so the same prediction works around a bend.
export function crossingGap(o, ahead, side, fx, fz, speed, hw, hl) {
  const across = (o.vz || 0)*fx - (o.vx || 0)*fz;
  const along = (o.vx || 0)*fx + (o.vz || 0)*fz;
  const width = hw + o.hw + .27;
  const length = hl + o.hl;
  const gap = ahead - length;
  if (Math.abs(side) <= width) {
    // Never accelerate towards a person already in the lane. A walker
    // moving away across the far edge can clear well before we get there.
    if (side*across > 0 && Math.abs(across) > .35 &&
        (width-Math.abs(side))/Math.abs(across) + .65 < gap/Math.max(2,speed-along)) return Infinity;
    return gap;
  }
  if (side*across >= 0 || Math.abs(across)<.35) return Infinity;
  // Overlap the time the person will occupy the lane with the time from
  // front bumper arrival to rear bumper clearance. Include a reaction margin.
  const enters = (Math.abs(side)-width)/Math.abs(across);
  const closes = Math.max(speed,2.5) - along;
  if (enters > 2.4 || closes <= 0) return Infinity;
  const exits = enters + 2*width/Math.abs(across);
  if (exits+.45 < gap/closes || enters > (ahead+length)/closes+.25) return Infinity;
  return gap + Math.min(0,along)*enters;
}

// Slow parking and reversing manoeuvres share the same bumper clearance
// checks. Include the width swept by a turning rear quarter.
export function maneuverGap(c, obs, reverse, steer) {
  const sign = reverse ? -1 : 1;
  const fx = sign*Math.sin(c.a), fz = sign*Math.cos(c.a);
  const hw = (c.S?.hw ?? .95) + Math.min(.55,Math.abs(steer || 0));
  const hl = c.S?.hl ?? 2.2;
  let nearest = Infinity;
  for (const o of obs) {
    if (o.key === c || Math.abs(c.y-o.y)>2.3) continue;
    const dx=o.x-c.x, dz=o.z-c.z;
    if (Math.abs(dx)>14 || Math.abs(dz)>14) continue;
    const ahead = dx*fx+dz*fz, side=dz*fx-dx*fz;
    if (ahead<=0) continue;
    if (o.foot) {
      nearest = Math.min(nearest,crossingGap(o,ahead,side,fx,fz,Math.abs(c.speed),hw,hl));
      continue;
    }
    const sin = Math.abs(Math.sin(o.a-c.a)), cos = Math.abs(Math.cos(o.a-c.a));
    if (Math.abs(side)>hw+o.hw*cos+o.hl*sin+.18) continue;
    const gap = ahead-hl-o.hl*cos-o.hw*sin;
    nearest=Math.min(nearest,gap);
  }
  return nearest;
}

export function roadGrip(c, wetness) {
  return (1-.22*wetness)*(c.flats ? .55 : 1);
}
