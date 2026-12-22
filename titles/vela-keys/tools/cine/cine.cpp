/* Director Mode's film renderer: traces the light in a scene Director Mode wrote down, one finished frame at a time.

     cine <scene> <out> --view 0 --size 1920x810 --spp 6 --frames 12-90   (more in README.md)

   A frame needs only its own step and the one before it, so a render can stop and carry on anywhere. */
#include <OpenImageDenoise/oidn.h>
#include <chrono>
#include <cstdio>
#include <filesystem>
#include <immintrin.h>
#include <iostream>
#include <map>
#include <omp.h>
#include <zlib.h>
#include "scene.hpp"
namespace fs = std::filesystem;
enum { SOLID = 1, PANE = 2, LIGHTSRC = 4, ALL = 7 };
constexpr float SEA = -.6f;

static std::map<string, float> SET;   // --set name=value
static World W; static Step* S; static Sky* SKY; static RTCScene TOP;
struct Thing { int geo, mat; V col; float lit; const vector<V>* N; const float* P; const M34* m = nullptr; };
// everything small that stands still is laid out as one mesh per sort: rays cross it far quicker than thousands of separate things
struct Bake { vector<float> P; vector<uint32_t> I; vector<std::pair<int, int>> from; int id = -1; };
static Bake bakes[4]; constexpr int BAKED = 4;   // the first four ids
static vector<Thing> things; static vector<Lamp> lamps; static vector<vector<int>> grid; static V gridAt; constexpr int GN = 48; constexpr float GC = 10;
static float WET, NIGHT, EXPO, kSun, kAmb, kLamp, kHead, kBar, kSign, kGlow, kWin, kHaze, kSparks, FARCLIP;

/* ---- shapes ---- */
void World::leaf(const RTCFilterFunctionNArguments* a) {
  auto* g = (Geo*)a->geometryUserPtr; const Mat& m = W.mats[g->mat]; const Tex* t = m.map < 0 ? nullptr : W.texs[m.map].get(); if (!t) return;
  for (unsigned i = 0; i < a->N; i++) {
    if (a->valid[i] != -1) continue; int p = RTCHitN_primID(a->hit, a->N, i); float u = RTCHitN_u(a->hit, a->N, i), v = RTCHitN_v(a->hit, a->N, i); const uint32_t* q = &g->I[p * 3];
    U w = g->T[q[0]] * (1 - u - v) + g->T[q[1]] * u + g->T[q[2]] * v; float o[4]; t->at(0, w, o); if (o[3] < std::max(.3f, m.cut)) a->valid[i] = 0;
  }
}
static void oneSided(const RTCFilterFunctionNArguments* a);
Geo* World::geo(int id, int mat, bool build) {
  auto& s = geos[id]; if (s) return s.get();
  s = std::make_unique<Geo>(); Geo& g = *s; auto b = slurp(dir + "/geo/" + std::to_string(id) + ".bin"); if (b.size() < 7) { std::cerr << "Missing shape " << id << "\n"; exit(2); }
  g.nv = b[0]; g.nt = b[1] / 3; g.mat = mat; const float* f = (const float*)&b[7]; int n = g.nv;
  g.P.assign(f, f + n * 3); g.P.resize(n * 3 + 4); f += n * 3;
  auto v3 = [&](vector<V>& o) { o.resize(n); std::memcpy(o.data(), f, n * 12); f += n * 3; };
  if (b[2]) v3(g.N); if (b[3]) { g.T.resize(n); std::memcpy(g.T.data(), f, n * 8); f += n * 2; } else g.T.assign(n, U());
  if (b[4]) v3(g.C); if (b[5]) { g.paint.assign(f, f + n); f += n; g.glow.assign(f, f + n); f += n; } if (b[6]) { g.bld.assign(f, f + n); f += n; }
  g.I.assign((const uint32_t*)f, (const uint32_t*)f + g.nt * 3);
  const Mat& m = mats[mat];
  if (!build) { weldUp(g); return &g; }
  if (m.kind != FACADE && m.kind != SIGN && m.kind != ROAD && g.nt < 60000) { weldUp(g); smooth(g, g.P.data(), g.N, m.kind == PAINT ? .72f : .76f); g.corner = true; }
  if (m.kind == SIGN && m.emi >= 0) {   // a lit sign lights the street
    const Tex* t = tex(m.emi);
    for (int i = 0; i < g.nt; i++) {
      const uint32_t* q = &g.I[i * 3]; V a = g.p(q[0]), c; for (int k = 0; k < 12; k++) { float r1 = std::sqrt(fract(k * .618f + .3f)), r2 = (k + .5f) / 12, o[4]; U w = g.T[q[0]] * (1 - r1) + g.T[q[1]] * (r1 * (1 - r2)) + g.T[q[2]] * (r1 * r2); t->at(std::min(3, int(t->m.size()) - 1), w, o); c += V(o[0], o[1], o[2]) / 12.f; }
      Lamp L; L.p = a; L.e1 = g.p(q[1]) - a; L.e2 = g.p(q[2]) - a; L.d = norm(cross(L.e1, L.e2)); L.c = c * m.emit; L.type = 4; if (lum(L.c) > .01f && len(cross(L.e1, L.e2)) > .05f) g.lamps.push_back(L);
    }
  }
  g.scene = rtcNewScene(dev); RTCGeometry G = rtcNewGeometry(dev, RTC_GEOMETRY_TYPE_TRIANGLE);
  rtcSetSharedGeometryBuffer(G, RTC_BUFFER_TYPE_VERTEX, 0, RTC_FORMAT_FLOAT3, g.P.data(), 0, 12, n); rtcSetSharedGeometryBuffer(G, RTC_BUFFER_TYPE_INDEX, 0, RTC_FORMAT_UINT3, g.I.data(), 0, 12, g.nt);
  if (m.cut > 0 && m.map >= 0) { rtcSetGeometryUserData(G, &g); rtcSetGeometryIntersectFilterFunction(G, leaf); rtcSetGeometryOccludedFilterFunction(G, leaf); }
  else if (m.kind == SIGN) rtcSetGeometryIntersectFilterFunction(G, oneSided);
  rtcCommitGeometry(G); rtcAttachGeometry(g.scene, G); rtcReleaseGeometry(G); rtcCommitScene(g.scene);
  return &g;
}

static void oneSided(const RTCFilterFunctionNArguments* a);
static void bakedLeaf(const RTCFilterFunctionNArguments* a) {
  auto* b = (Bake*)a->geometryUserPtr;
  for (unsigned i = 0; i < a->N; i++) {
    if (a->valid[i] != -1) continue; auto [t, p] = b->from[RTCHitN_primID(a->hit, a->N, i)]; const Geo& g = *W.geos[things[t].geo]; const Mat& m = W.mats[things[t].mat]; float u = RTCHitN_u(a->hit, a->N, i), v = RTCHitN_v(a->hit, a->N, i); const uint32_t* q = &g.I[p * 3];
    U w = g.T[q[0]] * (1 - u - v) + g.T[q[1]] * u + g.T[q[2]] * v; float o[4]; W.texs[m.map]->at(0, w, o); if (o[3] < std::max(.3f, m.cut)) a->valid[i] = 0;
  }
}

// a sign is painted on one side
static void oneSided(const RTCFilterFunctionNArguments* a) { for (unsigned i = 0; i < a->N; i++) { if (a->valid[i] != -1) continue; V d(RTCRayN_dir_x(a->ray, a->N, i), RTCRayN_dir_y(a->ray, a->N, i), RTCRayN_dir_z(a->ray, a->N, i)), n(RTCHitN_Ng_x(a->hit, a->N, i), RTCHitN_Ng_y(a->hit, a->N, i), RTCHitN_Ng_z(a->hit, a->N, i)); if (dot(d, n) > 0) a->valid[i] = 0; } }

/* ---- chance ---- */
struct Rng { uint32_t px; int s, d = 0; float operator()() { static const float A[8] = {.7548777f, .5698403f, .6180340f, .4142136f, .7320508f, .2360680f, .3166248f, .8729833f}; int k = d++; return fract(h2(int(px), k) + s * A[k & 7] + (k > 7 ? h2(s * 31 + 7, k ^ int(px)) : 0.f)); } };
static V cosine(V n, Rng& r) { V t, b; basis(n, t, b); float u = r(), v = 2 * PI * r(), q = std::sqrt(u); return norm(t * (q * std::cos(v)) + b * (q * std::sin(v)) + n * std::sqrt(1 - u)); }
static V lobe(V n, float rough, Rng& r) { if (rough < .02f) return n; float a = rough * rough, u = std::min(r(), .985f), v = 2 * PI * r(), c = std::sqrt((1 - u) / (1 + (a * a - 1) * u)), q = std::sqrt(std::max(0.f, 1 - c * c)); V t, b; basis(n, t, b); return norm(t * (q * std::cos(v)) + b * (q * std::sin(v)) + n * c); }

