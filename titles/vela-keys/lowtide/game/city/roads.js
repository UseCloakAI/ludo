/* Vela Keys' streets (expanded ~860 m x 896 m island).
   An authored network of named roads that curve with the coast, climb Bellwether
   Bluff, wrap the carved Marina Basin, thread through Midtown alleys, and connect
   directly onto the Mainland Viaduct Bridge.
   From the network: sampled centrelines, road and sidewalk ribbons, rounded kerb
   corners and turning circles, zebra crossings, a 1 m mask of road and pavement,
   and connected pedestrian lanes. */
import * as THREE from "three";

// the promenade: where the city stops and Tideline Beach starts
export const promenade = (x) => 302 + 8 * Math.sin(x * 0.0075 + 0.5) + 3 * Math.sin(x * 0.021 + 1.7);
export const PROMENADE_GLSL = "float promenade(float x){return 302.+8.*sin(x*.0075+.5)+3.*sin(x*.021+1.7);}";
export const SIDEWALK = 3, KERB = 0.12;

/* ---------- the network, authored ---------- */
function author() {
  const N = {}, E = [];
  const node = (id, x, z) => (N[id] = { id, x, z, ends: [] });
  const road = (a, b, w, name, via = [], kind = "street") => E.push({ a, b, w: kind === "street" ? w + 2 : w, name, via, kind });
  const zT = (x) => promenade(x) - 10;
  const along = (x0, x1, f, step = 34) => {
    const v = [];
    const n = Math.max(1, Math.round(Math.abs(x1 - x0) / step));
    for (let i = 1; i < n; i++) { const x = x0 + (x1 - x0) * i / n; v.push([x, f(x)]); }
    return v;
  };

  // Tideline Avenue along the south coast (stops at Marina Basin west lip, resumes east of Marina)
  for (const [id, x] of [["TW", -270], ["T1", -175], ["TM", -40], ["T2", 42], ["T3", 162]]) node(id, x, zT(x));
  node("PW", -390, zT(-390));
  road("PW", "TW", 11, "Tideline Avenue", along(-390, -270, zT), "avenue");
  road("TW", "T1", 14, "Tideline Avenue", along(-270, -175, zT), "avenue");
  road("T1", "TM", 14, "Tideline Avenue", along(-175, -40, zT), "avenue");
  road("TM", "T2", 14, "Tideline Avenue", along(-40, 42, zT), "avenue");
  road("T2", "T3", 14, "Tideline Avenue", along(42, 162, zT), "avenue");

  // Marina Quay Drive wrapping the carved southeast Marina Basin (x in [188..342], z in [205..promenade])
  node("MQ1", 168, 190);
  node("MQ2", 268, 186);
  node("MQ3", 365, 192);
  node("TE", 368, zT(368));
  road("T3", "MQ1", 10, "Marina Quay Drive", [[166, 240]]);
  road("MQ1", "MQ2", 10, "Marina Quay Drive", [[218, 184]]);
  road("MQ2", "MQ3", 10, "Marina Quay Drive", [[318, 186]]);
  road("MQ3", "TE", 10, "Marina Quay Drive", [[368, 240]]);

  // Harbor Road up the west port side + deep container quays
  node("H1", -276, 140);
  node("H2", -268, 12);
  node("H3", -272, -130);
  node("H4", -284, -330);
  road("TW", "H1", 12, "Harbor Road", [[-282, 215]], "avenue");
  road("H1", "H2", 12, "Harbor Road", [[-264, 75]], "avenue");
  road("H2", "H3", 12, "Harbor Road", [[-278, -60]], "avenue");
  road("H3", "H4", 12, "Harbor Road", [[-270, -230]], "avenue");
  node("Q1", -395, 14);
  node("Q2", -395, -126);
  node("Q3", -395, -245);
  road("H2", "Q1", 10, "Quay Road", [[-332, 6]], "port");
  road("H3", "Q2", 10, "Dock Street", [[-334, -134]], "port");
  road("Q2", "Q3", 10, "Freighter Slip", [[-396, -185]], "port");
  road("H4", "Q3", 10, "North Wharf", [[-342, -290]], "port");

  // North Shore Drive & East Shore Road closing the expanded island ring
  node("N1", -155, -352);
  node("N2", 10, -360);
  node("N3", 165, -352);
  node("NE", 348, -330);
  road("H4", "N1", 10, "North Shore Drive", [[-220, -346]]);
  road("N1", "N2", 10, "North Shore Drive", [[-72, -360]]);
  road("N2", "N3", 10, "North Shore Drive", [[88, -360]]);
  road("N3", "NE", 10, "North Shore Drive", [[260, -346]]);

  node("E1", 374, -150);  // Causeway / Mainland Viaduct Bridge junction
  node("E2", 378, 35);
  node("EO", 383, -62);   // where Overlook Way comes up from the bluff
  road("NE", "E1", 11, "East Shore Road", [[368, -245]]);
  road("E1", "EO", 11, "East Shore Road", [[381, -106]]);
  road("EO", "E2", 11, "East Shore Road", [[384, -14]]);
  road("E2", "MQ3", 10, "East Shore Road", [[376, 118]]);

  // Palm Square: central roundabout with five spokes
  const C = [10, 14], RR = 24;
  const atR = (deg) => [C[0] + RR * Math.cos(deg * Math.PI / 180), C[1] + RR * Math.sin(deg * Math.PI / 180)];
  const ring = [["PN", -90], ["PNE", -36], ["PS", 90], ["PSW", 140], ["PWs", 180]];
  for (const [id, a] of ring) node(id, ...atR(a));
  for (let i = 0; i < ring.length; i++) {
    const [a, da] = ring[i], [b, dbRaw] = ring[(i + 1) % ring.length], db = dbRaw <= da ? dbRaw + 360 : dbRaw, via = [];
    for (let d = da + 12; d < db - 6; d += 12) via.push(atR(d));
    road(a, b, 10, "Palm Square", via, "ring");
  }

  // Downtown: skewed urban grid north of Palm Square
  const DC = [10, -210], ang = -0.11;
  const G = (u, v) => [DC[0] + u * Math.cos(ang) - v * Math.sin(ang), DC[1] + u * Math.sin(ang) + v * Math.cos(ang)];
  for (const u of [-145, 0, 145]) for (const v of [-76, 48]) node(`G${u}_${v}`, ...G(u, v));
  road("PN", "G0_48", 14, "Ashby Boulevard", [[12, -78]], "avenue");
  road("G0_48", "G0_-76", 14, "Ashby Boulevard", [], "avenue");
  road("G0_-76", "N2", 14, "Ashby Boulevard", [], "avenue");
  // Tin Alley meets both streets square, as proper T-junctions (it used to run along Exchange and dead-end on Commission)
  node("AL1", ...G(-74, 48)); node("AL2", ...G(-74, -76));
  for (const v of [-76, 48]) {
    const al = v < 0 ? "AL2" : "AL1", nm = v < 0 ? "Commission Street" : "Exchange Street";
    road(`G-145_${v}`, al, 12, nm); road(al, `G0_${v}`, 12, nm);
    road(`G0_${v}`, `G145_${v}`, 12, nm);
  }
  road("G-145_48", "G-145_-76", 11, "Lighthouse Street");
  road("G145_48", "G145_-76", 11, "Bay Street");
  road("G-145_-76", "N1", 10, "Lighthouse Street");
  road("G145_-76", "N3", 10, "Bay Street");
  road("G-145_48", "H3", 11, "Exchange Street", [[-205, -142]]);

  // Downtown service alley: a straight cut-through between Exchange & Commission
  road("AL1", "AL2", 6, "Tin Alley", [], "port");

  // Causeway Road cutting east from Palm Square straight to the Mainland Viaduct Bridge
  node("CX", 195, -96);
  road("PNE", "CX", 14, "Causeway Road", [[105, -52]], "avenue");
  node("CB", 248, -114);
  road("CX", "CB", 14, "Causeway Road", [[220, -105]], "avenue");
  road("CB", "E1", 14, "Causeway Road", [[310, -133]], "avenue");
  // short approach east of the East Shore junction; the viaduct deck (world.js BRIDGE.x0) starts at its end
  node("BR", 398, -150); N.BR.open = true;
  road("E1", "BR", 14, "Causeway Road", [], "avenue");
  road("G145_48", "CX", 11, "Bay Street", [[175, -134]]);

  // Midtown West: Salt Street, Seagrape Lane, Coral Way, Mercado Street, Gull Street + Back Alley
  node("S1", -135, 6);
  node("SL", -95, 148);
  node("M1", -178, 128);
  road("PWs", "S1", 11, "Salt Street", [[-62, 10]]);
  road("S1", "H2", 11, "Salt Street", [[-202, 8]]);
  road("PSW", "SL", 9, "Seagrape Lane", [[-42, 82]]);
  road("SL", "T1", 9, "Seagrape Lane", [[-138, 218]]);
  road("H1", "M1", 8, "Coral Way", [[-228, 136]]);
  road("M1", "SL", 8, "Coral Way", [[-135, 134]]);
  road("S1", "G-145_48", 9, "Mercado Street", [[-134, -74]]);
  road("M1", "S1", 8, "Gull Street", [[-160, 68]]);

  // Midtown Back Alley cutting behind Salt Street / Coral Way shops
  node("MAL1", -52, 144);
  road("SL", "MAL1", 6, "Rusted Cut", [], "port");
  road("MAL1", "TM", 6, "Rusted Cut", [[-46, 222]], "port");

  // Pier Street down to Tideline Pier + Bellwether Bluff residential network
  node("P1", 34, 150);
  node("R1", 162, 118);
  node("R2", 174, 12);
  node("R3", 280, -32);   // Bellwether Bluff Summit Overlook (+11m hill)
  node("R4", 272, 72);    // Bluff South Loop
  road("PS", "P1", 10, "Pier Street", [[20, 88]]);
  road("P1", "T2", 10, "Pier Street", [[40, 222]]);
  road("P1", "R1", 9, "Hibiscus Avenue", [[98, 140]]);
  road("R1", "MQ1", 9, "Bellwether Road", [[166, 156]]);
  road("R1", "R2", 9, "Bellwether Road", [[172, 66]]);
  road("R2", "CX", 9, "Bellwether Road", [[184, -44]]);
  road("R2", "R4", 8, "Bluff Crest Drive", [[222, 46]]);
  road("R4", "R3", 8, "Bluff Crest Drive", [[286, 22]]);
  road("R3", "CB", 8, "Bluff Crest Drive", [[262, -72]]);
  road("R3", "EO", 8, "Overlook Way", [[332, -48]]);
  road("R4", "E2", 8, "Heron Court", [[326, 56]]);
  road("R4", "MQ2", 8, "Marina Overlook", [[270, 128]]);

  // A connected waterfront loop with three approaches and a quiet inner street.
  node("NW1", -185, -475);
  node("NW2", 5, -510);
  node("NW3", 208, -481);
  node("NW4", 324, -439);
  node("CW1", -165, -419);
  node("CW2", 8, -433);
  node("CW3", 184, -418);
  road("N1", "CW1", 8, "Juniper Lane");
  road("CW1", "NW1", 8, "Juniper Lane");
  road("N2", "CW2", 10, "Cypress Avenue");
  road("CW2", "NW2", 10, "Cypress Avenue");
  road("N3", "CW3", 8, "Egret Road");
  road("CW3", "NW3", 8, "Egret Road");
  road("CW1", "CW2", 7, "Lantern Street", [[-84,-415]]);
  road("CW2", "CW3", 7, "Lantern Street", [[105,-435]]);
  road("NW1", "NW2", 9, "Soundside Drive", [[-108,-502]]);
  road("NW2", "NW3", 9, "Soundside Drive", [[115,-507]]);
  road("NW3", "NW4", 9, "Soundside Drive", [[272,-469]]);
  road("NW4", "NE", 9, "Soundside Drive", [[347,-388]]);
  return { N, E };
}

