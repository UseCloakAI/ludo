// Small vector maths for the film renderer. Metres, Y up, linear light.
#pragma once
#include <algorithm>
#include <cmath>
#include <cstdint>
#include <cstring>
constexpr float PI = 3.14159265f;
struct V { float x, y, z; V(float a = 0) : x(a), y(a), z(a) {} V(float a, float b, float c) : x(a), y(b), z(c) {} float operator[](int i) const { return (&x)[i]; } float& operator[](int i) { return (&x)[i]; } };
struct U { float x, y; U(float a = 0) : x(a), y(a) {} U(float a, float b) : x(a), y(b) {} };
inline V operator+(V a, V b) { return {a.x + b.x, a.y + b.y, a.z + b.z}; }
inline V operator-(V a, V b) { return {a.x - b.x, a.y - b.y, a.z - b.z}; }
inline V operator*(V a, V b) { return {a.x * b.x, a.y * b.y, a.z * b.z}; }
inline V operator*(V a, float k) { return {a.x * k, a.y * k, a.z * k}; }
inline V operator*(float k, V a) { return a * k; }
inline V operator/(V a, float k) { return a * (1.f / k); }
inline V operator-(V a) { return {-a.x, -a.y, -a.z}; }
inline V& operator+=(V& a, V b) { return a = a + b; }
inline V& operator*=(V& a, V b) { return a = a * b; }
inline U operator+(U a, U b) { return {a.x + b.x, a.y + b.y}; }
inline U operator-(U a, U b) { return {a.x - b.x, a.y - b.y}; }
inline U operator*(U a, float k) { return {a.x * k, a.y * k}; }
inline float dot(V a, V b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
inline V cross(V a, V b) { return {a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x}; }
inline float len(V a) { return std::sqrt(dot(a, a)); }
inline V norm(V a) { float l = len(a); return l > 1e-12f ? a / l : V(0, 1, 0); }
inline float sat(float a) { return a < 0 ? 0 : a > 1 ? 1 : a; }
inline float sq(float a) { return a * a; }
inline float mix(float a, float b, float t) { return a + (b - a) * t; }
inline V mix(V a, V b, float t) { return a + (b - a) * t; }
inline float ramp(float a, float b, float x) { float t = sat((x - a) / (b - a)); return t * t * (3 - 2 * t); }
inline float fract(float x) { return x - std::floor(x); }
inline float lum(V a) { return a.x * .2126f + a.y * .7152f + a.z * .0722f; }
inline V reflect(V d, V n) { return d - n * (2 * dot(d, n)); }
inline void basis(V n, V& t, V& b) { float s = std::copysign(1.f, n.z), a = -1 / (s + n.z), c = n.x * n.y * a; t = {1 + s * n.x * n.x * a, s * c, -s * n.x}; b = {c, s + n.y * n.y * a, -n.y}; }
struct M34 { V a, b, c, p; V dir(V v) const { return a * v.x + b * v.y + c * v.z; } V pt(V v) const { return dir(v) + p; } };
inline V normalBy(const M34& m, V n) { return norm(cross(m.b, m.c) * n.x + cross(m.c, m.a) * n.y + cross(m.a, m.b) * n.z); }
inline uint32_t hashi(uint32_t x) { x ^= x >> 16; x *= 0x7feb352dU; x ^= x >> 15; x *= 0x846ca68bU; x ^= x >> 16; return x; }
inline float h2(int x, int y) { return (hashi(uint32_t(x) * 73856093u ^ hashi(uint32_t(y) * 19349663u)) >> 8) / 16777216.f; }
// value noise and a few octaves of it
inline float noise(float x, float y) { float i = std::floor(x), j = std::floor(y), u = x - i, v = y - j; u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v); int a = int(i), b = int(j); return mix(mix(h2(a, b), h2(a + 1, b), u), mix(h2(a, b + 1), h2(a + 1, b + 1), u), v); }
inline float fbm(float x, float y, int o) { float s = 0, a = .5f; for (; o--; a *= .5f, x = x * 2.03f + 7.1f, y = y * 2.03f + 3.7f) s += a * noise(x, y); return s; }
