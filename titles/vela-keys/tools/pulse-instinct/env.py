"""LGE: Pulse Instinct — batched training environment ("stay on your feet").

Each env is one character standing on flat ground. Every so often it takes a hit
(the game's own impulse(): bone-targeted kick + falloff, forces like real shots,
punches and shoves), and some hits leave an injury that weakens that body part's
muscles. Pain makes the muscles shake; blood loss drains everything. The policy
gets the body state in its own heading frame and outputs 16 joint targets 30x a second.

The episode ends when the head, torso or pelvis hits the ground or the hips sink
below half standing height: that's where LGE: Pulse Reflex (procedural) takes over in game.
"""
import math
import numpy as np
from numba import njit, prange
import sim
from sim import (H, SUB, NP, NA, NOBS, NINJ, NG, IM, RAD, ST, MN, MU_I, MU_F,
                 _substep, _impulse, _frame, stand_pose, rest_lengths, foot_radii)

EP_LEN = 300                       # 10 s at 30 Hz
SMOOTH = 0.5                       # applied action moves this far toward the new one per decision (the game does the same)
RATE_W = 0.05                      # penalty on how far each new action jumps from the applied one
VEL0 = 0.15                        # start drift (m/s)
ZONE_GROUP = np.array([1, 1, 0, 0, 2, 3, 4, 5], np.int64)   # head neck chest pelvis armL armR legL legR -> group
TORSO_PTS = np.array([0, 1, 2, 3, 4, 5, 8], np.int64)       # touching the ground = down
POSE_W = np.ones(NP); POSE_W[[4, 7, 10]] = 0.5; POSE_W[[14, 18]] = 0.5; POSE_W[0] = 0.0


def make_bank(n=512, seed=0):
    """Pre-built body shapes (heights / builds) to sample at reset."""
    rng = np.random.default_rng(seed)
    P0 = np.zeros((n, NP, 3)); ST_L = np.zeros((n, len(ST))); MN_L = np.zeros((n, len(MN)))
    TH = np.zeros(n); AR = np.zeros(n); RB = np.zeros((n, NP))
    for b in range(n):
        P = stand_pose(h=rng.uniform(0, 1), male=rng.uniform(0, 1), mus=rng.uniform(0.2, 0.9),
                       wt=rng.uniform(0.1, 0.9), arm_out=rng.uniform(0.04, 0.2))
        st, mn, th, ar = rest_lengths(P)
        rb = foot_radii(P)
        P[:, 1] += max(0.0, np.max(rb - P[:, 1]))
        P0[b] = P; ST_L[b] = st; MN_L[b] = mn; TH[b] = th; AR[b] = ar; RB[b] = rb
    return P0, ST_L, MN_L, TH, AR, RB


@njit(inline="always")
def _heading(P):
    rx, ry, rz, ux, uy, uz, fx, fy, fz = _frame(P, 0, 1, 11, 15, 0)
    l = math.sqrt(fx * fx + fz * fz)
    if l < 1e-3:   # pelvis pointing straight up/down: use the thighs
        hx = -rz; hz = rx; l = math.sqrt(hx * hx + hz * hz)
        if l < 1e-6: return 0.0, 1.0
        return hx / l, hz / l
    return fx / l, fz / l


@njit(inline="always")
def _local(P, hx, hz, i, ox, oz):
    dx = P[i, 0] - ox; dz = P[i, 2] - oz
    return -hz * dx + hx * dz, hx * dx + hz * dz    # (right, forward); right = (-hz, 0, hx)


