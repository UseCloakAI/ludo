/* The DualSense's extras over WebHID (Chrome and Edge), for Ludo's controller setup: pairing, the light bar,
   the player light, rumble left and right, and adaptive trigger resistance. The game does the full HD haptics
   itself once the pad is paired: the browser remembers the pairing for this site, so the game opens the same pad
   by itself. Ludo closes it again when setup ends so the game can have it.
   Report layout as in the game's js/pad.js (USB report 0x02, Bluetooth report 0x31 with a CRC-32). */
const FILTERS = [{ vendorId: 0x054c, productId: 0x0ce6 }, { vendorId: 0x054c, productId: 0x0df2 }];
const isDS = (d) => d.vendorId === 0x054c && (d.productId === 0x0ce6 || d.productId === 0x0df2);
export const supported = !!navigator.hid && window.isSecureContext;

export async function paired() {
  if (!supported) return null;
  try { return (await navigator.hid.getDevices()).find(isDS) || null; } catch (e) { return null; }
}
// Must run inside a click or a real key press (WebHID's rule). Resolves to the device, or null if none was picked.
export async function pair() {
  const l = await navigator.hid.requestDevice({ filters: FILTERS });
  return l[0] || null;
}

const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function putCrc(id, d) {
  let c = 0xFFFFFFFF; c = CRC[(c ^ 0xA2) & 255] ^ (c >>> 8); c = CRC[(c ^ id) & 255] ^ (c >>> 8);
  const n = d.length - 4; for (let i = 0; i < n; i++) c = CRC[(c ^ d[i]) & 255] ^ (c >>> 8);
  c = (c ^ 0xFFFFFFFF) >>> 0; d[n] = c & 255; d[n + 1] = (c >>> 8) & 255; d[n + 2] = (c >>> 16) & 255; d[n + 3] = (c >>> 24) & 255;
}
const has = (dev, id) => dev.collections.some((c) => (c.outputReports || []).some((r) => r.reportId === id));
function reportLen(dev, id, dflt) {
  let n = 0;
  dev.collections.forEach((c) => (c.outputReports || []).forEach((r) => { if (r.reportId === id) (r.items || []).forEach((it) => { n += (it.reportSize || 0) * (it.reportCount || 0); }); }));
  return n ? Math.ceil(n / 8) : dflt;
}
// trigger effects: off, or constant resistance from a point in the pull (0..1) with a strength (0..1)
const OFF = [0x05];
const resist = (from, str) => [0x01, Math.round(from * 255), Math.round(str * 255)];

// Opens the pad and returns a small controller. `onButtons(set)` gets the pressed buttons (standard numbering)
// from the pad's own reports, for systems that stop feeding the Gamepad API while the pad is open (ChromeOS).
export async function open(dev, onButtons) {
  if (!dev.opened) await dev.open();
  const bt = has(dev, 0x31), usbLen = reportLen(dev, 0x02, 62);
  const s = { light: [124, 92, 255], leds: 0x04, motors: [0, 0], l: OFF, r: OFF, first: true, seq: 0 };
  const input = (e) => {
    const d = e.data, o = e.reportId === 0x31 ? 1 : e.reportId === 0x01 ? 0 : -1; if (o < 0 || d.byteLength < o + 10) return;
    const b0 = d.getUint8(o + 7), b1 = d.getUint8(o + 8), b2 = d.getUint8(o + 9), hat = b0 & 15, set = new Set();
    [b0 & 0x20, b0 & 0x40, b0 & 0x10, b0 & 0x80, b1 & 1, b1 & 2, d.getUint8(o + 4) > 128, d.getUint8(o + 5) > 128, b1 & 0x10, b1 & 0x20, b1 & 0x40, b1 & 0x80,
      hat === 7 || hat === 0 || hat === 1, hat >= 3 && hat <= 5, hat >= 5 && hat <= 7, hat >= 1 && hat <= 3, b2 & 1, b2 & 2].forEach((on, i) => on && set.add(i));
    const ly = (d.getUint8(o + 1) - 127.5) / 127.5, lx = (d.getUint8(o) - 127.5) / 127.5;
    if (ly < -0.6) set.add(12); if (ly > 0.6) set.add(13); if (lx < -0.6) set.add(14); if (lx > 0.6) set.add(15);
    onButtons && onButtons(set, { l2: d.getUint8(o + 4) / 255, r2: d.getUint8(o + 5) / 255 });
  };
  dev.addEventListener('inputreport', input);
  if (bt) await dev.receiveFeatureReport(0x05).catch(() => {});   // wakes a Bluetooth pad into its full reports
  let busy = false, again = false;
  async function send() {
    if (busy) { again = true; return; }
    busy = true;
    const c = new Uint8Array(47);
    c[0] = 0x03 | 0x0C; c[1] = 0x04 | 0x10;                 // rumble emulation, both triggers; light bar, player light
    c[2] = s.motors[1]; c[3] = s.motors[0];
    c.set(s.r, 10); c.set(s.l, 21);
    c[38] = 0x04 | (s.first ? 0x02 : 0); c[41] = s.first ? 0x02 : 0;
    c[43] = s.leds | 0x20; c.set(s.light, 44);
    try {
      if (bt) { const d = new Uint8Array(77); d[0] = (s.seq & 15) << 4; d[1] = 0x10; d.set(c, 2); putCrc(0x31, d); s.seq++; await dev.sendReport(0x31, d); }
      else { const u = new Uint8Array(usbLen); u.set(c, 0); await dev.sendReport(0x02, u); }
      s.first = false;
    } catch (e) { console.warn('Ludo: DualSense report', e); }
    busy = false;
    if (again) { again = false; send(); }
  }
  const api = {
    bt,
    light(r, g, b) { s.light = [r, g, b]; send(); },
    leds(n) { s.leds = n; send(); },
    rumble(big, small, ms) { s.motors = [big, small]; send(); clearTimeout(api._t); api._t = setTimeout(() => { s.motors = [0, 0]; send(); }, ms); },
    triggers(on) { s.l = on ? resist(0.15, 0.7) : OFF; s.r = on ? resist(0.15, 0.7) : OFF; send(); },
    // two quick pulses, one side then the other (the big motor is on the left grip, the small one on the right)
    async pulses() {
      api.rumble(200, 0, 260); await new Promise((r) => setTimeout(r, 420));
      api.rumble(0, 255, 260); await new Promise((r) => setTimeout(r, 420));
      api.rumble(160, 200, 180);
    },
    // leave it as the game expects to find it, and let go of it
    async close() {
      clearTimeout(api._t); s.motors = [0, 0]; s.l = s.r = OFF; s.light = [25, 195, 177]; s.leds = 0;
      await send(); await new Promise((r) => setTimeout(r, 60));
      dev.removeEventListener('inputreport', input);
      try { await dev.close(); } catch (e) {}
    },
  };
  send();
  return api;
}
