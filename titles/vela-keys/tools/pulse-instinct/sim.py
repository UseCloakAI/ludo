"""LGE: Pulse Instinct — training sim.

A batched, numba-compiled copy of the game's ragdoll (lowtide/game/rig.js `Ragdoll`):
the same 19 points, masses, radii, sticks, minimum-distance limits, joint limits,
ground friction, 90 Hz substep and 8 Gauss-Seidel iterations, in the same order.
Flat ground only (no buildings or cars): the policy only has to learn the body.

On top of it sits the Pulse Instinct actuation layer (mirrored line for line in
lowtide/game/pulse/instinct.js): 16 joint targets -> PD "muscles" that push a
child point and pull an anchor point (internal force pair, so a body can't
levitate or scoot itself), each muscle group capped by a strength that
injuries (per part), pain and blood loss turn down.
"""
import math
import numpy as np
from numba import njit, prange

H = 1.0 / 90.0
ITER = 8
MU_S, MU_K = 0.76, 0.52
SUB = 3                      # substeps per control step -> 30 Hz policy

PTS = ["hips", "spine", "chest", "neck", "top",
       "shL", "elL", "haL", "shR", "elR", "haR",
       "thL", "knL", "anL", "toL", "thR", "knR", "anR", "toR"]
I = {n: i for i, n in enumerate(PTS)}
NP = len(PTS)
MASS = dict(hips=9.0, spine=6.5, chest=7.5, neck=3.0, top=4.5, shL=2.2, shR=2.2, elL=1.4, elR=1.4,
            haL=0.65, haR=0.65, thL=5.0, thR=5.0, knL=3.0, knR=3.0, anL=1.2, anR=1.2, toL=0.4, toR=0.4)
RADD = dict(hips=0.13, spine=0.125, chest=0.13, neck=0.10, top=0.11, shL=0.085, shR=0.085, knL=0.07, knR=0.07)
STICKS = [("hips", "spine"), ("spine", "chest"), ("chest", "neck"), ("neck", "top"),
          ("chest", "shL"), ("chest", "shR"), ("neck", "shL"), ("neck", "shR"), ("shL", "shR"),
          ("spine", "shL"), ("spine", "shR"),
          ("hips", "thL"), ("hips", "thR"), ("thL", "thR"), ("spine", "thL"), ("spine", "thR"),
          ("shL", "elL"), ("elL", "haL"), ("shR", "elR"), ("elR", "haR"),
          ("thL", "knL"), ("knL", "anL"), ("anL", "toL"), ("knL", "toL"),
          ("thR", "knR"), ("knR", "anR"), ("anR", "toR"), ("knR", "toR")]
MINS = [("hips", "chest", 0.84), ("spine", "neck", 0.84), ("hips", "neck", 0.76),
        ("chest", "top", 0.82), ("shL", "top", 0.78), ("shR", "top", 0.78),
        ("thL", "shL", 0.74), ("thR", "shR", 0.74),
        ("thL", "anL", 0.48), ("thR", "anR", 0.48),
        ("shL", "haL", 0.36), ("shR", "haR", 0.36),
        ("knL", "knR", 0.14), ("anL", "anR", 0.12),
        ("elL", "spine", 0.18), ("elR", "spine", 0.18)]
ZONES = {"head": ["top", "neck"], "neck": ["neck", "top", "chest"], "chest": ["chest", "spine", "shL", "shR"],
         "pelvis": ["hips", "spine", "thL", "thR"], "armL": ["elL", "shL", "haL"], "armR": ["elR", "shR", "haR"],
         "legL": ["knL", "thL", "anL"], "legR": ["knR", "thR", "anR"]}
ZONE_NAMES = list(ZONES)

IM = np.array([1.0 / MASS[n] for n in PTS])
RAD = np.array([RADD.get(n, 0.06) for n in PTS])
ST = np.array([[I[a], I[b]] for a, b in STICKS], np.int64)
MN = np.array([[I[a], I[b]] for a, b, _ in MINS], np.int64)
MNK = np.array([k for _, _, k in MINS])
ZN = np.full((len(ZONES), 4), -1, np.int64)
for zi, z in enumerate(ZONES.values()):
    for k, n in enumerate(z): ZN[zi, k] = I[n]

