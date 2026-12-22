// The world as Director Mode wrote it down (lowtide/director/extract.js): shapes, pictures, skies and steps.
#pragma once
#include <embree4/rtcore.h>
#include <fstream>
#include <memory>
#include <sstream>
#include <string>
#include <unordered_map>
#include <vector>
#include "math.hpp"
using std::string; using std::vector;
enum Kind { MATTE, PAINT, CARGLASS, WHEEL, ROAD, WALK, FACADE, SIGN, GLOW, LEAF, SKIN, CLOTH, GLASS, WATER, METAL, GROUND, SAND, HAIR, SHARD };
enum Rec { CAMERA = 1, SUN, LIGHTS, INST, POSED, SPRITES, LOOK, WATERTIME, MARKS };
inline vector<uint32_t> slurp(const string& f) {
  std::ifstream i(f, std::ios::binary | std::ios::ate); if (!i) return {};
  size_t n = i.tellg(); vector<uint32_t> v((n + 3) / 4); i.seekg(0); i.read((char*)v.data(), n); return v;
}
inline float asf(uint32_t u) { float f; std::memcpy(&f, &u, 4); return f; }
struct Lut { float d[256]; Lut() { for (int i = 0; i < 256; i++) { float c = i / 255.f; d[i] = c <= .04045f ? c / 12.92f : std::pow((c + .055f) / 1.055f, 2.4f); } } };
inline const Lut LUT;

struct Tex {
  struct Mip { int w, h; vector<float> p; };   // linear RGBA
  vector<Mip> m; V avg;
  void load(const string& f) {
    auto b = slurp(f); if (b.empty()) return; int w = b[0], h = b[1]; auto* p = (uint8_t*)(b.data() + 2);
    m.push_back({w, h, vector<float>(size_t(w) * h * 4)});
    for (size_t i = 0; i < size_t(w) * h * 4; i++) m[0].p[i] = i % 4 == 3 ? p[i] / 255.f : LUT.d[p[i]];
    while (m.back().w > 1 && m.back().h > 1) {
      const Mip& a = m.back(); Mip n{a.w / 2, a.h / 2, {}}; n.p.resize(size_t(n.w) * n.h * 4);
      for (int y = 0; y < n.h; y++) for (int x = 0; x < n.w; x++) for (int c = 0; c < 4; c++) n.p[(y * n.w + x) * 4 + c] = .25f * (a.p[(2 * y * a.w + 2 * x) * 4 + c] + a.p[(2 * y * a.w + 2 * x + 1) * 4 + c] + a.p[((2 * y + 1) * a.w + 2 * x) * 4 + c] + a.p[((2 * y + 1) * a.w + 2 * x + 1) * 4 + c]);
      m.push_back(std::move(n));
    }
    avg = V(m.back().p[0], m.back().p[1], m.back().p[2]);
  }
  void at(int l, U uv, float* o) const {
    const Mip& q = m[l]; float x = fract(uv.x) * q.w - .5f, y = fract(uv.y) * q.h - .5f; int i = int(std::floor(x)), j = int(std::floor(y)); float u = x - i, v = y - j;
    int a = (i + q.w) % q.w, b = (i + 1) % q.w, c = (j + q.h) % q.h, d = (j + 1) % q.h;
    const float *A = &q.p[(c * q.w + a) * 4], *B = &q.p[(c * q.w + b) * 4], *C = &q.p[(d * q.w + a) * 4], *D = &q.p[(d * q.w + b) * 4];
    for (int k = 0; k < 4; k++) o[k] = (A[k] * (1 - u) + B[k] * u) * (1 - v) + (C[k] * (1 - u) + D[k] * u) * v;
  }
  // width: how much of the picture one pixel covers, in uv
  void get(U uv, float width, float* o) const {
    if (m.empty()) { o[0] = o[1] = o[2] = o[3] = 1; return; }
    float l = std::clamp(std::log2(std::max(1e-6f, width * std::max(m[0].w, m[0].h))), 0.f, float(m.size() - 1)); int a = int(l), b = std::min(a + 1, int(m.size()) - 1);
    float p[4], q[4]; at(a, uv, p); at(b, uv, q); for (int i = 0; i < 4; i++) o[i] = mix(p[i], q[i], l - a);
  }
};
struct Mat { int kind = 0, map = -1, emi = -1, win = -1; V col{1}, emit; float cut = 0, opacity = 1; bool two = false; U cells{1}; V room{4, 3, 4}; string name; };