@njit
def _observe(P, O, pen, strength, pain, blood, prev, out):
    hx, hz = _heading(P)
    ox = P[0, 0]; oz = P[0, 2]
    k = 0
    for i in range(NP):
        r, f = _local(P, hx, hz, i, ox, oz)
        out[k] = r; out[k + 1] = P[i, 1]; out[k + 2] = f; k += 3
    for i in range(NP):
        vx = (P[i, 0] - O[i, 0]) / H; vy = (P[i, 1] - O[i, 1]) / H; vz = (P[i, 2] - O[i, 2]) / H
        out[k] = -hz * vx + hx * vz; out[k + 1] = vy; out[k + 2] = hx * vx + hz * vz; k += 3
    pr = _frame(P, 0, 1, 11, 15, 0); rb = _frame(P, 1, 3, 5, 8, 0)
    for fr in (pr, rb):
        ux = fr[3]; uy = fr[4]; uz = fr[5]
        out[k] = -hz * ux + hx * uz; out[k + 1] = uy; out[k + 2] = hx * ux + hz * uz; k += 3
    for i in (13, 14, 17, 18):
        out[k] = 1.0 if pen[i] > 0 else 0.0; k += 1
    for g in range(NG):
        out[k] = strength[g]; k += 1
    out[k] = pain; out[k + 1] = blood; k += 2
    for a in range(NA):
        out[k] = prev[a]; k += 1


@njit
def _reset_one(e, P, O, PB, ST_B, MN_B, TH_B, AR_B, RB_B, body, stl, mnl, thigh, arm, ref,
               strength, pain, blood, injr, hit_t, t, prev, inj_prob):
    b = np.random.randint(PB.shape[0]); body[e] = b
    yaw = np.random.uniform(-math.pi, math.pi); c = math.cos(yaw); s = math.sin(yaw)
    x0 = np.random.uniform(-50, 50); z0 = np.random.uniform(-50, 50)
    vx = np.random.normal(0, VEL0); vz = np.random.normal(0, VEL0)
    for i in range(NP):
        px = PB[b, i, 0]; pz = PB[b, i, 2]
        P[e, i, 0] = x0 + c * px + s * pz; P[e, i, 1] = PB[b, i, 1]; P[e, i, 2] = z0 - s * px + c * pz
        for a in range(3): ref[e, i, a] = PB[b, i, a]
        O[e, i, 0] = P[e, i, 0] - vx * H; O[e, i, 1] = P[e, i, 1]; O[e, i, 2] = P[e, i, 2] - vz * H
    for s_ in range(stl.shape[1]): stl[e, s_] = ST_B[b, s_]
    for s_ in range(mnl.shape[1]): mnl[e, s_] = MN_B[b, s_]
    thigh[e] = TH_B[b]; arm[e] = AR_B[b]
    for g in range(NG): injr[e, g] = 0.0
    pain[e] = 0.0; blood[e] = 0.0
    if np.random.random() < inj_prob:
        n = np.random.randint(1, 3)
        for _ in range(n):
            g = np.random.randint(NG)
            injr[e, g] = min(0.75, injr[e, g] + np.random.uniform(0.25, 0.75))
        pain[e] = np.random.uniform(0, 1); blood[e] = np.random.uniform(0, 0.6) if np.random.random() < 0.5 else 0.0
    _strength(e, injr, pain, blood, strength)
    hit_t[e] = np.random.exponential(1.2) + 0.3
    t[e] = 0
    for a in range(NA): prev[e, a] = 0.0


@njit(inline="always")
def _strength(e, injr, pain, blood, strength):
    base = (1.0 - 0.6 * blood[e]) * (1.0 - 0.15 * pain[e])
    for g in range(NG): strength[e, g] = base * (1.0 - injr[e, g])