# ---- muscles (the action space). Mirrored in instinct.js MUSCLES ----
# kind 0 = ball joint aimed by two angles in a parent frame, kind 1 = hinge by distance
# ball joints push back on the joint point itself (reacting on the parent's far point
# feeds back into the parent frame and shakes the body apart)
# frame 0 = pelvis (hips/spine/thL/thR), 1 = ribcage (spine/neck/shL/shR)
# (name, kind, joint, child, anchor, frame, side, lo1, hi1, lo2, hi2, stiff, damp, fmax, group)
# stiff = share of the target error closed per substep, damp = share of relative velocity bled per substep, fmax in N
# angles: a1 = pitch / flexion (forward +), a2 = roll / abduction (outward +); hinge: bend angle
# group: 0 torso, 1 neck, 2 armL, 3 armR, 4 legL, 5 legR
MUSCLES = [
    ("waist",     0, "spine", "chest", "spine",  0,  0, -0.35, 1.20, -0.45, 0.45, 0.30, 0.12, 900.0, 0),
    ("neck",      0, "neck",  "top",   "neck",  1,  0, -0.60, 0.80, -0.50, 0.50, 0.25, 0.12, 160.0, 1),
    ("shoulderL", 0, "shL",   "elL",   "shL",   1, -1, -0.80, 2.80, -0.20, 2.60, 0.22, 0.10, 220.0, 2),
    ("shoulderR", 0, "shR",   "elR",   "shR",   1,  1, -0.80, 2.80, -0.20, 2.60, 0.22, 0.10, 220.0, 3),
    ("elbowL",    1, "elL",   "haL",   "shL",   1, -1,  0.05, 2.40,  0.00, 0.00, 0.25, 0.10, 160.0, 2),
    ("elbowR",    1, "elR",   "haR",   "shR",   1,  1,  0.05, 2.40,  0.00, 0.00, 0.25, 0.10, 160.0, 3),
    ("hipL",      0, "thL",   "knL",   "thL",   0, -1, -0.50, 1.80, -0.35, 0.70, 0.35, 0.12, 1400.0, 4),
    ("hipR",      0, "thR",   "knR",   "thR",   0,  1, -0.50, 1.80, -0.35, 0.70, 0.35, 0.12, 1400.0, 5),
    ("kneeL",     1, "knL",   "anL",   "thL",   0, -1,  0.02, 2.20,  0.00, 0.00, 0.45, 0.12, 2200.0, 4),
    ("kneeR",     1, "knR",   "anR",   "thR",   0,  1,  0.02, 2.20,  0.00, 0.00, 0.45, 0.12, 2200.0, 5),
]
NA = sum(2 if m[1] == 0 else 1 for m in MUSCLES)   # 16
MU_I = np.array([[m[1], I[m[2]], I[m[3]], I[m[4]], m[5], m[6], m[14]] for m in MUSCLES], np.int64)
MU_F = np.array([[m[7], m[8], m[9], m[10], m[11], m[12], m[13]] for m in MUSCLES])
NG = 6
# injury vector layout (observation + strength): torso, neck, armL, armR, legL, legR, pain, bloodLoss
NINJ = 8
NOBS = 3 * NP + 3 * NP + 6 + 4 + NINJ + NA     # 148


# ---------------- standing pose (from ps1char_geo.js computeMetrics, arms down) ----------------
def stand_pose(h=0.55, male=0.5, mus=0.55, wt=0.45, arm_out=0.10):
    Hm = 1.57 + h * 0.39
    s = Hm / 1.829
    lerp = lambda a, b, t: a + (b - a) * t
    yAnkle, yKnee, yHip, yPelvis, yWaist = 0.047 * Hm, 0.288 * Hm, 0.528 * Hm, 0.558 * Hm, 0.622 * Hm
    yChest, yShould, yNeckB, yHeadP = 0.758 * Hm, 0.806 * Hm, 0.836 * Hm, 0.876 * Hm
    shX = (lerp(0.156, 0.192, male) + (mus - 0.5) * 0.022 + (wt - 0.5) * 0.010) * s
    armU, armF = 0.286 * s, 0.256 * s
    hipX = lerp(0.094, 0.090, male) * (1 + (wt - 0.5) * 0.08) * s
    zArm = -0.014 * s
    P = np.zeros((NP, 3))
    P[I["hips"]] = (0, yPelvis, 0.004 * s); P[I["spine"]] = (0, yWaist, 0.004 * s)
    P[I["chest"]] = (0, yChest, -0.006 * s); P[I["neck"]] = (0, yNeckB, -0.010 * s)
    head = np.array([0, yHeadP, -0.004 * s]); P[I["top"]] = head + (head - P[I["neck"]]) * 1.55
    for sg, S in ((1, "L"), (-1, "R")):
        sh = np.array([sg * shX, yShould, zArm]); P[I["sh" + S]] = sh
        d = np.array([sg * math.sin(arm_out), -math.cos(arm_out), 0.02])
        d /= np.linalg.norm(d)
        P[I["el" + S]] = sh + d * armU
        P[I["ha" + S]] = sh + d * (armU + armF) + np.array([0, 0, 0.04 * s])
        P[I["th" + S]] = (sg * hipX, yHip, 0.002 * s); P[I["kn" + S]] = (sg * hipX, yKnee, 0.006 * s)
        P[I["an" + S]] = (sg * hipX, yAnkle, -0.010 * s); P[I["to" + S]] = (sg * hipX, 0.018 * s, 0.095 * s)
    return P