/* ---------- geometry helpers ---------- */
const v2 = (x, z) => ({ x, z });
function sample(points, step) {
  const curve = new THREE.CatmullRomCurve3(points.map(([x, z]) => new THREE.Vector3(x, 0, z)), false, "centripetal");
  const n = Math.max(2, Math.ceil(curve.getLength() / step));
  return curve.getSpacedPoints(n).map((p) => v2(p.x, p.z));
}
function cumul(pts) { const c = [0]; for (let i = 1; i < pts.length; i++) c.push(c[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z)); return c; }
export function at(pl, s, out = {}) {
  const { pts, cum } = pl, L = cum[cum.length - 1]; s = Math.max(0, Math.min(L, s));
  let i = 1; while (i < cum.length - 1 && cum[i] < s) i++;
  const a = pts[i - 1], b = pts[i], seg = cum[i] - cum[i - 1] || 1, k = (s - cum[i - 1]) / seg;
  const tx = (b.x - a.x) / seg, tz = (b.z - a.z) / seg;
  out.x = a.x + (b.x - a.x) * k; out.z = a.z + (b.z - a.z) * k;
  out.tx = tx; out.tz = tz; out.nx = -tz; out.nz = tx;
  return out;
}
export function slice(pl, s0, s1, off = 0, step = 3) {
  const out = [], n = Math.max(1, Math.ceil(Math.abs(s1 - s0) / step));
  for (let i = 0; i <= n; i++) { const p = at(pl, s0 + (s1 - s0) * i / n); out.push(v2(p.x + p.nx * off, p.z + p.nz * off)); }
  return { pts: out, cum: cumul(out) };
}
function quadBez(a, c, b, n) { const out = []; for (let i = 0; i <= n; i++) { const t = i / n, u = 1 - t; out.push(v2(u * u * a.x + 2 * u * t * c.x + t * t * b.x, u * u * a.z + 2 * u * t * c.z + t * t * b.z)); } return out; }
function meet(p, d, q, e) {
  const den = d.x * e.z - d.z * e.x; if (Math.abs(den) < 0.15) return null;
  const s = ((q.x - p.x) * e.z - (q.z - p.z) * e.x) / den, u = ((q.x - p.x) * d.z - (q.z - p.z) * d.x) / den;
  return s > 0 && u > 0 && s < 40 && u < 40 ? v2(p.x + d.x * s, p.z + d.z * s) : null;
}