/* ---- rays ---- */
struct Hit { bool ok = false; float t = 1e9f; V p, ng, n; int thing = -1, prim = 0; float u, v; bool sea = false; };
static Hit cast(V o, V d, float time, float far, unsigned mask) {
  RTCRayHit q; q.ray = {o.x, o.y, o.z, 0, d.x, d.y, d.z, time, far, mask, 0, 0}; q.hit.geomID = q.hit.instID[0] = RTC_INVALID_GEOMETRY_ID;
  rtcIntersect1(TOP, &q); Hit h; float sea = d.y < -1e-5f && o.y > SEA ? (SEA - o.y) / d.y : 1e9f;
  if (sea < q.ray.tfar && sea < far && (mask & SOLID)) { h.ok = h.sea = true; h.t = sea; h.p = o + d * sea; h.n = h.ng = V(0, 1, 0); return h; }
  if (q.hit.geomID == RTC_INVALID_GEOMETRY_ID) return h;
  bool in = q.hit.instID[0] != RTC_INVALID_GEOMETRY_ID; int id = in ? q.hit.instID[0] : q.hit.geomID; h.ok = true; h.t = q.ray.tfar; h.p = o + d * h.t; const M34* set = nullptr; if (!in && id < BAKED) { auto [t, p] = bakes[id].from[q.hit.primID]; id = t; q.hit.primID = p; set = things[t].m; } h.thing = id; h.prim = q.hit.primID; h.u = q.hit.u; h.v = q.hit.v;
  const Thing& T = things[id]; const Geo& g = *W.geos[T.geo]; const uint32_t* i = &g.I[h.prim * 3]; float a = 1 - h.u - h.v;
  V n = T.N ? (*T.N)[h.prim * 3] * a + (*T.N)[h.prim * 3 + 1] * h.u + (*T.N)[h.prim * 3 + 2] * h.v : g.N.empty() ? V(q.hit.Ng_x, q.hit.Ng_y, q.hit.Ng_z) : g.corner ? g.N[h.prim * 3] * a + g.N[h.prim * 3 + 1] * h.u + g.N[h.prim * 3 + 2] * h.v : g.N[i[0]] * a + g.N[i[1]] * h.u + g.N[i[2]] * h.v;
  V ng(q.hit.Ng_x, q.hit.Ng_y, q.hit.Ng_z);
  if (in) { float m[12]; rtcGetGeometryTransformFromScene(TOP, id, time, RTC_FORMAT_FLOAT3X4_COLUMN_MAJOR, m); M34 M{V(m[0], m[1], m[2]), V(m[3], m[4], m[5]), V(m[6], m[7], m[8]), V(m[9], m[10], m[11])}; float s = dot(cross(M.a, M.b), M.c) < 0 ? -1.f : 1.f; ng = normalBy(M, ng) * s; n = normalBy(M, n) * s; }
  else if (set) { n = normalBy(*set, n) * (dot(cross(set->a, set->b), set->c) < 0 ? -1.f : 1.f); }
  h.ng = norm(ng); if (dot(h.ng, d) > 0) h.ng = -h.ng; h.n = norm(n); if (dot(h.n, h.ng) < 0) h.n = -h.n; if (dot(h.n, d) > -.02f) h.n = norm(h.n - d * (dot(h.n, d) + .03f));
  return h;
}
static bool blocked(V o, V d, float time, float far) { if (far <= 0) return false; RTCRay r{o.x, o.y, o.z, 0, d.x, d.y, d.z, time, far, SOLID, 0, 0}; rtcOccluded1(TOP, &r); return r.tfar < 0; }