def foot_radii(P):
    """Pulse Instinct stands on the skeleton's own foot: ankle/toe collision radii = their standing heights
    (rig.js uses 0.06 for both, which tips a standing foot ~30 deg toe-down). instinct.js attach() does the same."""
    r = RAD.copy()
    for n in ("anL", "anR"): r[I[n]] = max(0.03, P[I[n], 1])
    for n in ("toL", "toR"): r[I[n]] = max(0.015, P[I[n], 1])
    return r


def rest_lengths(P):
    st = np.array([max(0.04, np.linalg.norm(P[b] - P[a])) for a, b in ST])
    mn = np.array([max(0.04, np.linalg.norm(P[b] - P[a]) * k) for (a, b), k in zip(MN, MNK)])
    thigh = max(0.2, np.linalg.norm(P[I["thL"]] - P[I["knL"]]))
    arm = max(0.18, np.linalg.norm(P[I["shL"]] - P[I["elL"]]))
    return st, mn, thigh, arm


def muscle_rest(P):
    """Each muscle's rest target: ball joints = child direction in the parent frame (right, up, forward),
    hinges = bend angle. Pulse Instinct's action 0 holds this pose."""
    def frame(a0, a1, b0, b1):
        r = P[b1] - P[b0]; r /= np.linalg.norm(r)
        u = P[a1] - P[a0]; u /= np.linalg.norm(u)
        f = np.cross(u, r); f /= np.linalg.norm(f)
        return r, u, f
    fr = [frame(I["hips"], I["spine"], I["thL"], I["thR"]), frame(I["spine"], I["neck"], I["shL"], I["shR"])]
    R = np.zeros((len(MUSCLES), 3))
    for mi, m in enumerate(MUSCLES):
        j, c, a = P[I[m[2]]], P[I[m[3]]], P[I[m[4]]]
        if m[1] == 0:
            r, u, f = fr[m[5]]; d = (c - j) / np.linalg.norm(c - j)
            R[mi] = (d @ r, d @ u, d @ f)
        else:
            v1 = j - a; v2 = c - j
            R[mi, 0] = math.acos(np.clip(v1 @ v2 / np.linalg.norm(v1) / np.linalg.norm(v2), -1, 1))
    return R


MU_R = muscle_rest(stand_pose())


# ---------------- numba kernels ----------------
@njit(inline="always")
def _norm3(x, y, z, fx, fy, fz):
    l = math.sqrt(x * x + y * y + z * z)
    if l < 1e-3:
        return fx, fy, fz
    return x / l, y / l, z / l


@njit(inline="always")
def _fix(P, IMv, a, b, L, minonly):
    dx = P[b, 0] - P[a, 0]; dy = P[b, 1] - P[a, 1]; dz = P[b, 2] - P[a, 2]
    d = math.sqrt(dx * dx + dy * dy + dz * dz)
    if d == 0.0: d = 1e-6
    if minonly and d >= L: return
    wa = IMv[a]; wb = IMv[b]; k = (d - L) / d / (wa + wb)
    P[a, 0] += dx * k * wa; P[a, 1] += dy * k * wa; P[a, 2] += dz * k * wa
    P[b, 0] -= dx * k * wb; P[b, 1] -= dy * k * wb; P[b, 2] -= dz * k * wb


@njit(inline="always")
def _frame(P, a0, a1, b0, b1, fallback_f):
    # right = P[b1]-P[b0], up = P[a1]-P[a0], f = up x right   (rig.js joints() convention)
    rx, ry, rz = _norm3(P[b1, 0] - P[b0, 0], P[b1, 1] - P[b0, 1], P[b1, 2] - P[b0, 2], 1.0, 0.0, 0.0)
    ux, uy, uz = _norm3(P[a1, 0] - P[a0, 0], P[a1, 1] - P[a0, 1], P[a1, 2] - P[a0, 2], 0.0, 1.0, 0.0)
    fx = uy * rz - uz * ry; fy = uz * rx - ux * rz; fz = ux * ry - uy * rx
    fx, fy, fz = _norm3(fx, fy, fz, 0.0, 0.0, 1.0)
    return rx, ry, rz, ux, uy, uz, fx, fy, fz


