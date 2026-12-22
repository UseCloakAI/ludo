// Local +Z points at the nose. Targets are scored in car space, so walking
// up to the back seat never accidentally starts the driver's entry sequence.
export function nearestPanel(c, p, limit) {
  const {m} = c, {cab} = m;
  const dx = p.x-c.x, dz = p.z-c.z, sn = Math.sin(c.a), cs = Math.cos(c.a);
  const x = dx*cs-dz*sn, z = dx*sn+dz*cs, side = x<0 ? -1 : 1;
  if (Math.abs((c.y||0)-p.y)>1.25) return null;
  let best = null;
  const offer = (key, label, u, v, y, range) => {
    const distance = Math.hypot(x-u,z-v);
    if (distance >= range || distance >= limit) return;
    limit = distance;
    best = {c,key,label,distance,x:c.x+u*cs+v*sn,z:c.z-u*sn+v*cs,y:(c.y||0)+y};
  };
  const moving = c.ai || c.occ || Math.abs(c.speed||0)>.6 || Math.hypot(c.vx||0,c.vz||0)>.6;
  if (side>0 || !moving || c.by) {
    offer(side>0?"door":"door2",side>0?"driver door":"passenger door",side*m.W/2,cab.zB+.18,cab.belt-.12,side>0?2.3:1.55);
  }
  if (!moving) {
    if (m.doors===4) {
      const rear = cab.zB2 ?? Math.max(cab.zr+.14,m.axle[1]+.12);
      offer(side>0?"rear":"rear2","rear door",side*m.W/2,rear+.17,cab.belt-.12,1.55);
    }
    offer("hood","hood",0,m.L/2,m.body.nose.top,1.65);
    offer("trunk",m.bed?"tailgate":m.cargo||cab.hatch?"liftgate":"trunk",0,-m.L/2,m.body.tail.top,1.65);
  }
  return best;
}

export function setPanel(c,key,open) {
  c.panels ||= {};
  const panel = c.panels[key] ||= {phase:0,value:0};
  panel.open = open;
  panel.hold = 0;
  return panel;
}

export function advancePanels(c,dt,latched) {
  const panels = c.panels;
  if (!panels) return;
  let active = false;
  for (const key in panels) {
    const state = panels[key];
    if (c.hidden || c.wreck || Math.abs(c.speed||0)>2 || Math.hypot(c.vx,c.vz)>2) state.open=false;
    if (state.hold && (state.hold-=dt)<=0) { state.hold=0; state.open=false; }
    const duration = key==="hood" || key==="trunk" ? .78 : .52;
    state.phase = Math.max(0,Math.min(1,state.phase + dt*(state.open?1:-1.35)/duration));
    const u = state.phase;
    state.value = u*u*(3-2*u);
    if (key==="door" || key==="door2") c[key]=state.value;
    if (!u && !state.open) {
      delete panels[key];
      latched?.(key);
    } else active = true;
  }
  if (!active) c.panels=null;
}

// Use measured forward speed loss, not impact audio intensity or closing speed.
// A stationary car struck head-on and a fast sideswipe don't qualify.
export function windshieldLaunch(before,after,alignment,flip) {
  const loss = before-after;
  if (before<21 || loss<18 || alignment<.67 || Math.abs(flip||0)>.55) return 0;
  return Math.min(20,Math.min(before,loss)*.62);
}