@njit(parallel=True)
def step_all(act, P, O, pen, PB, ST_B, MN_B, TH_B, AR_B, RB_B, body, stl, mnl, thigh, arm, ref,
             strength, pain, blood, injr, hit_t, t, prev, obs, obs_last, rew, done, info,
             hit_scale, inj_prob, brain_on):
    N = P.shape[0]
    for e in prange(N):
        a = np.empty(NA); ap = np.empty(NA)
        for k in range(NA):
            ap[k] = prev[e, k] + SMOOTH * (act[e, k] - prev[e, k])   # smoothed: a policy that flips each decision shakes on screen
            a[k] = ap[k] + np.random.normal(0.0, 0.12 * pain[e]) if pain[e] > 0 else ap[k]
        eff = np.zeros(1)
        # a hit lands
        hit_t[e] -= SUB * H
        if hit_t[e] <= 0 and hit_scale > 0:
            hit_t[e] = np.random.exponential(1.6) + 0.5
            zone = np.random.randint(8)
            ip = sim.ZN[zone, 0]
            ang = np.random.uniform(-math.pi, math.pi)
            dx = math.cos(ang); dz = math.sin(ang); dy = np.random.uniform(-0.2, 0.25)
            l = math.sqrt(dx * dx + dy * dy + dz * dz); dx /= l; dy /= l; dz /= l
            force = hit_scale * np.random.uniform(0.6, 4.5)
            _impulse(P[e], O[e], IM, P[e, ip, 0], P[e, ip, 1], P[e, ip, 2], dx, dy, dz, force, zone)
            if np.random.random() < inj_prob * 0.4:
                g = ZONE_GROUP[zone]
                injr[e, g] = min(0.85, injr[e, g] + np.random.uniform(0.15, 0.5))
                pain[e] = min(1.0, pain[e] + np.random.uniform(0.2, 0.6))
                _strength(e, injr, pain, blood, strength)
        for s in range(SUB):
            _substep(P[e], O[e], IM, RB_B[body[e]], stl[e], mnl[e], thigh[e], arm[e], pen[e], a, strength[e],
                     MU_I, MU_F, eff, brain_on)
        t[e] += 1
        # ---- reward ----
        hx, hz = _heading(P[e])
        ox = P[e, 0, 0]; oz = P[e, 0, 2]
        err = 0.0
        for i in range(1, NP):
            r, f = _local(P[e], hx, hz, i, ox, oz)
            rr = ref[e, i, 0] - ref[e, 0, 0]; rf = ref[e, i, 2] - ref[e, 0, 2]
            ry = ref[e, i, 1] - ref[e, 0, 1]; y = P[e, i, 1] - P[e, 0, 1]
            err += POSE_W[i] * ((r + rr) ** 2 + (y - ry) ** 2 + (f - rf) ** 2)   # local right = -x in the rest pose
        r_pose = math.exp(-3.0 * err)
        dh = P[e, 0, 1] - ref[e, 0, 1]
        r_h = math.exp(-25.0 * dh * dh)
        rb = _frame(P[e], 1, 3, 5, 8, 0)
        r_up = math.exp(-4.0 * (1.0 - rb[4]))
        # centre of mass over the feet
        cx = 0.0; cz = 0.0; cvx = 0.0; cvz = 0.0; m = 0.0
        for i in range(NP):
            mi = 1.0 / IM[i]; m += mi
            cx += P[e, i, 0] * mi; cz += P[e, i, 2] * mi
            cvx += (P[e, i, 0] - O[e, i, 0]) * mi; cvz += (P[e, i, 2] - O[e, i, 2]) * mi
        cx /= m; cz /= m; cvx /= m * H; cvz /= m * H
        sx = 0.25 * (P[e, 13, 0] + P[e, 14, 0] + P[e, 17, 0] + P[e, 18, 0])
        sz = 0.25 * (P[e, 13, 2] + P[e, 14, 2] + P[e, 17, 2] + P[e, 18, 2])
        dc = (cx - sx) ** 2 + (cz - sz) ** 2
        r_com = math.exp(-40.0 * dc)
        r_v = math.exp(-1.5 * (cvx * cvx + cvz * cvz))
        da = 0.0
        for k in range(NA): da += (act[e, k] - prev[e, k]) ** 2
        r = 0.25 * r_pose + 0.2 * r_h + 0.2 * r_up + 0.2 * r_com + 0.15 * r_v - 0.01 * eff[0] / SUB - RATE_W * da / NA
        # ---- down? ----
        fell = False
        for q in range(TORSO_PTS.shape[0]):
            if pen[e, TORSO_PTS[q]] > 0: fell = True
        if P[e, 0, 1] < 0.5 * ref[e, 0, 1]: fell = True
        bad = False
        for i in range(NP):
            for c in range(3):
                if not math.isfinite(P[e, i, c]): bad = True
        if bad: fell = True
        info[e, 0] = 1.0 if fell else 0.0
        info[e, 1] = 1.0 if (t[e] >= EP_LEN and not fell) else 0.0
        info[e, 2] = r_pose; info[e, 3] = r_com; info[e, 4] = eff[0] / SUB
        rew[e] = 0.0 if fell else r
        done[e] = 1.0 if (fell or t[e] >= EP_LEN) else 0.0
        for k in range(NA): prev[e, k] = ap[k]
        if done[e] > 0:
            _observe(P[e], O[e], pen[e], strength[e], pain[e], blood[e], prev[e], obs_last[e])
            _reset_one(e, P, O, PB, ST_B, MN_B, TH_B, AR_B, RB_B, body, stl, mnl, thigh, arm, ref,
                       strength, pain, blood, injr, hit_t, t, prev, inj_prob)
        _observe(P[e], O[e], pen[e], strength[e], pain[e], blood[e], prev[e], obs[e])