@njit(inline="always")
def _hinge(P, a, m, b, sign, fx, fy, fz):
    lx = P[b, 0] - P[a, 0]; ly = P[b, 1] - P[a, 1]; lz = P[b, 2] - P[a, 2]
    L2 = lx * lx + ly * ly + lz * lz
    if L2 == 0.0: L2 = 1e-6
    t = ((P[m, 0] - P[a, 0]) * lx + (P[m, 1] - P[a, 1]) * ly + (P[m, 2] - P[a, 2]) * lz) / L2
    ox = P[m, 0] - (P[a, 0] + lx * t); oy = P[m, 1] - (P[a, 1] + ly * t); oz = P[m, 2] - (P[a, 2] + lz * t)
    fd = (ox * fx + oy * fy + oz * fz) * sign
    if fd < 0:
        k = -fd * 0.65
        P[m, 0] += fx * k * sign; P[m, 1] += fy * k * sign; P[m, 2] += fz * k * sign
        q = -k * sign * 0.2
        P[a, 0] += fx * q; P[a, 1] += fy * q; P[a, 2] += fz * q
        P[b, 0] += fx * q; P[b, 1] += fy * q; P[b, 2] += fz * q


@njit(inline="always")
def _joints(P, thigh, arm):
    # rig.js joints(): r from thighs, up = chest - hips
    rx, ry, rz = _norm3(P[15, 0] - P[11, 0], P[15, 1] - P[11, 1], P[15, 2] - P[11, 2], 1.0, 0.0, 0.0)
    ux, uy, uz = _norm3(P[2, 0] - P[0, 0], P[2, 1] - P[0, 1], P[2, 2] - P[0, 2], 0.0, 1.0, 0.0)
    fx = uy * rz - uz * ry; fy = uz * rx - ux * rz; fz = ux * ry - uy * rx
    fx, fy, fz = _norm3(fx, fy, fz, 0.0, 0.0, 1.0)
    _hinge(P, 11, 12, 13, 1.0, fx, fy, fz); _hinge(P, 15, 16, 17, 1.0, fx, fy, fz)
    _hinge(P, 5, 6, 7, -1.0, fx, fy, fz); _hinge(P, 8, 9, 10, -1.0, fx, fy, fz)
    for th, kn in ((11, 12), (15, 16)):
        back = (P[kn, 0] - P[th, 0]) * fx + (P[kn, 1] - P[th, 1]) * fy + (P[kn, 2] - P[th, 2]) * fz
        if back < -0.42 * thigh:
            k = (-0.42 * thigh - back) * 0.55
            P[kn, 0] += fx * k; P[kn, 1] += fy * k; P[kn, 2] += fz * k
    for sh, el in ((5, 6), (8, 9)):
        back = (P[el, 0] - P[sh, 0]) * fx + (P[el, 1] - P[sh, 1]) * fy + (P[el, 2] - P[sh, 2]) * fz
        if back < -0.58 * arm:
            k = (-0.58 * arm - back) * 0.45
            P[el, 0] += fx * k; P[el, 1] += fy * k; P[el, 2] += fz * k
    sp = (P[1, 0] - P[0, 0]) * fx + (P[1, 1] - P[0, 1]) * fy + (P[1, 2] - P[0, 2]) * fz
    if sp < -0.14:
        k = (-0.14 - sp) * 0.4
        P[1, 0] += fx * k; P[1, 1] += fy * k; P[1, 2] += fz * k


