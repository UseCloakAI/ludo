"""Reference rollout for check.mjs: one body, no hits, the trained policy (mean action), N decisions.
    python3 ref_run.py ckpt.pt out.json [steps] [height]"""
import sys, json, numpy as np, torch
import sim, env as E
from train import Agent
ck = torch.load(sys.argv[1], weights_only=False)
ag = Agent(ck["hidden"]); ag.load_state_dict(ck["agent"]); ag.eval()
mean, var, _ = ck["norm"]
steps = int(sys.argv[3]) if len(sys.argv) > 3 else 60
P = sim.stand_pose(h=float(sys.argv[4]) if len(sys.argv) > 4 else 0.55)
rb = sim.foot_radii(P); P[:, 1] += max(0.0, np.max(rb - P[:, 1]))
st, mn, th, ar = sim.rest_lengths(P)
P0 = P.copy(); O = P.copy(); pen = np.zeros(19); eff = np.zeros(1)
prev = np.zeros(sim.NA); obs = np.zeros(sim.NOBS); strength = np.ones(6)
hips = []; acts = []
for k in range(steps):
    E._observe(P, O, pen, strength, 0.0, 0.0, prev, obs)
    o = np.clip((obs - mean) / np.sqrt(var + 1e-8), -8, 8).astype(np.float32)
    with torch.no_grad(): a = torch.tanh(ag.pi(torch.from_numpy(o))).numpy().astype(np.float64)
    a = prev + ck.get("smooth", 1.0) * (a - prev)   # the same smoothing the game applies
    for s in range(sim.SUB):
        sim._substep(P, O, sim.IM, rb, st, mn, th, ar, pen, a, strength, sim.MU_I, sim.MU_F, eff, True)
    prev = a.copy(); hips.append(P[0].tolist()); acts.append(a[:4].tolist())
json.dump(dict(P0=P0.tolist(), hips=hips, acts=acts), open(sys.argv[2], "w"))
print("py hips y:", [round(h[1], 3) for h in hips[::10]])