class Env:
    def __init__(self, n, seed=0, bank=None):
        np.random.seed(seed)
        self.n = n
        self.PB, self.ST_B, self.MN_B, self.TH_B, self.AR_B, self.RB_B = bank or make_bank(512, seed)
        self.P = np.zeros((n, NP, 3)); self.O = np.zeros((n, NP, 3)); self.pen = np.zeros((n, NP))
        self.body = np.zeros(n, np.int64); self.stl = np.zeros((n, len(ST))); self.mnl = np.zeros((n, len(MN)))
        self.thigh = np.zeros(n); self.arm = np.zeros(n); self.ref = np.zeros((n, NP, 3))
        self.strength = np.ones((n, NG)); self.pain = np.zeros(n); self.blood = np.zeros(n); self.injr = np.zeros((n, NG))
        self.hit_t = np.zeros(n); self.t = np.zeros(n, np.int64); self.prev = np.zeros((n, NA))
        self.obs = np.zeros((n, NOBS)); self.obs_last = np.zeros((n, NOBS)); self.rew = np.zeros(n); self.done = np.zeros(n); self.info = np.zeros((n, 5))
        self.hit_scale = 1.0; self.inj_prob = 0.5; self.brain = True
        _init_all(self.P, self.O, self.PB, self.ST_B, self.MN_B, self.TH_B, self.AR_B, self.RB_B, self.body, self.stl, self.mnl,
                  self.thigh, self.arm, self.ref, self.strength, self.pain, self.blood, self.injr, self.hit_t, self.t,
                  self.prev, self.inj_prob)
        # random start times so episodes don't all end together
        self.t[:] = np.random.randint(0, EP_LEN, n)
        self.act = np.zeros((n, NA))

    def step(self, act):
        self.act[:] = act
        step_all(self.act, self.P, self.O, self.pen, self.PB, self.ST_B, self.MN_B, self.TH_B, self.AR_B, self.RB_B, self.body,
                 self.stl, self.mnl, self.thigh, self.arm, self.ref, self.strength, self.pain, self.blood, self.injr,
                 self.hit_t, self.t, self.prev, self.obs, self.obs_last, self.rew, self.done, self.info,
                 self.hit_scale, self.inj_prob, self.brain)
        return self.obs, self.rew, self.done, self.info


@njit(parallel=True)
def _init_all(P, O, PB, ST_B, MN_B, TH_B, AR_B, RB_B, body, stl, mnl, thigh, arm, ref, strength, pain, blood, injr,
              hit_t, t, prev, inj_prob):
    for e in prange(P.shape[0]):
        _reset_one(e, P, O, PB, ST_B, MN_B, TH_B, AR_B, RB_B, body, stl, mnl, thigh, arm, ref,
                   strength, pain, blood, injr, hit_t, t, prev, inj_prob)