/* ---------- the 1 m mask: 0 ground, 1 pavement, 2 road ---------- */
export class Mask {
  constructor(x0, z0, x1, z1) { this.x0 = x0; this.z0 = z0; this.w = Math.ceil(x1 - x0); this.h = Math.ceil(z1 - z0); this.a = new Uint8Array(this.w * this.h); }
  get(x, z) { const i = Math.floor(x - this.x0), j = Math.floor(z - this.z0); return i < 0 || j < 0 || i >= this.w || j >= this.h ? 0 : this.a[j * this.w + i]; }
  capsule(a, b, r, v, over) {
    const i0 = Math.max(0, Math.floor(Math.min(a.x, b.x) - r - this.x0)), i1 = Math.min(this.w - 1, Math.ceil(Math.max(a.x, b.x) + r - this.x0));
    const j0 = Math.max(0, Math.floor(Math.min(a.z, b.z) - r - this.z0)), j1 = Math.min(this.h - 1, Math.ceil(Math.max(a.z, b.z) + r - this.z0));
    const dx = b.x - a.x, dz = b.z - a.z, L2 = dx * dx + dz * dz || 1;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const x = this.x0 + i + 0.5, z = this.z0 + j + 0.5, t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / L2));
      if ((x - a.x - dx * t) ** 2 + (z - a.z - dz * t) ** 2 <= r * r) { const k = j * this.w + i; if (over || this.a[k] < v) this.a[k] = v; }
    }
  }
  poly(P, v) {
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity; for (const p of P) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); z0 = Math.min(z0, p.z); z1 = Math.max(z1, p.z); }
    for (let j = Math.max(0, Math.floor(z0 - this.z0)); j <= Math.min(this.h - 1, Math.ceil(z1 - this.z0)); j++)
      for (let i = Math.max(0, Math.floor(x0 - this.x0)); i <= Math.min(this.w - 1, Math.ceil(x1 - this.x0)); i++)
        if (inPoly(this.x0 + i + 0.5, this.z0 + j + 0.5, P)) this.a[j * this.w + i] = v;
  }
}
export function inPoly(x, z, P) {
  let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const a = P[i], b = P[j]; if ((a.z > z) !== (b.z > z) && x < (b.x - a.x) * (z - a.z) / (b.z - a.z) + a.x) c = !c; }
  return c;
}