/* ---- surfaces ---- */
// a mirror direction off a rough surface: facets as the eye sees them (GGX, visible normals), and how much of the light
// gets out past the neighbouring facets. Without that second part things lose their footing on a wet road
static V glance(V n, V d, V ng, float rough, Rng& r, float& w) {
  w = 1; if (rough < .02f) { V l = reflect(d, n); if (dot(l, ng) < .001f) l = norm(l + ng * (.002f - dot(l, ng))); return l; }
  float a = rough * rough; V t, b; basis(n, t, b); V ve(-dot(d, t), -dot(d, b), std::max(1e-4f, -dot(d, n)));
  V vh = norm(V(a * ve.x, a * ve.y, ve.z)); float q = vh.x * vh.x + vh.y * vh.y; V T1 = q > 0 ? V(-vh.y, vh.x, 0) / std::sqrt(q) : V(1, 0, 0), T2 = cross(vh, T1);
  float R = std::sqrt(std::min(r(), .985f)), ph = 2 * PI * r(), t1 = R * std::cos(ph), t2 = R * std::sin(ph), k = .5f * (1 + vh.z); t2 = (1 - k) * std::sqrt(std::max(0.f, 1 - t1 * t1)) + k * t2;
  V nh = T1 * t1 + T2 * t2 + vh * std::sqrt(std::max(0.f, 1 - t1 * t1 - t2 * t2)); V m = norm(V(a * nh.x, a * nh.y, std::max(1e-5f, nh.z)));
  V l = reflect(d, t * m.x + b * m.y + n * m.z); float lz = dot(l, n); if (lz <= 0 || dot(l, ng) <= 0) { w = 0; return l; }
  w = 2 / (1 + std::sqrt(1 + a * a * (1 / (lz * lz) - 1))); return l;
}
struct Surf { V base{.5f}, emit; float rough = .8f, spec = .04f, coat = 0, coatRough = 0, leafy = 0, metal = 0; V n, cn; bool pane = false, source = false; V tint{1}; };
static float ih(float x, float y) { return fract(std::sin(x * 41.3f + y * 289.1f) * 43758.5453f); }
// what is behind a window: the game's own room, a box with a back wall, furniture and a lamp
static V room(const Mat& m, U uv, V d, V n, float id, bool lit) {
  V up(0, 1, 0), T = norm(cross(up, n)); U f(fract(uv.x * m.cells.x), fract(uv.y * m.cells.y)); V r(dot(d, T) / m.room.x, d.y / m.room.y, std::max(-dot(d, n), 1e-3f) / m.room.z);
  auto far = [](float p, float q) { return std::fabs(q) < 1e-4f ? 1e9f : ((q >= 0 ? 1.f : 0.f) - p) / q; };
  float tx = far(f.x, r.x), ty = far(f.y, r.y), tz = 1 / r.z, t = std::min({tx, ty, tz}); V h(f.x + r.x * t, f.y + r.y * t, r.z * t);
  V wall = mix(V(.32f, .26f, .2f), V(.58f, .52f, .42f), ih(id, 1)); if (ih(id, 2) > .62f) wall *= V(.6f, .74f, .88f); V c;
  if (t == tz && m.cells.y < 1.5f) { V stock(ih(std::floor(h.x * 14), std::floor(h.y * 5) + id), ih(std::floor(h.x * 14) + 3, std::floor(h.y * 5)), ih(std::floor(h.x * 14) + 7, id)); c = fract(h.y * 5) > .22f && h.y < .8f && h.y > .06f && fract(h.x * 14) > .1f ? stock * .8f + V(.1f) : V(.42f, .4f, .37f); }
  else if (t == tz) { c = wall; float fx = .25f + .5f * ih(id, 3); bool sofa = ih(id, 6) < .5f; if (std::fabs(h.x - fx) < (sofa ? .24f : .12f) && h.y < (sofa ? .3f : .62f)) c = V(.16f, .12f, .1f) + V(.12f * ih(id, 9)); if (std::fabs(h.x - 1 + fx) < .1f && std::fabs(h.y - .62f) < .08f) c = V(.68f, .58f, .38f) * ih(id, 5); }
  else if (t == tx) c = wall * .8f; else c = h.y < .5f ? mix(V(.22f, .15f, .1f), V(.18f, .2f, .24f), ih(id, 4)) : V(.55f, .53f, .5f);
  V warm = mix(V(1.02f, .74f, .46f), V(.72f, .86f, 1.f), ih(id, 11) > .72f ? 1.f : 0.f), L = lit ? warm * ((.35f + .75f * ih(id, 17)) * .62f / (.22f + sq(h.x - .5f) * 1.6f + sq(h.z - .5f) + sq(1.05f - h.y))) : V(.015f, .02f, .035f);
  c *= L; if (lit && t == ty && h.y > .9f && std::hypot(h.x - .5f, h.z - .5f) < .1f) c = warm * 5;
  float drape = ih(id, 13); if (m.cells.y > 1.5f && drape > .45f) { float w = .12f + .3f * ih(id, 14); if (f.x < w || f.x > 1 - w) c = mix(c, wall * (lit ? warm * .5f : V(.03f)) * (.7f + .3f * std::sin(f.x * 130)), .85f); }
  return c;
}
static void water(Hit& h, Surf& s, V d, float t0) {
  float far = 1 / (1 + h.t * .02f), T = S->time, x = h.p.x, z = h.p.z; auto H = [&](float a, float b) { return .55f * fbm(a * .16f + T * .11f, b * .22f - T * .16f, 3) + .19f * fbm(a * .9f - T * .35f, b * 1.1f + T * .3f, 3) + .06f * noise(a * 4.1f + T, b * 4.7f - T * 1.2f); };
  float e = .06f + h.t * .002f, k = .55f * std::sqrt(far); V n = norm(V(-(H(x + e, z) - H(x - e, z)) / (2 * e) * k, 1, -(H(x, z + e) - H(x, z - e)) / (2 * e) * k)); if (dot(n, d) > -.02f) n = norm(n - d * (dot(n, d) + .03f));
  s.n = s.cn = n; s.base = V(.006f, .035f, .045f); s.coat = 1; s.coatRough = .05f + .12f * (1 - far); s.rough = .6f; s.spec = 0; (void)t0;
}
static void grit(V p, float scale, float amp, V& n) { float e = .4f; auto q = [&](float a, float b) { return fbm(a * scale, b * scale, 2); }; float x = p.x, z = p.z, k = e / scale; float g = q(x, z); n = norm(n + V(-(q(x + k, z) - g), 0, -(q(x, z + k) - g)) * amp); }
static Surf surface(Hit& h, V d, float cone) {
  Surf s; s.n = s.cn = h.n; if (h.sea) { water(h, s, d, 0); return s; }
  const Thing& T = things[h.thing]; const Geo& g = *W.geos[T.geo]; const Mat& m = W.mats[T.mat]; const uint32_t* i = &g.I[h.prim * 3]; float a = 1 - h.u - h.v; auto W3 = [&](auto& v) { return v[i[0]] * a + v[i[1]] * h.u + v[i[2]] * h.v; };
  U uv = W3(g.T); V vc = g.C.empty() ? V(1) : W3(g.C); float o[4] = {1, 1, 1, 1}, width = 0; const Tex* map = m.map < 0 ? nullptr : W.texs[m.map].get();
  if (map || m.emi >= 0) { V A = g.p(i[0]), e1 = g.p(i[1]) - A, e2 = g.p(i[2]) - A; U u1 = g.T[i[1]] - g.T[i[0]], u2 = g.T[i[2]] - g.T[i[0]]; float area = len(cross(e1, e2)), ua = std::fabs(u1.x * u2.y - u1.y * u2.x); width = h.t * cone / std::sqrt(std::max(.08f, -dot(d, h.n))) * std::sqrt(ua / std::max(area, 1e-9f)); }
  if (map) map->get(uv, width, o); V tex(o[0], o[1], o[2]); s.base = tex * vc * m.col * T.col; V p = h.p; float near = 1 / (1 + sq(h.t / 26)), flat = sat(h.ng.y * 4 - 2.6f);
  switch (m.kind) {
    case PAINT: {
      float paint = g.paint.empty() ? 1 : W3(g.paint), glow = g.glow.empty() ? 0 : W3(g.glow); s.base = tex * vc * (paint > .5f ? T.col : V(1));
      if (glow > .02f) { float top = std::max({s.base.x, s.base.y, s.base.z, .01f}); V hue = s.base * (1 / top); float e = 2 + 4 * (1 - std::min({hue.x, hue.y, hue.z})); s.emit = V(std::pow(hue.x, e), std::pow(hue.y, e), std::pow(hue.z, e)) * (top * glow * kGlow * T.lit);   // a red lamp stays red however bright it is
        s.source = true; s.coat = 1; s.rough = .3f; break; }
      if (paint > .5f) { s.coat = 1; s.coatRough = .02f; s.rough = .34f; s.metal = .55f; s.spec = .04f; s.base = s.base * (s.base * .35f + V(.65f)); }
      else { float l = lum(s.base); s.rough = l > .3f ? .18f : .55f; s.metal = l > .3f ? .8f : 0; s.spec = l > .3f ? .6f : .04f; if (l < .03f) { s.coat = .5f; s.coatRough = .25f; } }
      break; }
    case CARGLASS: s.pane = true; s.coat = 1; s.tint = V(.5f, .56f, .56f); s.base = V(0); break;
    case SHARD: s.coat = 1; s.base = V(.35f, .45f, .45f); s.rough = .2f; break;
    case WHEEL: s.rough = lum(s.base) > .2f ? .25f : .7f; s.metal = lum(s.base) > .2f ? .7f : 0; s.spec = s.metal > 0 ? .5f : .04f; break;
    case ROAD: case WALK: case GROUND: {
      bool road = m.kind == ROAD, grass = s.base.y > s.base.x * 1.12f && !road; float grain = fbm(p.x * 34, p.z * 34, 3), blot = fbm(p.x * .7f, p.z * .7f, 4), worn = fbm(p.x * .13f + 9, p.z * .13f, 3);
      s.base *= (.72f + .62f * mix(.45f, grain, near)) * (.72f + .56f * blot); float fine = 1 / (1 + sq(h.t / 60)); if (road) { s.base *= .8f + .4f * worn; float cx = p.x + 1.3f * fbm(p.x * .9f, p.z * .9f, 3), cz = p.z + 1.3f * fbm(p.x * .9f + 31, p.z * .9f, 3), c1 = std::fabs(noise(cx * .37f, cz * .37f) - .5f), c2 = std::fabs(noise(cx * .8f + 50, cz * .8f) - .5f); float ck = std::max(1 - ramp(.002f, .009f, c1), (1 - ramp(.002f, .012f, c2)) * (worn > .5f ? .7f : 0.f)) * near; s.base *= 1 - .75f * ck; }
      if (flat <= 0) break; float pool = grass ? 0 : ramp(.5f, .57f, fbm(p.x * .23f + 17, p.z * .23f + 9, 3) + .16f * (blot - .47f) + .05f * (grain - .45f)) * flat; float wet = WET * flat * (grass ? .25f : 1);
      s.base *= 1 - .5f * wet; s.rough = .9f; s.spec = .02f; if (wet > .01f) { s.coat = wet * mix(.62f, 1.f, pool); s.coatRough = mix(mix(.2f, .13f, blot), .02f, pool); V n(0, 1, 0); if (!road) n = h.n; grit(p, 15, .16f * fine * (1 - pool), n); grit(p, 42, .12f * near * (1 - pool), n); grit(p, 1.7f, .012f * (1 - .6f * pool), n); { // seen along the road, the slopes that lean towards the eye hide behind the ones in front of them
        V f = norm(V(d.x, 0, d.z)); float lean = dot(n, f); n = norm(n - f * (lean * (1 - sat(.25f + 5 * std::fabs(d.y))))); }
        if (dot(n, d) > -.01f) n = norm(n - d * (dot(n, d) + .02f)); s.cn = n; }
      V n = h.n; grit(p, 40, .35f * near, n); s.n = n; break; }
    case SAND: s.base *= .8f + .4f * fbm(p.x * 9, p.z * 9, 4); s.rough = .95f; { float w = 1 - ramp(-.57f, -.2f, p.y); s.base *= 1 - .45f * w; s.coat = w; s.coatRough = .12f; grit(p, 5, .5f * near, s.n); } break;
    case FACADE: {
      float q[4]; const Tex* win = W.texs[m.win].get(); win->get(uv, width, q); float e = std::min(.5f, .16f + width * win->m[0].w * .25f), k = ramp(.5f - e, .5f + e, q[0]);
      float id = ih(std::floor(uv.x * m.cells.x) + (g.bld.empty() ? 0 : g.bld[i[0]]) * 7.31f, std::floor(uv.y * m.cells.y) + 3.1f); bool shop = m.cells.y < 1.5f, lit = NIGHT > .12f + .5f * ih(id, 21) && (shop ? id > .25f : id > .56f);
      float px = 1.f / win->m[0].w, ab[4], be[4]; win->get(uv + U(0, 2.4f * px), width, ab); win->get(uv - U(0, 2.4f * px), width, be); float reveal = (1 - ab[0]) * k;   // the lintel's shade on the glass, and the sill under it
      float along = p.x * std::fabs(h.n.z) + p.z * std::fabs(h.n.x), age = fbm(along * .9f, p.y * .9f, 4), run = fbm(along * 3.1f, p.y * .22f, 3); s.base *= (.7f + .42f * age + .24f * run) * (1 + .35f * be[0] * (1 - k)); s.rough = .88f; s.spec = .03f;
      if (k > .5f) { V in = std::fabs(h.n.y) < .5f ? room(m, uv, d, h.n, id, lit) : V(.02f); s.emit = in * (lit ? kWin : .6f) * (1 - .55f * reveal); s.base = V(.01f); s.coat = 1; s.coatRough = 0; V n = h.n; float w1 = noise(along * .8f, p.y * .8f) - .5f, w2 = noise(along * .8f + 40, p.y * .8f) - .5f; s.cn = norm(n + (V(0, 1, 0) * w1 + cross(n, V(0, 1, 0)) * w2) * .025f); }
      else { V n = h.n; float u = fbm(along * 24, p.y * 24, 2) - fbm(along * 24 + .4f, p.y * 24, 2), v = fbm(along * 24, p.y * 24, 2) - fbm(along * 24, p.y * 24 + .4f, 2); s.n = norm(n + (cross(V(0, 1, 0), n) * u + V(0, 1, 0) * v) * .3f * near); }
      break; }
    case SIGN: { float q[4]; W.texs[m.emi]->get(uv, width, q); s.emit = V(q[0], q[1], q[2]) * m.emit * kSign; s.base *= .6f; s.coat = .5f; s.coatRough = .15f; s.source = true; break; }
    case GLOW: s.emit = m.col * T.col * tex * vc * kGlow * T.lit; s.base = V(.02f); s.source = true; break;
    case LEAF: s.leafy = .45f; s.rough = .5f; s.spec = .04f; s.base *= .8f + .5f * noise(p.x * 3, p.z * 3); s.coat = .25f; s.coatRough = .4f; break;
    case SKIN: s.rough = .5f; s.coat = .35f; s.coatRough = .42f; break;
    case HAIR: s.rough = .45f; s.coat = .4f; s.coatRough = .4f; break;
    case CLOTH: s.base *= .85f + .3f * noise(p.x * 40 + p.y * 40, p.z * 40); s.rough = .95f; s.spec = .02f; break;
    case GLASS: s.coat = 1; s.base = V(.02f, .035f, .04f); s.emit = m.emit * .2f; break;
    case WATER: water(h, s, d, 0); s.base = V(.02f, .14f, .17f); break;
    case METAL: s.metal = .7f; s.spec = .5f; s.rough = .3f; break;
    default: s.base *= .82f + .36f * fbm(p.x * 2.1f + p.y * 1.3f, p.z * 2.1f + p.y * 1.9f, 4); s.rough = .82f; if (!m.emit.x && m.name == "plain") s.rough = .7f;
      if (m.emi >= 0) { float q[4]; W.texs[m.emi]->get(uv, width, q); s.emit = V(q[0], q[1], q[2]) * m.emit * kWin; } else s.emit = m.emit * .5f;
      if (WET > 0 && flat > 0 && m.cut == 0) { s.coat = WET * .6f * flat; s.coatRough = .25f; s.base *= 1 - .35f * WET * flat; }
  }
  for (int k = 0; k < 3; k++) s.base[k] = std::clamp(s.base[k], 0.f, .86f); return s;
}

