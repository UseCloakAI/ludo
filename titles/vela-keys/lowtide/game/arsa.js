// One Rust controller per active Pulse slot. No Wasm calls for passive
// bodies, locomotion clips, swimming or the authored return to standing.
const url = new URL("../vendor/arsa/vela_arsa.wasm?v=dev", import.meta.url);
let module;
const pool = [];
export const arsaStats = { ready: false, ticks: 0, hits: 0, failures: 0 };

function fallback(error) {
  module = null;
  arsaStats.ready = false;
  arsaStats.failures++;
  console.warn("ARSA unavailable, continuing with Pulse", error);
}

export async function loadArsa(bytes) {
  if (!bytes) {
    const response = await fetch(url);
    if (!response.ok) throw Error("ARSA HTTP " + response.status);
    bytes = await response.arrayBuffer();
  }
  module = await WebAssembly.compile(bytes);
  arsaStats.ready = true;
}
if (typeof document !== "undefined" && url.protocol !== "file:") loadArsa().catch(fallback);

function claim(c) {
  let slot = pool.find(s => !s.owner.deref()?.on);
  if (!slot) {
    slot = { api: new WebAssembly.Instance(module).exports };
    pool.push(slot);
  }
  slot.phase = 0;
  slot.owner = new WeakRef(c);
  slot.ptr = slot.api.reset();
  slot.io = new Float32Array(slot.api.memory.buffer, slot.ptr, 57 * 3);
  c.arsa = slot;
  return slot;
}

const bones = { pelvis:0, chest:2, neck:3, head:4, armL:5, armR:8, legL:11, legR:14 };
export function arsaHit(r, zone, force) {
  r.arsaBone = bones[zone] ?? 2;
  r.arsaSeverity = Math.min(1, force / 12);
}

export function arsaStep(r, dt) {
  const c = r.ctl;
  if (!module || !c.on || !c.alive || r.wet >= 4 || c.state === "rise" || c.state === "stood") return;
  try {
    const slot = c.arsa || claim(c);
    // Sample at 30 Hz, hold the motor command over three 90 Hz solves.
    // Impacts interrupt the hold so a new wound reacts immediately.
    if (slot.phase === 0 || r.arsaSeverity || r.arsaShock) {
      const io = slot.io;
      for (let i = 0, j = 0; i < 19; i++, j += 3) {
        const p = r.p[i], o = r.o[i];
        io[j] = p.x; io[j+1] = p.y-r.gY; io[j+2] = p.z;
        io[j+57] = o.x; io[j+58] = o.y-r.gY; io[j+59] = o.z;
      }
      slot.api.tick(dt, dt * (slot.phase || 3), r.arsaBone || 0, r.arsaSeverity || 0, +!!r.arsaShock);
      r.arsaShock = false;
      if (r.arsaSeverity) arsaStats.hits++;
      r.arsaSeverity = 0;
      arsaStats.ticks++;
      if (io.buffer !== slot.api.memory.buffer)
        slot.io = new Float32Array(slot.api.memory.buffer, slot.ptr, 171);
      slot.phase = 0;
    }
    slot.phase = (slot.phase + 1) % 3;
    const out = slot.io;
    // Blend motor forces before host joint limits and world contacts.
    const gain = c.tone * (c.state === "ground" ? .04 : .22);
    for (let i = 0, j = 114; i < 19; i++, j += 3) {
      if (r.gone[i]) continue;
      const p = r.p[i], k = gain * r.im[i];
      if (!Number.isFinite(out[j]+out[j+1]+out[j+2])) throw Error("Invalid ARSA torque");
      p.x += out[j]*k; p.y += out[j+1]*k; p.z += out[j+2]*k;
    }
  } catch (error) { fallback(error); }
}