/* ---------- build it ---------- */
export function buildRoads(mask) {
  const { N, E } = author();
  const nodes = Object.values(N);
  for (const e of E) {
    const A = N[e.a], B = N[e.b];
    const pts = sample([[A.x, A.z], ...e.via, [B.x, B.z]], 3);
    e.pl = { pts, cum: cumul(pts) }; e.L = e.pl.cum[e.pl.cum.length - 1];
    A.ends.push({ e, start: true }); B.ends.push({ e, start: false });
  }
  for (const n of nodes) {
    n.deg = n.ends.length;
    const maxR = n.deg > 1 ? Math.min(...n.ends.map((d) => d.e.L)) * 0.35 : 0;
    n.r = n.deg === 1 ? 0 : Math.min(Math.max(...n.ends.map((d) => d.e.w)) / 2 + SIDEWALK + 2, maxR);
    for (const d of n.ends) {
      const p = at(d.e.pl, d.start ? n.r : d.e.L - n.r), sgn = d.start ? 1 : -1;
      d.dir = v2(p.tx * sgn, p.tz * sgn); d.p = v2(p.x, p.z); d.n = v2(-d.dir.z, d.dir.x);
      d.ang = Math.atan2(d.dir.z, d.dir.x);
      d.sCCW = n.r; d.sCW = n.r;
    }
    n.ends.sort((a, b) => a.ang - b.ang);
    if (n.deg > 1) {
      for (let k = 0; k < n.ends.length; k++) {
        const A = n.ends[k], B = n.ends[(k + 1) % n.ends.length];
        const dot = Math.max(-1, Math.min(1, A.dir.x * B.dir.x + A.dir.z * B.dir.z));
        if (dot > -0.82) {
          const th = Math.acos(dot);
          const ra = A.e.w / 2 + SIDEWALK, rb = B.e.w / 2 + SIDEWALK;
          const needA = (rb + ra * dot) / Math.max(0.25, Math.sin(th)) + 0.8;
          const needB = (ra + rb * dot) / Math.max(0.25, Math.sin(th)) + 0.8;
          A.sCCW = Math.max(A.sCCW, Math.min(needA, A.e.L * 0.42));
          B.sCW = Math.max(B.sCW, Math.min(needB, B.e.L * 0.42));
        }
      }
    }
  }
  for (const e of E) {
    const nA = N[e.a], nB = N[e.b];
    const dA = nA.ends.find((d) => d.e === e && d.start), dB = nB.ends.find((d) => d.e === e && !d.start);
    e.s0 = nA.r; e.s1 = e.L - nB.r;
    e.s0P = dA ? dA.sCCW : e.s0; e.s1P = dB ? e.L - dB.sCW : e.s1;
    e.s0M = dA ? dA.sCW : e.s0; e.s1M = dB ? e.L - dB.sCCW : e.s1;
  }

  const corners = [], caps = [];
  for (const e of E) for (let i = 1; i < e.pl.pts.length; i++) mask.capsule(e.pl.pts[i - 1], e.pl.pts[i], e.w / 2 + SIDEWALK, 1);
  for (const e of E) for (let i = 1; i < e.pl.pts.length; i++) mask.capsule(e.pl.pts[i - 1], e.pl.pts[i], e.w / 2, 2, true);
  for (const n of nodes) if (n.deg > 1) mask.capsule(n, n, n.r - 1, 2, true);
  const armFrame = (d, s) => {
    const p = at(d.e.pl, d.start ? s : d.e.L - s), sgn = d.start ? 1 : -1;
    const dir = v2(p.tx * sgn, p.tz * sgn);
    return { p: v2(p.x, p.z), dir, n: v2(-dir.z, dir.x) };
  };
  for (const n of nodes) {
    if (n.deg === 1) {
      if (n.open) continue;   // road runs straight onto the bridge deck: no turning circle
      const d = n.ends[0], w = d.e.w / 2, ring = (r) => { const o = []; for (let k = 0; k <= 10; k++) { const a = Math.PI / 2 + Math.PI * k / 10, c = Math.cos(a), s = Math.sin(a); o.push(v2(n.x + d.n.x * r * s + d.dir.x * r * c, n.z + d.n.z * r * s + d.dir.z * r * c)); } return o; };
      caps.push({ n, inner: ring(w), outer: ring(w + SIDEWALK), w });
      mask.capsule(n, n, w + SIDEWALK, 1); mask.capsule(n, n, w, 2, true);
      continue;
    }
    for (let k = 0; k < n.ends.length; k++) {
      const A = n.ends[k], B = n.ends[(k + 1) % n.ends.length], wa = A.e.w / 2, wb = B.e.w / 2;
      const fA = armFrame(A, A.sCCW), fB = armFrame(B, B.sCW);
      const dot = fA.dir.x * fB.dir.x + fA.dir.z * fB.dir.z;
      const straight = dot < -0.82;
      const curve = (ra, rb) => {
        const a = v2(fA.p.x + fA.n.x * ra, fA.p.z + fA.n.z * ra), b = v2(fB.p.x - fB.n.x * rb, fB.p.z - fB.n.z * rb);
        const mid = v2((a.x + b.x) / 2, (a.z + b.z) / 2);
        if (straight) return quadBez(a, mid, b, 8);
        const m = meet(a, v2(-fA.dir.x, -fA.dir.z), b, v2(-fB.dir.x, -fB.dir.z));
        const maxD = Math.hypot(b.x - a.x, b.z - a.z) * 1.8 + 4;
        const c = m && Math.hypot(m.x - mid.x, m.z - mid.z) < maxD ? m : mid;
        return quadBez(a, c, b, 8);
      };
      const inner = curve(wa, wb);
      let outer = curve(wa + SIDEWALK, wb + SIDEWALK);
      const isFlipped = () => {
        for (let i = 1; i < inner.length; i++) {
          const a = inner[i - 1], b = inner[i], d = outer[i - 1], e = outer[i];
          const cr1 = (b.x - a.x) * (d.z - a.z) - (b.z - a.z) * (d.x - a.x);
          const cr2 = (e.x - d.x) * (b.z - d.z) - (e.z - d.z) * (b.x - d.x);
          if (cr1 * cr2 > 0) return true;
        }
        return false;
      };
      if (isFlipped()) {
        const mx = (outer[0].x + outer[outer.length - 1].x) / 2, mz = (outer[0].z + outer[outer.length - 1].z) / 2;
        const dx = mx - n.x, dz = mz - n.z, dl = Math.hypot(dx, dz) || 1;
        const needR = Math.max(dl, Math.hypot(outer[0].x - n.x, outer[0].z - n.z), Math.hypot(outer[outer.length - 1].x - n.x, outer[outer.length - 1].z - n.z));
        const apex = v2(n.x + dx / dl * needR, n.z + dz / dl * needR);
        outer = inner.map((p, i) => {
          if (i === 0) return outer[0];
          if (i === inner.length - 1) return outer[outer.length - 1];
          const p0 = inner[i - 1], p1 = inner[i + 1], tx = p1.x - p0.x, tz = p1.z - p0.z, tl = Math.hypot(tx, tz) || 1;
          let ox = -tz / tl, oz = tx / tl;
          if (ox * (n.x - p.x) + oz * (n.z - p.z) > 0) { ox = -ox; oz = -oz; }
          const cand = v2(p.x + ox * SIDEWALK, p.z + oz * SIDEWALK);
          return v2(cand.x * 0.5 + apex.x * 0.5, cand.z * 0.5 + apex.z * 0.5);
        });
        if (isFlipped()) outer = inner.map(() => apex);
      }
      corners.push({ n, A, B, inner, outer });
      mask.poly(inner.concat(outer.slice().reverse()), 1);
    }
  }

  /* pedestrian lanes */
  const lanes = [];
  for (const e of E) for (const side of [1, -1]) {
    const s0 = side > 0 ? e.s0P : e.s0M, s1 = side > 0 ? e.s1P : e.s1M;
    if (s1 <= s0 + 0.5) continue;
    const pl = slice(e.pl, s0, s1, side * (e.w / 2 + SIDEWALK / 2));
    lanes.push({ e, side, ...pl, L: pl.cum[pl.cum.length - 1], ends: [null, null] });
  }
  const laneOf = (e, side) => lanes.find((l) => l.e === e && l.side === side);
  for (const n of nodes) {
    n.laneEnds = n.ends.map((d) => {
      const ccw = laneOf(d.e, d.start ? 1 : -1), cw = laneOf(d.e, d.start ? -1 : 1), end = d.start ? 0 : 1;
      return { d, ccw: { lane: ccw, end }, cw: { lane: cw, end } };
    }).filter((le) => le.ccw.lane && le.cw.lane);
    const k = n.laneEnds.length;
    n.laneEnds.forEach((le, i) => {
      const next = n.laneEnds[(i + 1) % k], prev = n.laneEnds[(i - 1 + k) % k];
      le.ccw.corner = next.cw; le.cw.corner = prev.ccw;
      le.ccw.cross = le.cw; le.cw.cross = le.ccw;
      le.ccw.lane.ends[le.ccw.end] = le.ccw; le.cw.lane.ends[le.cw.end] = le.cw;
      le.ccw.arm = le.cw.arm = le.d; le.ccw.node = le.cw.node = n; le.ccw.deadEnd = le.cw.deadEnd = n.deg === 1;
    });
  }
  const zebras = [];
  // crossings on every arm of a real junction; on the roundabout, only across the spokes (never across the ring itself)
  for (const n of nodes) if (n.deg > 2) for (const d of n.ends) if (d.e.kind !== "ring") zebras.push({ x: d.p.x, z: d.p.z, ang: Math.atan2(d.dir.x, d.dir.z), w: d.e.w });
  return { nodes, edges: E, lanes, corners, caps, zebras };
}