/* ---- light ---- */
static V power(const Lamp& L) { return L.c * (L.type == 0 ? kLamp * ramp(.1f, .6f, NIGHT) : L.type == 1 ? kHead : L.type == 2 ? kBar : L.type == 3 ? 1.6f : kSign); }
static float cone(const Lamp& L, V to) { if (L.type == 0) { float c = -to.y; return .12f + .88f * ramp(.15f, .75f, c); } if (L.type != 1) return 1; float c = dot(to, L.d), up = to.y - L.d.y; return ramp(.8f, .995f, c) * (1 - .8f * ramp(.0f, .09f, up)) + .02f * ramp(-.2f, .6f, c); }
static const vector<int>& nearby(V p) { static const vector<int> none; int x = int(std::floor((p.x - gridAt.x) / GC)) + GN / 2, z = int(std::floor((p.z - gridAt.z) / GC)) + GN / 2; return x < 0 || z < 0 || x >= GN || z >= GN ? none : grid[z * GN + x]; }
static float ggx(V n, V v, V l, float rough) { float a = sq(std::max(rough, .14f)), a2 = a * a; V h = norm(v + l); float nh = sat(dot(n, h)), nv = std::max(.02f, dot(n, v)), nl = sat(dot(n, l)), k = nh * nh * (a2 - 1) + 1; return a2 / (PI * k * k) * .5f / std::max(1e-3f, nl * std::sqrt(nv * nv * (1 - a2) + a2) + nv * std::sqrt(nl * nl * (1 - a2) + a2)) * nl; }   // times n.l
struct Lit { V diff, coat; };
// one lamp, sign or beacon, picked by how much it matters here, with its shadow; and the sun or moon
static Lit direct(const Hit& h, const Surf& s, V d, float time, Rng& r, int picks) {
  Lit out; V o = h.p + h.ng * (.004f + h.t * 2e-5f); bool leafy = s.leafy > 0;
  auto add = [&](V l, V E) { float c = dot(s.n, l), cc = sat(dot(s.cn, l)); V f = s.base * ((1 - s.metal) / PI) * (leafy ? (c > 0 ? c * (1 - s.leafy * .5f) : -c * s.leafy) : sat(c)); if (s.spec > .02f || s.metal > 0) f += (s.metal > 0 ? mix(V(s.spec), s.base, s.metal) : V(s.spec)) * (ggx(s.n, -d, l, s.rough) * (c > 0)); out.diff += E * f; if (s.coat > 0 && s.coatRough > .1f) out.coat += E * (ggx(s.cn, -d, l, s.coatRough) * (cc > 0)); };
  if (S->sunDir.y > .01f && kSun > 0) { V l = norm(S->sunDir + (V(r(), r(), r()) - V(.5f)) * .03f); if (dot(h.ng, l) > 0 || leafy) if (!blocked(o, l, time, 1500)) add(l, S->sunCol * kSun); }
  const auto& near = nearby(h.p); if (near.empty()) return out; int n = int(near.size()); float w[160]; n = std::min(n, 160); 
  float sum = 0; bool shiny = s.coat > 0 && s.coatRough > .1f; V mr = shiny ? reflect(d, s.cn) : V(); for (int i = 0; i < n; i++) { const Lamp& L = lamps[near[i]]; V c = L.type == 4 ? L.p + (L.e1 + L.e2) / 3.f : L.p, v = c - h.p; float d2 = dot(v, v) + .2f; v = v / std::sqrt(d2); float a = sat(dot(s.n, v) + .15f) + (leafy ? .3f : 0) + (shiny ? 2.4f * sq(sq(sq(sat(dot(mr, v))))) : 0); if (dot(h.ng, v) < -.02f && !leafy) a = 0; float p = lum(power(L)) * a / d2 * cone(L, -v); if (L.type == 4) p *= sat(-dot(L.d, v) + .1f) * len(cross(L.e1, L.e2)) * .5f; w[i] = p; sum += p; }
  if (sum <= 1e-7f) return out;
  for (int q = 0; q < picks; q++) {
    float x = r() * sum; int k = 0; for (; k < n - 1; k++) { x -= w[k]; if (x < 0) break; } const Lamp& L = lamps[near[k]]; float pdf = w[k] / sum * picks; if (pdf <= 0) continue; V c = L.p; float extra = 1;
    float r1 = std::sqrt(r()), r2 = r(), r3 = r(); if (L.type == 4) c = L.p + L.e1 * (r1 * (1 - r2)) + L.e2 * (r1 * r2); else { float R = L.type == 0 ? .16f : L.type == 1 ? .07f : .12f; c += V(r1 - .5f, r2 - .5f, r3 - .5f) * (2 * R); }
    V v = c - o; float d2 = dot(v, v), D = std::sqrt(d2); v = v / D; if (dot(h.ng, v) <= 0 && !leafy) continue; if (L.type == 4) extra = sat(-dot(L.d, v)) * len(cross(L.e1, L.e2)) * .5f; if (extra <= 0) continue;
    if (blocked(o, v, time, D - (L.type == 4 ? .12f : L.type == 1 ? .4f : .45f))) continue; add(v, power(L) * (cone(L, -v) * extra / (std::max(d2, .05f) * pdf)));
  }
  return out;
}
static V sky(V d, bool soft) { V c = SKY->at(d, soft); if (d.y < 0) c = mix(c, S->fog, sat(-d.y * 6)); return c * kAmb; }
static V air(V L, V o, V d, float t) { float f = 1 - std::exp(-sq(S->fogD * t) * .55f - kHaze * .0025f * t); return mix(L, mix(S->fog, SKY->at(V(d.x, std::max(.03f, d.y), d.z), true), .5f) * kAmb, f); (void)o; }
struct Aux { V albedo, normal; };
static V clampV(V a, float m) { float l = std::max({a.x, a.y, a.z}); return l > m ? a * (m / l) : a; }

// light coming back along a ray. how: 0 the lens, 1 a mirror, 2 a rough bounce (which doesn't count lamps: they were counted directly)
static V trace(V o, V d, float time, int depth, int how, float cn, Rng& r, Aux* aux, float* dist) {
  V thr(1), sum; float gone = 0; 
  for (int pane = 0; pane < 7; pane++) {
    Hit h = cast(o, d, time, FARCLIP, ALL);
    if (!h.ok) { if (aux) { aux->albedo = V(1); aux->normal = V(); } if (dist && !pane) *dist = 1e6f; return sum + thr * sky(d, how == 2); }
    float full = gone + h.t; Hit q = h; q.t = full; if (dist && !gone) *dist = h.t; Surf s = surface(q, d, cn); V at = h.p, side = h.ng * (.004f + full * 2e-5f); float nv = sat(-dot(s.cn, d)), F = s.coat * (.04f + .96f * std::pow(1 - nv, 5.f));
    if (h.sea) F = .02f + .98f * std::pow(1 - nv, 5.f);
    auto mirror = [&]() { float w; V l = glance(s.cn, d, h.ng, s.coatRough, r, w); return w <= 0 ? V() : w * trace(at + side, l, time, depth + 1, s.coatRough > .1f ? 2 : 1, std::max(cn, s.coatRough * .25f), r, nullptr, nullptr); };
    if (s.pane) { if (depth < 2 && (depth == 0 || r() < F * 2 + .1f)) sum += thr * mirror() * (depth == 0 ? F : F / (F * 2 + .1f)); thr *= s.tint * (1 - F); o = at + d * .003f - side; gone = full; if (aux) aux->normal = s.cn; continue; }
    V L; if (!(s.source && how == 2)) L += s.emit;
    Lit l = direct(h, s, d, time, r, depth == 0 ? 2 : 1); L += l.diff * (1 - F) + l.coat * (h.sea ? F : s.coat * (.04f + .96f * std::pow(1 - nv, 5.f)));
    if (aux) { aux->albedo = mix(s.base + V(.02f), V(1), sat(F)); aux->albedo = s.emit.x + s.emit.y + s.emit.z > .1f ? V(1) : aux->albedo; aux->normal = s.coat > .6f ? s.cn : s.n; }
    if (F > .003f && depth < 3) { float p = depth == 0 ? 1 : std::min(1.f, F * 2 + .05f); if (p >= 1 || r() < p) L += clampV(mirror(), depth ? 6.f : 30.f) * (F / p); }
    if (depth < 2) {
      if (s.metal > 0 && r() < s.metal) { V m = lobe(s.n, s.rough, r), k = reflect(d, m); if (dot(k, h.ng) > 0) L += clampV(trace(at + side, k, time, depth + 1, s.rough > .1f ? 2 : 1, std::max(cn, s.rough * .3f), r, nullptr, nullptr), 8) * mix(V(s.spec), s.base, .8f) * (1 - F); }
      else { bool through = s.leafy > 0 && r() < s.leafy; V n = through ? -s.n : s.n, k = cosine(n, r); V from = through ? at - side : at + side; if (through || dot(k, h.ng) > 0) L += clampV(trace(from, k, time, depth + 2, 2, .3f, r, nullptr, nullptr), 5) * s.base * (1 - F); }
    } else L += s.base * ((S->hemiUp * (.5f + .5f * s.n.y) + S->hemiDn * (.5f - .5f * s.n.y) + S->amb) * .35f * kAmb);
    return sum + thr * air(L, o, d, full);
  }
  return sum;
}
// headlamp beams, beacons and street lamps in the damp air between the lens and what it sees
struct Airy { V p, d; float k; bool head; int i; }; static vector<Airy> airy;
static V beams(V o, V d, float t, float time, Rng& r) {
  static thread_local vector<float> w; int n = int(airy.size()); w.assign(n, 0); float sum = 0; t = std::min(t, 160.f);
  auto part = [&](const Lamp& L, float& dl, float& D, float& a, float& b) { V v = L.p - o; dl = dot(v, d); D = std::max(.12f, len(v - d * dl)); a = std::atan(-dl / D); b = std::atan((t - dl) / D); };
  for (int i = 0; i < n; i++) { const Airy& A = airy[i]; V v = A.p - o; float dl = dot(v, d), q = std::clamp(dl, 0.f, t); V e = v - d * q; float d2 = dot(e, e) + .015f; if (A.k < d2 * 2e-3f) continue; w[i] = A.k / d2 * std::sqrt(d2) * (A.head ? .15f + ramp(.75f, .99f, -dot(e, A.d) / std::sqrt(d2)) : 1); sum += w[i]; }
  if (sum <= 0) return V(); float x = r() * sum; int k = 0; for (; k < n - 1; k++) { x -= w[k]; if (x < 0) break; } if (w[k] <= 0) return V(); const Lamp& L = lamps[airy[k].i]; float dl, D, a, b; part(L, dl, D, a, b); float q = D * std::tan(mix(a, b, r())) + dl; V p = o + d * q, v = L.p - p; float d2 = dot(v, v), e = std::sqrt(d2); v = v / std::max(e, 1e-4f);
  if (blocked(p, v, time, e - .4f)) return V(); float c = dot(d, v), g = .55f, ph = (1 - g * g) / std::pow(1 + g * g - 2 * g * c, 1.5f) / (4 * PI); return clampV(power(L) * (cone(L, -v) * ph * kHaze * .006f * (b - a) / D * (D * D + sq(q - dl)) / std::max(d2, .02f) * sum / w[k]), 6);
}

