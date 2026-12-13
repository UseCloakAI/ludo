"""LGE: Pulse Instinct: how often a model keeps its feet. python3 eval.py CKPT [--hits 1.0] [--injured 0.6] [--episodes 2000]
Runs whole 10 s episodes with the deterministic policy and reports the share that end on their feet; the same
with zero action (muscles hold the standing pose, no brain) for comparison."""
import argparse, numpy as np, torch
import env as E
from train import Agent, RunningNorm
from sim import NOBS, NA

ap = argparse.ArgumentParser(); ap.add_argument("ckpt"); ap.add_argument("--hits", type=float, default=1.0)
ap.add_argument("--injured", type=float, default=0.6); ap.add_argument("--episodes", type=int, default=2000); ap.add_argument("--seed", type=int, default=99)
a = ap.parse_args()
ck = torch.load(a.ckpt, weights_only=False); agent = Agent(ck["hidden"]); agent.load_state_dict(ck["agent"]); agent.eval()
mean, var, _ = ck["norm"]; mean = np.asarray(mean, np.float32); std = np.sqrt(np.asarray(var, np.float32)) + 1e-8

def run(brain):
    env = E.Env(1024, seed=a.seed); env.hit_scale = a.hits; env.inj_prob = a.injured
    o = env.obs
    up = fell = 0
    while up + fell < a.episodes:
        if brain:
            x = torch.as_tensor(np.clip((o - mean) / std, -8, 8), dtype=torch.float32)
            with torch.no_grad(): act = torch.tanh(agent.pi(x)).numpy()
        else: act = np.zeros((1024, NA), np.float32)
        o, r, d, info = env.step(act.astype(np.float32))
        fell += int(info[:, 0].sum()); up += int(info[:, 1].sum())
    return up / (up + fell)

print(f"hits x{a.hits}, injured {a.injured:.0%}: brain keeps its feet {run(True):.0%} of 10 s episodes, no brain {run(False):.0%}")