@njit(inline="always")
def _muscles(P, O, IMv, act, strength, MUI, MUF, out_effort, mode):
    """Pulse Instinct actuation. mode 0: damping pass (once per substep). mode 1: soft joint-target
    constraints (each solver iteration), moved as an internal pair: child toward target, anchor back."""
    pr = _frame(P, 0, 1, 11, 15, 0)      # pelvis: up = spine - hips, right = thR - thL
    rb = _frame(P, 1, 3, 5, 8, 0)        # ribcage: up = neck - spine, right = shR - shL
    k = 0
    eff = 0.0
    for mi in range(MUI.shape[0]):
        kind = MUI[mi, 0]; j = MUI[mi, 1]; c = MUI[mi, 2]; a = MUI[mi, 3]; fr = MUI[mi, 4]; side = MUI[mi, 5]; g = MUI[mi, 6]
        lo1 = MUF[mi, 0]; hi1 = MUF[mi, 1]; lo2 = MUF[mi, 2]; hi2 = MUF[mi, 3]; kp = MUF[mi, 4]; kd = MUF[mi, 5]; fmax = MUF[mi, 6] * strength[g]
        x1 = act[k]
        if x1 > 1.0: x1 = 1.0
        if x1 < -1.0: x1 = -1.0
        # map [-1,1] -> angles with 0 at the neutral standing pose (0 rad; hinges straight)
        if kind == 0:
            x2 = act[k + 1]
            if x2 > 1.0: x2 = 1.0
            if x2 < -1.0: x2 = -1.0
            k += 2
            t1 = x1 * hi1 if x1 > 0 else -x1 * lo1
            t2 = x2 * hi2 if x2 > 0 else -x2 * lo2
            if fr == 0:
                rx, ry, rz, ux, uy, uz, fx, fy, fz = pr
            else:
                rx, ry, rz, ux, uy, uz, fx, fy, fz = rb
            # start from the rest-pose direction in the parent frame, flex forward, then roll outward
            dr = MU_R[mi, 0]; du = MU_R[mi, 1]; df = MU_R[mi, 2]
            sg = 1.0
            if side == 0: t1 = -t1
            else: sg = float(side)
            c1 = math.cos(t1); s1 = math.sin(t1)
            u1 = du * c1 + df * s1; f1 = df * c1 - du * s1
            c2 = math.cos(t2); s2 = math.sin(t2)
            r2 = dr * c2 - sg * u1 * s2; u2 = u1 * c2 + sg * dr * s2
            dx = rx * r2 + ux * u2 + fx * f1; dy = ry * r2 + uy * u2 + fy * f1; dz = rz * r2 + uz * u2 + fz * f1
            L = math.sqrt((P[c, 0] - P[j, 0]) ** 2 + (P[c, 1] - P[j, 1]) ** 2 + (P[c, 2] - P[j, 2]) ** 2)
            tx = P[j, 0] + dx * L; ty = P[j, 1] + dy * L; tz = P[j, 2] + dz * L
            ex = tx - P[c, 0]; ey = ty - P[c, 1]; ez = tz - P[c, 2]
            vx = (P[c, 0] - O[c, 0]) - (P[j, 0] - O[j, 0]); vy = (P[c, 1] - O[c, 1]) - (P[j, 1] - O[j, 1]); vz = (P[c, 2] - O[c, 2]) - (P[j, 2] - O[j, 2])
        else:
            k += 1
            br = MU_R[mi, 0]
            beta = br + x1 * (hi1 - br) if x1 > 0 else br + x1 * (br - lo1)   # 0 = rest bend
            # hinge by distance joint-parent (a) .. child (c) through the middle point j
            u = math.sqrt((P[j, 0] - P[a, 0]) ** 2 + (P[j, 1] - P[a, 1]) ** 2 + (P[j, 2] - P[a, 2]) ** 2)
            w = math.sqrt((P[c, 0] - P[j, 0]) ** 2 + (P[c, 1] - P[j, 1]) ** 2 + (P[c, 2] - P[j, 2]) ** 2)
            Lt = math.sqrt(max(1e-6, u * u + w * w + 2.0 * u * w * math.cos(beta)))
            nx = P[c, 0] - P[a, 0]; ny = P[c, 1] - P[a, 1]; nz = P[c, 2] - P[a, 2]
            d = math.sqrt(nx * nx + ny * ny + nz * nz)
            if d < 1e-4: d = 1e-4
            nx /= d; ny /= d; nz /= d
            e = Lt - d
            ex = nx * e; ey = ny * e; ez = nz * e
            vr = ((P[c, 0] - O[c, 0]) - (P[a, 0] - O[a, 0])) * nx + ((P[c, 1] - O[c, 1]) - (P[a, 1] - O[a, 1])) * ny + ((P[c, 2] - O[c, 2]) - (P[a, 2] - O[a, 2])) * nz
            vx = nx * vr; vy = ny * vr; vz = nz * vr
        wc = IMv[c]; wa = IMv[a]; wt = wc + wa
        if mode == 0:
            # damping (once per substep, after integration): bleed relative velocity along the muscle
            dvx = -kd * vx; dvy = -kd * vy; dvz = -kd * vz
            O[c, 0] -= dvx * wc / wt; O[c, 1] -= dvy * wc / wt; O[c, 2] -= dvz * wc / wt
            O[a, 0] += dvx * wa / wt; O[a, 1] += dvy * wa / wt; O[a, 2] += dvz * wa / wt
            continue
        # soft constraint (every solver iteration): close a share of the error, capped by the muscle's force
        al = 1.0 - (1.0 - kp) ** (1.0 / ITER)
        Dx = ex * al; Dy = ey * al; Dz = ez * al
        Dm = math.sqrt(Dx * Dx + Dy * Dy + Dz * Dz)
        cap = fmax * wt * H * H / ITER
        if Dm > cap:
            sc = cap / Dm; Dx *= sc; Dy *= sc; Dz *= sc; Dm = cap
        full = MUF[mi, 6] * wt * H * H / ITER
        if full > 0: eff += (Dm / full) ** 2 / ITER
        P[c, 0] += Dx * wc / wt; P[c, 1] += Dy * wc / wt; P[c, 2] += Dz * wc / wt
        P[a, 0] -= Dx * wa / wt; P[a, 1] -= Dy * wa / wt; P[a, 2] -= Dz * wa / wt
    out_effort[0] += eff