export function lanePoint(l, s) { const p = at(l, s); return { x: p.x, z: p.z, tx: p.tx, tz: p.tz, ox: p.nx * l.side, oz: p.nz * l.side }; }
export function laneEndPos(le) { const l = le.lane, p = le.end ? l.pts[l.pts.length - 1] : l.pts[0]; return p; }
export function linkPath(from, to, kind) {
  const a = laneEndPos(from), b = laneEndPos(to), da = from.lane, db = to.lane;
  const ta = at(da, from.end ? da.L : 0), tb = at(db, to.end ? db.L : 0);
  const outA = from.end ? v2(ta.tx, ta.tz) : v2(-ta.tx, -ta.tz), outB = to.end ? v2(tb.tx, tb.tz) : v2(-tb.tx, -tb.tz);
  let pts;
  if (kind === "cross") {
    // over the stripes: where the pavement's end is off to one side of them, walk along to them first
    const d = from.arm, h = d && d.e.w / 2 + 0.7, side = (p) => (p.x - d.p.x) * -d.dir.z + (p.z - d.p.z) * d.dir.x, away = (p) => Math.abs((p.x - d.p.x) * d.dir.x + (p.z - d.p.z) * d.dir.z);
    const kerb = (p) => { const s = Math.sign(side(p)) * h; return v2(d.p.x - d.dir.z * s, d.p.z + d.dir.x * s); };
    pts = d && d.e.kind !== "ring" && from.node.deg > 2 && Math.max(away(a), away(b)) > 0.4 ? [a, kerb(a), kerb(b), b] : [a, b];
  }
  else if (from.deadEnd) {
    const n = from.node, r = Math.hypot(a.x - n.x, a.z - n.z) || 1, a0 = Math.atan2(a.z - n.z, a.x - n.x), a1 = Math.atan2(b.z - n.z, b.x - n.x);
    let da1 = a1 - a0; const back = Math.atan2(outA.z, outA.x), mid = a0 + da1 / 2;
    if (Math.cos(mid - back) < 0) da1 += da1 > 0 ? -2 * Math.PI : 2 * Math.PI;
    pts = []; for (let k = 0; k <= 10; k++) { const t = a0 + da1 * k / 10; pts.push(v2(n.x + Math.cos(t) * r, n.z + Math.sin(t) * r)); }
  } else {
    const c = meet(a, outA, b, outB) || v2((a.x + b.x) / 2, (a.z + b.z) / 2);
    pts = quadBez(a, c, b, 8);
  }
  return { pts, cum: cumul(pts), L: cumul(pts)[pts.length - 1] };
}
export { cumul };