/* ---- a frame ---- */
struct Film { int w, h; vector<V> hdr, alb, nor; };
static void quat(const M34& m, RTCQuaternionDecomposition& q, bool& ok) {
  float sx = len(m.a), sy = len(m.b), sz = len(m.c); ok = sx > 1e-6f && sy > 1e-6f && sz > 1e-6f; if (!ok) return; V a = m.a / sx, b = m.b / sy, c = m.c / sz; if (std::fabs(dot(a, b)) + std::fabs(dot(b, c)) + std::fabs(dot(a, c)) > .01f) { ok = false; return; } if (dot(cross(a, b), c) < 0) { sx = -sx; a = -a; }
  float t = a.x + b.y + c.z, w, x, y, z; if (t > 0) { float s = std::sqrt(t + 1) * 2; w = .25f * s; x = (b.z - c.y) / s; y = (c.x - a.z) / s; z = (a.y - b.x) / s; } else if (a.x > b.y && a.x > c.z) { float s = std::sqrt(1 + a.x - b.y - c.z) * 2; w = (b.z - c.y) / s; x = .25f * s; y = (b.x + a.y) / s; z = (c.x + a.z) / s; } else if (b.y > c.z) { float s = std::sqrt(1 + b.y - a.x - c.z) * 2; w = (c.x - a.z) / s; x = (b.x + a.y) / s; y = .25f * s; z = (c.y + b.z) / s; } else { float s = std::sqrt(1 + c.z - a.x - b.y) * 2; w = (a.y - b.x) / s; x = (c.x + a.z) / s; y = (c.y + b.z) / s; z = .25f * s; }
  rtcInitQuaternionDecomposition(&q); rtcQuaternionDecompositionSetQuaternion(&q, w, x, y, z); rtcQuaternionDecompositionSetScale(&q, sx, sy, sz); rtcQuaternionDecompositionSetTranslation(&q, m.p.x, m.p.y, m.p.z);
}
static vector<std::unique_ptr<vector<V>>> skins; static vector<std::unique_ptr<vector<float>>> skinP;
static void stage(Step& now, Step& was, bool cut) {
  if (TOP) rtcReleaseScene(TOP); TOP = rtcNewScene(W.dev); rtcSetSceneBuildQuality(TOP, RTC_BUILD_QUALITY_MEDIUM); things.assign(BAKED, Thing{0, 0, V(), 0, nullptr, nullptr}); lamps.clear(); skins.clear(); skinP.clear(); V eye = now.views[0].now.p;
  std::unordered_map<uint32_t, const Inst*> old; std::unordered_map<uint32_t, const Posed*> oldP; for (auto& i : was.inst) if (i.key) old[i.key] = &i; for (auto& p : was.posed) oldP[p.key ^ p.mat * 2654435761u] = &p;
  for (auto& b : bakes) { b.P.clear(); b.I.clear(); b.from.clear(); }
  for (auto& i : now.inst) {
    Geo* g = W.geo(i.geo, i.mat, true); const Mat& m = W.mats[i.mat]; if (!g->nt) continue; const Inst* p = nullptr; if (i.key && !cut) { auto f = old.find(i.key); if (f != old.end() && len(f->second->m.p - i.m.p) < 6 && std::memcmp(&f->second->m, &i.m, sizeof(M34))) p = f->second; }
    for (Lamp L : g->lamps) { L.p = i.m.pt(L.p); L.e1 = i.m.dir(L.e1); L.e2 = i.m.dir(L.e2); L.d = norm(cross(L.e1, L.e2)); if (len(L.p - eye) < 200) lamps.push_back(L); }
    if (!p && g->nt < 1500 && m.kind != SIGN) {
      Bake& b = bakes[m.kind == CARGLASS ? 1 : m.kind == GLOW ? 2 : m.cut > 0 && m.map >= 0 ? 3 : 0]; int t = int(things.size()); uint32_t v0 = uint32_t(b.P.size() / 3); things.push_back({i.geo, i.mat, i.col, i.lit, nullptr, nullptr, &i.m});
      for (int k = 0; k < g->nv; k++) { V q = i.m.pt(g->p(k)); b.P.push_back(q.x); b.P.push_back(q.y); b.P.push_back(q.z); } for (uint32_t k : g->I) b.I.push_back(k + v0); for (int k = 0; k < g->nt; k++) b.from.push_back({t, k}); continue;
    }
    RTCGeometry G = rtcNewGeometry(W.dev, RTC_GEOMETRY_TYPE_INSTANCE); rtcSetGeometryInstancedScene(G, g->scene);
    RTCQuaternionDecomposition a, b; bool ok = false, ok2 = false; if (p) { quat(p->m, a, ok); quat(i.m, b, ok2); }
    if (p && ok && ok2) { rtcSetGeometryTimeStepCount(G, 2); rtcSetGeometryTransformQuaternion(G, 0, &a); rtcSetGeometryTransformQuaternion(G, 1, &b); }
    else if (p) { rtcSetGeometryTimeStepCount(G, 2); rtcSetGeometryTransform(G, 0, RTC_FORMAT_FLOAT3X4_COLUMN_MAJOR, &p->m); rtcSetGeometryTransform(G, 1, RTC_FORMAT_FLOAT3X4_COLUMN_MAJOR, &i.m); }
    else rtcSetGeometryTransform(G, 0, RTC_FORMAT_FLOAT3X4_COLUMN_MAJOR, &i.m);
    rtcSetGeometryMask(G, m.kind == CARGLASS ? PANE : m.kind == GLOW ? LIGHTSRC : SOLID); rtcCommitGeometry(G); rtcAttachGeometryByID(TOP, G, unsigned(things.size())); rtcReleaseGeometry(G); things.push_back({i.geo, i.mat, i.col, i.lit, nullptr, nullptr});
  }
  for (int k = 0; k < 4; k++) {
    Bake& b = bakes[k]; if (b.from.empty()) continue; size_t n = b.P.size() / 3; b.P.resize(b.P.size() + 4); RTCGeometry G = rtcNewGeometry(W.dev, RTC_GEOMETRY_TYPE_TRIANGLE); rtcSetSharedGeometryBuffer(G, RTC_BUFFER_TYPE_VERTEX, 0, RTC_FORMAT_FLOAT3, b.P.data(), 0, 12, n); rtcSetSharedGeometryBuffer(G, RTC_BUFFER_TYPE_INDEX, 0, RTC_FORMAT_UINT3, b.I.data(), 0, 12, b.from.size());
    if (k == 3) { rtcSetGeometryUserData(G, &b); rtcSetGeometryIntersectFilterFunction(G, bakedLeaf); rtcSetGeometryOccludedFilterFunction(G, bakedLeaf); } rtcSetGeometryMask(G, k == 1 ? PANE : k == 2 ? LIGHTSRC : SOLID); rtcCommitGeometry(G); rtcAttachGeometryByID(TOP, G, unsigned(k)); rtcReleaseGeometry(G);
  }
  for (auto& p : now.posed) W.geo(p.geo, p.mat, false); size_t base = skins.size(); skins.resize(base + now.posed.size()); skinP.resize(skins.size());
  #pragma omp parallel for schedule(dynamic)
  for (size_t k = 0; k < now.posed.size(); k++) { auto& p = now.posed[k]; skins[k] = std::make_unique<vector<V>>(); smooth(*W.geos[p.geo], p.p, *skins[k], W.mats[p.mat].kind == SKIN ? -.1f : .3f); }
  for (size_t k = 0; k < now.posed.size(); k++) {
    auto& p = now.posed[k]; Geo& g = *W.geos[p.geo]; if (!g.nt) { continue; } const Posed* q = nullptr; auto f = oldP.find(p.key ^ p.mat * 2654435761u); if (!cut && f != oldP.end() && f->second->n == p.n && len(V(f->second->p[0], f->second->p[1], f->second->p[2]) - V(p.p[0], p.p[1], p.p[2])) < 3) q = f->second;
    skinP[k] = std::make_unique<vector<float>>(); auto& buf = *skinP[k]; buf.assign(p.p, p.p + p.n * 3); if (q) buf.insert(buf.begin(), q->p, q->p + p.n * 3); buf.resize(buf.size() + 4);
    RTCGeometry G = rtcNewGeometry(W.dev, RTC_GEOMETRY_TYPE_TRIANGLE); if (q) rtcSetGeometryTimeStepCount(G, 2); for (int s = 0; s < (q ? 2 : 1); s++) rtcSetSharedGeometryBuffer(G, RTC_BUFFER_TYPE_VERTEX, s, RTC_FORMAT_FLOAT3, buf.data(), size_t(s) * p.n * 12, 12, p.n); rtcSetSharedGeometryBuffer(G, RTC_BUFFER_TYPE_INDEX, 0, RTC_FORMAT_UINT3, g.I.data(), 0, 12, g.nt);
    rtcSetGeometryMask(G, SOLID); rtcCommitGeometry(G); rtcAttachGeometryByID(TOP, G, unsigned(things.size())); rtcReleaseGeometry(G); things.push_back({p.geo, p.mat, V(1), 1, skins[k].get(), p.p});
  }
  if (SET.count("verbose")) printf("baked %zu %zu %zu %zu\n", bakes[0].from.size(), bakes[1].from.size(), bakes[2].from.size(), bakes[3].from.size());
  rtcCommitScene(TOP); for (auto& L : now.lamps) lamps.push_back(L);
  airy.clear(); for (size_t i = 0; i < lamps.size(); i++) if (lamps[i].type != 4) airy.push_back({lamps[i].p, lamps[i].d, lum(power(lamps[i])), lamps[i].type == 1, int(i)});
  gridAt = V(std::floor(eye.x / GC) * GC, 0, std::floor(eye.z / GC) * GC); grid.assign(GN * GN, {});
  for (size_t i = 0; i < lamps.size(); i++) { const Lamp& L = lamps[i]; float pw = lum(power(L)) * (L.type == 4 ? len(cross(L.e1, L.e2)) * .5f : 1), R = std::min(90.f, std::sqrt(pw / .012f)); int x0 = int((L.p.x - R - gridAt.x) / GC) + GN / 2 - 1, x1 = int((L.p.x + R - gridAt.x) / GC) + GN / 2 + 1, z0 = int((L.p.z - R - gridAt.z) / GC) + GN / 2 - 1, z1 = int((L.p.z + R - gridAt.z) / GC) + GN / 2 + 1; for (int z = std::max(0, z0); z < std::min(GN, z1); z++) for (int x = std::max(0, x0); x < std::min(GN, x1); x++) grid[z * GN + x].push_back(int(i)); }
}
static Pose between(const Pose& a, const Pose& b, float t) { Pose p; p.p = mix(a.p, b.p, t); p.f = norm(mix(a.f, b.f, t)); p.r = norm(cross(p.f, norm(mix(a.u, b.u, t)))); p.u = cross(p.r, p.f); p.tan = mix(a.tan, b.tan, t); return p; }
struct Puff { Sprite s; V lit; float px, py, R; };
static void shoot(Film& F, const View& v, int spp, int frame, bool cut) {
  int w = F.w, h = F.h; float cn = 2 * v.now.tan / h; F.hdr.assign(size_t(w) * h, V()); F.alb = F.nor = F.hdr;
  // smoke, fire and sparks: lit once each, listed by the part of the picture they cover
  std::unordered_map<uint32_t, int> seen; vector<Puff> puffs; const int TS = 24; int tw = w / TS + 1, th = h / TS + 1; vector<vector<int>> tiles(tw * th); (void)frame;
  // a spark is white hot and drawn as the line it flies along, not as a dot
  for (auto s : S->sprites) { if (s.add && s.tex < 0) { V back = s.q - s.p; s.q = s.p + back * std::min(5.f, .4f / std::max(len(back), 1e-4f)); s.c = s.c * kSparks; }
    V r = s.p - v.now.p; float z = dot(r, v.now.f); if (z < .05f) continue; Puff p{s, V(1), 0, 0, 0}; if (s.tex < 0 && !s.add && s.w > .3f) { p.s.w *= 2.7f; p.s.h *= 2.7f; p.s.a *= .3f; s = p.s; } if (!s.add) { p.s.a *= sat((z - .3f) / 1.2f); V E = (S->hemiUp + S->amb * 1.2f) * std::max(1.f, kAmb) + S->sunCol * (.35f * kSun); for (int i : nearby(s.p)) { const Lamp& L = lamps[i]; V q = s.p - L.p; float d2 = dot(q, q) + 1.2f; if (L.type != 4) E += power(L) * (cone(L, norm(q)) / d2 * .28f); } p.lit = E; }
    float f = h / (2 * v.now.tan); p.px = dot(r, v.now.r) / z * f + w * .5f; p.py = h * .5f - dot(r, v.now.u) / z * f; p.R = std::max(s.w, s.h) * .75f / z * f + 2; V r0 = s.q - v.was.p; float z0 = std::max(.05f, dot(r0, v.was.f)); float qx = dot(r0, v.was.r) / z0 * f + w * .5f, qy = h * .5f - dot(r0, v.was.u) / z0 * f; int id = int(puffs.size()); puffs.push_back(p);
    int x0 = int((std::min(p.px, qx) - p.R) / TS), x1 = int((std::max(p.px, qx) + p.R) / TS), y0 = int((std::min(p.py, qy) - p.R) / TS), y1 = int((std::max(p.py, qy) + p.R) / TS); for (int y = std::max(0, y0); y <= std::min(th - 1, y1); y++) for (int x = std::max(0, x0); x <= std::min(tw - 1, x1); x++) tiles[y * tw + x].push_back(id); }
  float lens = v.fstop > 0 ? .012f / v.now.tan / (2 * v.fstop) : 0;
  #pragma omp parallel for schedule(dynamic, 1) collapse(2)
  for (int ty = 0; ty < h; ty += 32) for (int tx = 0; tx < w; tx += 32) for (int y = ty; y < std::min(h, ty + 32); y++) for (int x = tx; x < std::min(w, tx + 32); x++) {
    V sum, al, no; for (int k = 0; k < spp; k++) {
      Rng r{hashi(uint32_t(y * w + x)), k}; float jx = r(), jy = r(), time = r(), l1 = r(), l2 = r(); Pose P = cut ? v.now : between(v.was, v.now, .5f + .5f * time); float a = (2 * (x + jx) / w - 1) * P.tan * w / h, b = (1 - 2 * (y + jy) / h) * P.tan; V d = norm(P.f + P.r * a + P.u * b), o = P.p;
      if (lens > 0) { float q = std::sqrt(l1) * lens, g = 2 * PI * l2; V to = o + d * (v.focus / dot(d, P.f)); o = o + P.r * (q * std::cos(g)) + P.u * (q * std::sin(g)); d = norm(to - o); }
      Aux A; float dist = 1e6f; V c = trace(o, d, .5f + .5f * time, 0, 0, cn, r, &A, &dist); if (kHaze > 0) c += beams(o, d, dist, .5f + .5f * time, r);
      const auto& list = tiles[(y / TS) * tw + x / TS]; if (!list.empty()) {
        struct Q { float z, a; V c; int add; }; static thread_local vector<Q> qs; qs.clear();
        for (int i : list) { const Puff& p = puffs[i]; V at = mix(p.s.q, p.s.p, .5f + .5f * time), e = at - o; float z = dot(e, P.f); if (z < .05f) continue; float t = z / dot(d, P.f); V m = o + d * t - at; float u = dot(m, P.r) / p.s.w, q = dot(m, P.u) / p.s.h, cs = std::cos(p.s.rot), sn = std::sin(p.s.rot), U1 = u * cs + q * sn, V1 = q * cs - u * sn; if (std::fabs(U1) > .5f || std::fabs(V1) > .5f) continue; float px[4] = {1, 1, 1, 1}; if (p.s.tex >= 0) W.texs[p.s.tex]->at(0, U(U1 + .5f, V1 + .5f), px); else px[3] = ramp(.5f, .0f, std::hypot(U1, V1)); float shade = 1;
          if (!p.s.add && p.s.w > .5f) {   // smoke is torn and folded, not a soft ball: noise eats into it from the rim, lit from above
            float ox = float(p.s.key & 1023) * .37f, oy = float((p.s.key >> 10) & 1023) * .53f, n = fbm(U1 * 3.4f + ox, V1 * 3.4f + oy, 4), rim = 1 - 2 * std::hypot(U1, V1); px[3] = (p.s.tex >= 0 ? std::min(1.f, px[3] * 1.4f) : 1) * ramp(.0f, .75f, rim + (n - .5f) * 2.1f) * ramp(.0f, .3f, rim); shade = .62f + .5f * n + .35f * q;
          }
          float near = sat((dist - t) / std::max(.3f, p.s.w * .35f)) * sat((t - .3f) / 1.5f); float al = px[3] * p.s.a * near; if (al < .003f) continue; qs.push_back({t, al, V(px[0], px[1], px[2]) * p.s.c * (p.s.add ? V(kGlow * .8f) : p.lit * (shade * .8f)), p.s.add}); }
        std::sort(qs.begin(), qs.end(), [](const Q& a, const Q& b) { return a.z > b.z; }); for (auto& q : qs) { c = q.add ? c + q.c * q.a : mix(c, q.c, q.a); A.albedo = mix(A.albedo, V(1), q.a); }
      }
      if (!(c.x + c.y + c.z < 1e9f)) c = V(); sum += clampV(c, 60); al += A.albedo; no += A.normal;
    }
    size_t i = size_t(y) * w + x; F.hdr[i] = sum / float(spp); F.alb[i] = al / float(spp); F.nor[i] = no / float(spp);
  }
}
static void denoise(Film& F) {
  static OIDNDevice dev = [] { OIDNDevice d = oidnNewDevice(OIDN_DEVICE_TYPE_CPU); oidnCommitDevice(d); return d; }(); static OIDNFilter f = nullptr, fa, fn; static int w = 0, h = 0; static OIDNBuffer c, a, n; size_t N = size_t(F.w) * F.h * 12;
  if (!f || w != F.w || h != F.h) { w = F.w; h = F.h; c = oidnNewBuffer(dev, N); a = oidnNewBuffer(dev, N); n = oidnNewBuffer(dev, N); f = oidnNewFilter(dev, "RT"); oidnSetFilterImage(f, "color", c, OIDN_FORMAT_FLOAT3, w, h, 0, 0, 0); oidnSetFilterImage(f, "albedo", a, OIDN_FORMAT_FLOAT3, w, h, 0, 0, 0); oidnSetFilterImage(f, "normal", n, OIDN_FORMAT_FLOAT3, w, h, 0, 0, 0); oidnSetFilterImage(f, "output", c, OIDN_FORMAT_FLOAT3, w, h, 0, 0, 0); oidnSetFilterBool(f, "hdr", true); oidnSetFilterBool(f, "cleanAux", true); oidnSetFilterInt(f, "quality", SET.count("fast") ? OIDN_QUALITY_BALANCED : OIDN_QUALITY_HIGH); oidnCommitFilter(f);
    // the guides are cleaned first: a blurred edge is as speckled in them as in the picture, and the grain would be kept as detail
    auto guide = [&](const char* what, OIDNBuffer b) { OIDNFilter g = oidnNewFilter(dev, "RT"); oidnSetFilterImage(g, what, b, OIDN_FORMAT_FLOAT3, w, h, 0, 0, 0); oidnSetFilterImage(g, "output", b, OIDN_FORMAT_FLOAT3, w, h, 0, 0, 0); oidnCommitFilter(g); return g; }; fa = guide("albedo", a); fn = guide("normal", n); }
  oidnWriteBuffer(c, 0, N, F.hdr.data()); oidnWriteBuffer(a, 0, N, F.alb.data()); oidnWriteBuffer(n, 0, N, F.nor.data()); oidnExecuteFilter(fa); oidnExecuteFilter(fn); oidnExecuteFilter(f); const char* e; if (oidnGetDeviceError(dev, &e) != OIDN_ERROR_NONE) std::cerr << e << "\n"; oidnReadBuffer(c, 0, N, F.hdr.data());
}