struct Geo {
  int nv = 0, nt = 0, mat = -1; vector<float> P; vector<V> N, C; vector<U> T; vector<float> paint, glow, bld; vector<uint32_t> I; bool corner = false;   // corner: N is per triangle corner
  vector<int> weld; RTCScene scene = nullptr; vector<struct Lamp> lamps;
  V p(int i) const { return {P[i * 3], P[i * 3 + 1], P[i * 3 + 2]}; }
  ~Geo() { if (scene) rtcReleaseScene(scene); }
};
// one number per place, so split corners can find each other again
inline void weldUp(Geo& g) {
  if (!g.weld.empty()) return; std::unordered_map<uint64_t, int> at; at.reserve(g.nv * 2); g.weld.resize(g.nv);
  for (int i = 0; i < g.nv; i++) { V q = g.p(i) * 2000.f; uint64_t k = (uint64_t(uint32_t(int(std::lround(q.x)) + (1 << 20))) << 42) ^ (uint64_t(uint32_t(int(std::lround(q.y)) + (1 << 20))) << 21) ^ uint64_t(uint32_t(int(std::lround(q.z)) + (1 << 20))); g.weld[i] = at.emplace(k, int(at.size())).first->second; }
}
// round what the modeller meant to be round and keep the creases
inline void smooth(const Geo& g, const float* P, vector<V>& out, float crease) {
  int nw = 0; for (int w : g.weld) nw = std::max(nw, w + 1);
  vector<int> start(nw + 1, 0), list(g.nt * 3); vector<V> F(g.nt);
  auto pt = [&](int i) { return V(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]); };
  for (int t = 0; t < g.nt; t++) { const uint32_t* q = &g.I[t * 3]; V a = pt(q[0]); F[t] = cross(pt(q[1]) - a, pt(q[2]) - a); for (int k = 0; k < 3; k++) start[g.weld[q[k]] + 1]++; }
  for (int i = 0; i < nw; i++) start[i + 1] += start[i];
  vector<int> fill(start.begin(), start.end() - 1); for (int t = 0; t < g.nt; t++) for (int k = 0; k < 3; k++) list[fill[g.weld[g.I[t * 3 + k]]]++] = t;
  out.resize(g.nt * 3);
  for (int t = 0; t < g.nt; t++) { V f = norm(F[t]); for (int k = 0; k < 3; k++) { int w = g.weld[g.I[t * 3 + k]]; V s; for (int j = start[w]; j < start[w + 1]; j++) { float l = len(F[list[j]]); if (l > 0 && dot(F[list[j]], f) > crease * l) s += F[list[j]]; } out[t * 3 + k] = norm(s); } }
}