@njit(inline="always")
def _substep(P, O, IMv, RADv, st_l, mn_l, thigh, arm, pen, act, strength, MUI, MUF, eff, brain):
    for i in range(19):
        vx = (P[i, 0] - O[i, 0]) * 0.996; vy = (P[i, 1] - O[i, 1]) * 0.996; vz = (P[i, 2] - O[i, 2]) * 0.996
        O[i, 0] = P[i, 0]; O[i, 1] = P[i, 1]; O[i, 2] = P[i, 2]
        P[i, 0] += vx; P[i, 1] += vy - 9.8 * H * H; P[i, 2] += vz
    if brain:
        _muscles(P, O, IMv, act, strength, MUI, MUF, eff, 0)
    for i in range(19): pen[i] = 0.0
    for it in range(ITER):
        for s in range(ST.shape[0]): _fix(P, IMv, ST[s, 0], ST[s, 1], st_l[s], False)
        for s in range(MN.shape[0]): _fix(P, IMv, MN[s, 0], MN[s, 1], mn_l[s], True)
        _joints(P, thigh, arm)
        if brain:
            _muscles(P, O, IMv, act, strength, MUI, MUF, eff, 1)
        for i in range(19):
            g = RADv[i]
            if P[i, 1] < g:
                pen[i] = max(pen[i], g - P[i, 1]); P[i, 1] = g
            elif P[i, 1] < g + 0.004:
                pen[i] = max(pen[i], 9.8 * H * H)
    for i in range(19):
        d = pen[i]
        if d <= 0: continue
        tx = P[i, 0] - O[i, 0]; tz = P[i, 2] - O[i, 2]; t = math.sqrt(tx * tx + tz * tz)
        if t < MU_S * d + 2e-4:
            P[i, 0] = O[i, 0]; P[i, 2] = O[i, 2]
        else:
            k = max(0.0, 1.0 - (MU_K * d + 1e-4) / t)
            P[i, 0] = O[i, 0] + tx * k; P[i, 2] = O[i, 2] + tz * k


@njit(inline="always")
def _kick(O, i, vx, vy, vz):
    O[i, 0] -= vx * H; O[i, 1] -= vy * H; O[i, 2] -= vz * H


@njit
def _impulse(P, O, IMv, px, py, pz, dx, dy, dz, force, zone):
    """rig.js impulse(): bone-targeted kick on the zone's points plus a falloff around the hit point."""
    hasz = zone >= 0
    if hasz:
        for k in range(4):
            idx = ZN[zone, k]
            if idx < 0: break
            mult = 1.15 if k == 0 else 0.65
            s = force * mult * min(1.6, math.sqrt(IMv[idx] * 4))
            _kick(O, idx, dx * s, dy * s, dz * s)
    for i in range(19):
        d = math.sqrt((P[i, 0] - px) ** 2 + (P[i, 1] - py) ** 2 + (P[i, 2] - pz) ** 2)
        k = max(0.0, 1.0 - d / 0.68)
        if k > 0:
            s = force * k * (0.55 if hasz else 1.0) * min(1.6, math.sqrt(IMv[i] * 4))
            _kick(O, i, dx * s, dy * s, dz * s)