/* ---- the lab ---- */
static void blur(vector<V>& a, int w, int h, float rx, float ry) {   // three passes of a box are close enough to a real glow
  vector<V> t(a.size()); for (int pass = 0; pass < 3; pass++) for (int ax = 0; ax < 2; ax++) { int R = int((ax ? ry : rx) + .5f); if (R < 1) continue; int n = ax ? h : w, m = ax ? w : h, st = ax ? w : 1, lt = ax ? 1 : w;
    #pragma omp parallel for
    for (int l = 0; l < m; l++) { const V* p = &a[size_t(l) * lt]; V* q = &t[size_t(l) * lt]; V s; for (int j = -R; j <= R; j++) s += j < 0 || j >= n ? V() : p[j * st]; for (int j = 0; j < n; j++) { q[j * st] = s / float(2 * R + 1); if (j + R + 1 < n) s += p[(j + R + 1) * st]; if (j - R >= 0) s += -p[(j - R) * st]; } }
    a.swap(t); } }
static void develop(Film& F, int frame, const string& png, const string& over, int padH) {
  int w = F.w, h = F.h; size_t N = size_t(w) * h; auto G = [&](const char* k, float d) { auto i = SET.find(k); return i != SET.end() ? i->second : S->get(k, d); };
  float expo = EXPO, bloom = G("bloom", .13f), streak = G("streak", .05f), satu = G("sat", 1), con = G("contrast", 1), warm = G("warm", 0), vig = G("vig", .3f), grain = G("grain", .5f), fade = G("fade", 0), gam = 1 / G("gamma", 1); V lift(G("lift0", 0), G("lift1", 0), G("lift2", 0)), gain(G("gain0", 1), G("gain1", 1), G("gain2", 1)), flash(G("flash0", 0), G("flash1", 0), G("flash2", 0)); float fx = G("flashX", .5f), fy = G("flashY", .5f); bool lit = flash.x + flash.y + flash.z > 0;
  int qw = w / 4, qh = h / 4; vector<V> hot(size_t(qw) * qh); 
  #pragma omp parallel for
  for (int y = 0; y < qh; y++) for (int x = 0; x < qw; x++) { V s; for (int j = 0; j < 4; j++) for (int i = 0; i < 4; i++) { V c = F.hdr[size_t(y * 4 + j) * w + x * 4 + i] * expo; float l = std::max({c.x, c.y, c.z}); s += clampV(c * ramp(.7f, 2.2f, l), 14) / 16.f; } hot[size_t(y) * qw + x] = s; }
  vector<V> a = hot, b = hot, c = hot; float u = qh / 270.f; if (h > w) u = qw / 270.f; blur(a, qw, qh, 2 * u, 2 * u); blur(b, qw, qh, 11 * u, 11 * u); // streaks come off lamps, not off the long shine under them: drop whatever is tall
  { vector<V> tall = hot; blur(tall, qw, qh, 0, 5 * u); for (size_t i = 0; i < c.size(); i++) { float m = std::max({c[i].x, c[i].y, c[i].z}), t = std::max({tall[i].x, tall[i].y, tall[i].z}); c[i] = c[i] * (m > 0 ? sat((m - 2.2f * t) / m) : 0) * 1.6f; } }
  blur(c, qw, qh, 34 * u, .8f * u);
  static vector<float> gr = [] { vector<float> g(1 << 18); for (size_t i = 0; i < g.size(); i++) g[i] = (h2(int(i), 5) + h2(int(i), 9) - 1); return g; }(); vector<uint8_t> px(size_t(w) * (h + 2 * padH) * 3, 0); auto ov = slurp(over); const uint8_t* O = ov.size() >= size_t(w) * (h + 2 * padH) ? (uint8_t*)ov.data() : nullptr;
  #pragma omp parallel for
  for (int y = 0; y < h; y++) for (int x = 0; x < w; x++) {
    auto glow = [&](const vector<V>& g) { float X = std::clamp((x + .5f) / 4 - .5f, 0.f, qw - 1.01f), Y = std::clamp((y + .5f) / 4 - .5f, 0.f, qh - 1.01f); int i = int(X), j = int(Y); size_t o = size_t(j) * qw + i; return mix(mix(g[o], g[o + 1], X - i), mix(g[o + qw], g[o + qw + 1], X - i), Y - j); };
    size_t i = size_t(y) * w + x; float p = (x + .5f) / w - .5f, q = (y + .5f) / h - .5f; V v = F.hdr[i] * expo + glow(a) * V(1.05f, .9f, .82f) * bloom + glow(b) * V(1.2f, .78f, .62f) * (bloom * 1.1f) + glow(c) * V(.9f, .95f, 1.1f) * (streak * 4); v *= 1 - vig * 1.6f * (p * p + q * q); v *= V(.93f + warm * .4f, .955f, 1.06f - warm * .4f) * gain;
    v = v * (v * 2.51f + V(.03f)) / 1.f * V(1 / (v.x * (2.43f * v.x + .59f) + .14f), 1 / (v.y * (2.43f * v.y + .59f) + .14f), 1 / (v.z * (2.43f * v.z + .59f) + .14f)); for (int k = 0; k < 3; k++) v[k] = std::pow(std::clamp(v[k], 0.f, 1.f), gam / 2.2f);
    float l = lum(v); v = V(l) + (v - V(l)) * satu; for (int k = 0; k < 3; k++) { float t = v[k]; v[k] = mix(t, t * t * (3 - 2 * t), .14f * con) + lift[k] * (1 - t); }
    float g = gr[(size_t(x) + size_t(y) * 1553 + size_t(frame) * 7193 * 13) & 262143] * .035f * grain * (1 - .6f * l); v += V(g);
    if (lit) { float X = (p + .5f - fx) * w / h, Y = q + .5f - fy, e = 1.3f * std::exp(-(X * X + Y * Y) * 5) + .7f * std::exp(-std::abs(Y) * 26) + .35f; for (int k = 0; k < 3; k++) v[k] = 1 - (1 - v[k]) * std::exp(-flash[k] * e); }   // a light in the lens (post.js has the same)
    v *= 1 - fade;
    if (O) { const uint8_t* t = O + ((size_t(y + padH)) * w + x) * 4; float A = t[3] / 255.f; v = v * (1 - A) + V(t[0], t[1], t[2]) * (A / 255.f); }
    uint8_t* o = &px[(size_t(y + padH) * w + x) * 3]; for (int k = 0; k < 3; k++) o[k] = uint8_t(std::clamp(v[k], 0.f, 1.f) * 255 + .5f);
  }
  if (O) for (int y = 0; y < h + 2 * padH; y++) if (y < padH || y >= h + padH) for (int x = 0; x < w; x++) { const uint8_t* t = O + (size_t(y) * w + x) * 4; for (int k = 0; k < 3; k++) px[(size_t(y) * w + x) * 3 + k] = t[k] * t[3] / 255; }
  int H = h + 2 * padH; vector<uint8_t> raw(size_t(w * 3 + 1) * H); for (int y = 0; y < H; y++) { uint8_t* r = &raw[size_t(y) * (w * 3 + 1)]; r[0] = 1; const uint8_t* s = &px[size_t(y) * w * 3]; for (int x = 0; x < w * 3; x++) r[x + 1] = s[x] - (x > 2 ? s[x - 3] : 0); }
  uLongf zl = compressBound(raw.size()); vector<uint8_t> z(zl); compress2(z.data(), &zl, raw.data(), raw.size(), 1); string tmp = png + ".part"; FILE* f = fopen(tmp.c_str(), "wb"); if (!f) { perror(tmp.c_str()); exit(3); } fwrite("\x89PNG\r\n\x1a\n", 1, 8, f);
  auto chunk = [&](const char* t, const uint8_t* d, uint32_t n) { uint8_t b4[4] = {uint8_t(n >> 24), uint8_t(n >> 16), uint8_t(n >> 8), uint8_t(n)}; fwrite(b4, 1, 4, f); fwrite(t, 1, 4, f); if (n) fwrite(d, 1, n, f); uLong c = crc32(crc32(0, (const Bytef*)t, 4), n ? d : (const Bytef*)"", n); uint8_t e[4] = {uint8_t(c >> 24), uint8_t(c >> 16), uint8_t(c >> 8), uint8_t(c)}; fwrite(e, 1, 4, f); };
  uint8_t ih[13] = {uint8_t(w >> 24), uint8_t(w >> 16), uint8_t(w >> 8), uint8_t(w), uint8_t(H >> 24), uint8_t(H >> 16), uint8_t(H >> 8), uint8_t(H), 8, 2, 0, 0, 0}; chunk("IHDR", ih, 13); chunk("IDAT", z.data(), uint32_t(zl)); chunk("IEND", nullptr, 0); fclose(f); fs::rename(tmp, png);
}
static uint16_t half(float f) { return __extension__ (uint16_t)_cvtss_sh(f, 0); }
static void keep(const Film& F, const string& p) { vector<uint16_t> b(F.hdr.size() * 3); for (size_t i = 0; i < F.hdr.size(); i++) for (int k = 0; k < 3; k++) b[i * 3 + k] = half(F.hdr[i][k]); std::ofstream o(p + ".part", std::ios::binary); o.write((char*)b.data(), b.size() * 2); o.close(); fs::rename(p + ".part", p); }
static bool recall(Film& F, const string& p) { std::ifstream i(p, std::ios::binary); if (!i) return false; vector<uint16_t> b(size_t(F.w) * F.h * 3); i.read((char*)b.data(), b.size() * 2); if (size_t(i.gcount()) != b.size() * 2) return false; F.hdr.resize(size_t(F.w) * F.h); for (size_t k = 0; k < F.hdr.size(); k++) F.hdr[k] = V(_cvtsh_ss(b[k * 3]), _cvtsh_ss(b[k * 3 + 1]), _cvtsh_ss(b[k * 3 + 2])); return true; }