struct Lamp { V p, d, c; float cone = -2; int type = 0; V e1, e2; };   // type 0 street, 1 headlamp, 2 beacon, 3 fire, 4 sign (a triangle)
struct Sprite { V p; float w, h, rot; V c; float a; int add, tex; uint32_t key; V q; };
struct Pose { V p, r, u, f; float tan; };
struct View { Pose now, was; float aspect, focus, fstop; };
struct Inst { int geo, mat; uint32_t key; M34 m; V col; float lit; };
struct Posed { int geo, mat; uint32_t key; int n; const float* p; };
struct Step {
  vector<uint32_t> raw; vector<View> views; V sunDir, sunCol, hemiUp, hemiDn, amb, fog; float fogD = 0, night = 0, wet = 0, rain = 0; int sky = -1;
  vector<Lamp> lamps; vector<Inst> inst; vector<Posed> posed; vector<Sprite> sprites; std::unordered_map<uint32_t, float> look; vector<float> marks; float markClock = 0, time = 0;
  static uint32_t name(const char* s) { uint32_t h = 2166136261u; for (; *s; s++) h = (h ^ uint8_t(*s)) * 16777619u; return h; }
  float get(const char* k, float d) const { auto i = look.find(name(k)); return i == look.end() ? d : i->second; }
  bool load(const string& f) {
    raw = slurp(f); if (raw.size() < 2 || raw[0] != 0x56454c41) return false;
    size_t i = 2, n = raw.size(); auto F = [&](size_t k) { return asf(raw[k]); }; auto V3 = [&](size_t k) { return V(F(k), F(k + 1), F(k + 2)); };
    while (i + 2 <= n) {
      int t = raw[i]; size_t l = raw[i + 1], j = i + 2; if (j + l > n) return false; i = j + l;
      if (t == CAMERA) { auto P = [&](size_t k) { return Pose{V3(k), V3(k + 3), V3(k + 6), V3(k + 9), F(k + 12)}; }; views.push_back({P(j), P(j + 13), F(j + 26), F(j + 27), F(j + 28)}); }
      else if (t == SUN) { sunDir = V3(j); sunCol = V3(j + 3); hemiUp = V3(j + 6); hemiDn = V3(j + 9); amb = V3(j + 12); fog = V3(j + 15); fogD = F(j + 18); night = F(j + 19); wet = F(j + 20); rain = F(j + 21); sky = int(raw[j + 22]); }
      else if (t == LIGHTS) for (uint32_t k = 0; k < raw[j]; k++) { size_t q = j + 1 + k * 11; Lamp a; a.p = V3(q); a.d = V3(q + 3); a.cone = F(q + 6); a.c = V3(q + 7); a.type = int(F(q + 10)); lamps.push_back(a); }
      else if (t == INST) { Inst a; a.geo = raw[j]; a.mat = raw[j + 1]; a.key = raw[j + 2]; a.m = {V3(j + 3), V3(j + 6), V3(j + 9), V3(j + 12)}; a.col = V3(j + 15); a.lit = F(j + 18); inst.push_back(a); }
      else if (t == POSED) posed.push_back({int(raw[j]), int(raw[j + 1]), raw[j + 2], int(raw[j + 3]), (const float*)&raw[j + 4]});
      else if (t == SPRITES) for (uint32_t k = 0; k < raw[j]; k++) { size_t q = j + 1 + k * 13; Sprite s{V3(q), F(q + 3), F(q + 4), F(q + 5), V3(q + 6), F(q + 9), int(F(q + 10)), int(F(q + 11)), raw[q + 12], V3(q)}; sprites.push_back(s); }
      else if (t == LOOK) for (uint32_t k = 0; k < raw[j]; k++) look[raw[j + 1 + k * 2]] = F(j + 2 + k * 2);
      else if (t == WATERTIME) time = F(j);
      else if (t == MARKS) { markClock = F(j); marks.assign((float*)&raw[j + 2], (float*)&raw[j + 2] + raw[j + 1] * 24); }
    }
    return !views.empty();
  }
};
struct Sky {
  int n = 0; vector<V> f, low; static constexpr int L = 16;
  void load(const string& p) {
    auto b = slurp(p); if (b.empty()) return; n = b[0]; f.resize(size_t(n) * n * 6); for (size_t i = 0; i < f.size(); i++) f[i] = V(asf(b[1 + i * 3]), asf(b[2 + i * 3]), asf(b[3 + i * 3]));
    low.assign(L * L * 6, V()); int k = n / L; for (int s = 0; s < 6; s++) for (int y = 0; y < L * k; y++) for (int x = 0; x < L * k; x++) { V c = f[(size_t(s) * n + y) * n + x]; low[(s * L + y / k) * L + x / k] += V(std::min(c.x, 4.f), std::min(c.y, 4.f), std::min(c.z, 4.f)) / float(k * k); }
  }
  V at(V d, bool soft) const {
    if (!n) return V(.1f); static const V A[6] = {{1, 0, 0}, {-1, 0, 0}, {0, 1, 0}, {0, -1, 0}, {0, 0, 1}, {0, 0, -1}}, B[6] = {{0, 1, 0}, {0, 1, 0}, {0, 0, 1}, {0, 0, 1}, {0, 1, 0}, {0, 1, 0}};
    int s = 0; float m = -9; for (int i = 0; i < 6; i++) { float a = dot(d, A[i]); if (a > m) { m = a; s = i; } }
    V r = cross(A[s], B[s]); int N = soft ? L : n; const vector<V>& q = soft ? low : f;
    float x = std::clamp((dot(d, r) / m * .5f + .5f) * N - .5f, 0.f, N - 1.001f), y = std::clamp((dot(d, B[s]) / m * .5f + .5f) * N - .5f, 0.f, N - 1.001f); int i = int(x), j = int(y); float u = x - i, v = y - j; size_t o = (size_t(s) * N + j) * N + i;
    return mix(mix(q[o], q[o + 1], u), mix(q[o + N], q[o + N + 1], u), v);
  }
};

struct World {
  string dir; RTCDevice dev; vector<Mat> mats; std::unordered_map<int, std::unique_ptr<Geo>> geos; std::unordered_map<int, std::unique_ptr<Tex>> texs; std::unordered_map<int, std::unique_ptr<Sky>> skies;
  Tex* tex(int i) { if (i < 0) return nullptr; auto& t = texs[i]; if (!t) { t = std::make_unique<Tex>(); t->load(dir + "/tex/" + std::to_string(i) + ".bin"); } return t.get(); }
  Sky* sky(int i) { auto& t = skies[i]; if (!t) { t = std::make_unique<Sky>(); t->load(dir + "/sky/" + std::to_string(i) + ".bin"); } return t.get(); }
  void materials() {
    mats.clear(); std::ifstream in(dir + "/materials.txt"); string line;
    while (std::getline(in, line)) { std::istringstream s(line); Mat m; int id, two; s >> id >> m.kind >> m.map >> m.emi >> m.win >> m.col.x >> m.col.y >> m.col.z >> m.emit.x >> m.emit.y >> m.emit.z >> m.cut >> m.opacity >> two >> m.cells.x >> m.cells.y >> m.room.x >> m.room.y >> m.room.z >> m.name; m.two = two; if (id >= int(mats.size())) mats.resize(id + 1); mats[id] = m; tex(m.map); tex(m.emi); tex(m.win); }
  }
  static void leaf(const RTCFilterFunctionNArguments* a);
  Geo* geo(int id, int mat, bool build);
};