int main(int argc, char** argv) {
  if (argc < 3) { std::cerr << "cine <scene> <out> [--view n] [--size WxH] [--bars px] [--spp n] [--frames a-b,c,...] [--over name] [--keep] [--relight] [--set name=value]\n"; return 1; }
  W.dir = argv[1]; string out = argv[2], over = "", list = ""; int view = 0, w = 960, h = 540, spp = 4, bars = 0; bool hold = false, again = false;
  for (int i = 3; i < argc; i++) { string a = argv[i]; auto nx = [&] { return string(i + 1 < argc ? argv[++i] : ""); }; if (a == "--view") view = std::stoi(nx()); else if (a == "--size") sscanf(nx().c_str(), "%dx%d", &w, &h); else if (a == "--bars") bars = std::stoi(nx()); else if (a == "--spp") spp = std::stoi(nx()); else if (a == "--frames") list = nx(); else if (a == "--over") over = nx(); else if (a == "--keep") hold = true; else if (a == "--relight") again = true; else if (a == "--set") { string s = nx(); size_t e = s.find('='); SET[s.substr(0, e)] = std::stof(s.substr(e + 1)); } }
  fs::create_directories(out); if (hold || again) fs::create_directories(out + "/hdr"); vector<int> todo; if (list.empty()) { for (auto& e : fs::directory_iterator(W.dir + "/frame")) todo.push_back(std::stoi(e.path().stem().string())); std::sort(todo.begin(), todo.end()); } else { std::stringstream s(list); string p; while (std::getline(s, p, ',')) { size_t d = p.find('-'); int a = std::stoi(p), b = d == string::npos ? a : std::stoi(p.substr(d + 1)); for (; a <= b; a++) todo.push_back(a); } }
  W.dev = rtcNewDevice("threads=4"); rtcSetDeviceErrorFunction(W.dev, [](void*, RTCError, const char* s) { std::cerr << "embree: " << s << "\n"; }, nullptr); W.materials(); Film F; F.w = w; F.h = h; std::unique_ptr<Step> last; int lastN = -9;
  auto id = [](int n) { char b[16]; snprintf(b, 16, "%05d", n); return string(b); };
  for (int n : todo) {
    string png = out + "/" + id(n) + ".png", hdr = out + "/hdr/" + id(n) + ".rgb"; if (!again && fs::exists(png)) continue; auto t0 = std::chrono::steady_clock::now(); auto s = std::make_unique<Step>(); if (!s->load(W.dir + "/frame/" + id(n) + ".bin")) { std::cerr << "No step " << n << "\n"; continue; }
    auto p = lastN == n - 1 && last ? std::move(last) : std::make_unique<Step>(); if (p->raw.empty()) p->load(W.dir + "/frame/" + id(n - 1) + ".bin"); S = s.get(); view = std::min(view, int(s->views.size()) - 1); const View& v = s->views[view]; bool cut = p->views.empty() || std::memcmp(&v.now, &v.was, sizeof(Pose)) == 0, first = p->views.empty();
    auto G = [&](const char* k, float d) { auto i = SET.find(k); return i != SET.end() ? i->second : S->get(k, d); };
    NIGHT = G("dark", S->night); WET = G("wet", S->wet); EXPO = G("exposure", 1); kSun = G("sun", 1); kAmb = G("ambient", 1.25f); kLamp = G("lamps", 26); kHead = G("heads", 90); kBar = G("bars_", 20); kSign = G("signs", 2.2f); kGlow = G("glow", 5); kWin = G("windows", .9f); kHaze = G("haze", 1); kSparks = G("sparks", 9); FARCLIP = 4000;
    if (again && recall(F, hdr)) { develop(F, n, png, over.empty() ? "" : W.dir + "/over/" + over + "/" + id(n) + ".rgba", bars); last = std::move(s); lastN = n; continue; }
    SKY = W.sky(S->sky); { std::unordered_map<uint32_t, V> was; for (auto& q : p->sprites) was[q.key] = q.p; for (auto& q : s->sprites) { W.tex(q.tex); auto f = was.find(q.key); if (f != was.end() && len(f->second - q.p) < 4) q.q = f->second; } }
    size_t big = 0; for (auto& i : s->inst) if (i.mat >= int(W.mats.size())) big = 1; if (big) W.materials();
    stage(*s, *p, first); auto t1 = std::chrono::steady_clock::now(); shoot(F, v, spp, n, cut); auto t2 = std::chrono::steady_clock::now(); if (!SET.count("raw")) denoise(F); auto t3 = std::chrono::steady_clock::now(); if (hold) keep(F, hdr); develop(F, n, png, over.empty() ? "" : W.dir + "/over/" + over + "/" + id(n) + ".rgba", bars);
    auto t4 = std::chrono::steady_clock::now(); auto D = [](auto a, auto b) { return std::chrono::duration<float>(b - a).count(); }; printf("%d  %.1fs  (stage %.1f trace %.1f clean %.1f)  %zu things %zu lights\n", n, D(t0, t4), D(t0, t1), D(t1, t2), D(t2, t3), things.size(), lamps.size()); fflush(stdout); last = std::move(s); lastN = n;
  }
}
