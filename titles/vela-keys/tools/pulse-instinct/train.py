"""LGE: Pulse Instinct — PPO trainer (CPU only, no paid compute).

    python3 train.py light            # Chromebook model: 148-64-64-16
    python3 train.py heavy            # stronger machines: 148-256-256-256-16
    python3 train.py light --minutes 60 --out runs/light

Reproducible: fixed seeds, every setting below, writes checkpoints + a log every
update. Resume with --resume runs/light/ckpt.pt. Export with export.py.
"""
import argparse, json, math, os, time
import numpy as np
import torch
import torch.nn as nn
import env as E
from sim import NA, NOBS

SIZES = {"light": [64, 64], "heavy": [256, 256, 256]}


class RunningNorm:
    def __init__(self, n):
        self.mean = np.zeros(n); self.var = np.ones(n); self.count = 1e-4

    def update(self, x):
        bm, bv, bc = x.mean(0), x.var(0), x.shape[0]
        d = bm - self.mean; tot = self.count + bc
        self.mean = self.mean + d * bc / tot
        self.var = (self.var * self.count + bv * bc + d * d * self.count * bc / tot) / tot
        self.count = tot

    def __call__(self, x):
        return np.clip((x - self.mean) / np.sqrt(self.var + 1e-8), -8, 8)


def mlp(sizes, act=nn.ELU, out_gain=0.01):
    L = []
    for i in range(len(sizes) - 1):
        lin = nn.Linear(sizes[i], sizes[i + 1])
        last = i == len(sizes) - 2
        nn.init.orthogonal_(lin.weight, out_gain if last else math.sqrt(2)); nn.init.zeros_(lin.bias)
        L.append(lin)
        if not last: L.append(act())
    return nn.Sequential(*L)


class Agent(nn.Module):
    def __init__(self, hidden):
        super().__init__()
        self.pi = mlp([NOBS] + hidden + [NA])
        self.v = mlp([NOBS] + [max(128, h) for h in hidden] + [1], out_gain=1.0)
        self.logstd = nn.Parameter(torch.full((NA,), -0.9))

    def dist(self, o):
        mu = torch.tanh(self.pi(o))
        return torch.distributions.Normal(mu, self.logstd.exp())


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("size", choices=list(SIZES))
    ap.add_argument("--minutes", type=float, default=60)
    ap.add_argument("--envs", type=int, default=1024)
    ap.add_argument("--horizon", type=int, default=32)
    ap.add_argument("--seed", type=int, default=7)
    ap.add_argument("--out", default=None)
    ap.add_argument("--resume", default=None)
    ap.add_argument("--curr", type=float, default=None)
    ap.add_argument("--gate", type=float, default=0.5)   # mean step reward needed before hits get harder
    a = ap.parse_args()
    out = a.out or f"runs/{a.size}"
    os.makedirs(out, exist_ok=True)
    torch.manual_seed(a.seed); np.random.seed(a.seed)
    torch.set_num_threads(4)
    env = E.Env(a.envs, seed=a.seed)
    agent = Agent(SIZES[a.size])
    opt = torch.optim.Adam(agent.parameters(), lr=3e-4)
    norm = RunningNorm(NOBS)
    it0, curr = 0, 0.15
    if a.resume:
        ck = torch.load(a.resume, weights_only=False)
        agent.load_state_dict(ck["agent"]); opt.load_state_dict(ck["opt"])
        norm.mean, norm.var, norm.count = ck["norm"]; it0 = ck["it"]; curr = ck["curr"]
    if a.curr is not None: curr = a.curr   # e.g. ease the hits back down when fine-tuning under a changed env
    gamma, lam, clip, epochs, mb = 0.97, 0.95, 0.2, 5, 4096
    N, T = a.envs, a.horizon
    obs, *_ = env.step(np.zeros((N, NA)))
    log = open(os.path.join(out, "log.jsonl"), "a")
    t_start = time.time(); it = it0; best = -1e9
    ep_ret = np.zeros(N); ep_len = np.zeros(N); fin_ret, fin_len, fin_fell = [], [], []
    while time.time() - t_start < a.minutes * 60:
        env.hit_scale = curr; env.inj_prob = min(0.6, curr * 0.6)
        B_o = np.zeros((T, N, NOBS), np.float32); B_a = np.zeros((T, N, NA), np.float32)
        B_lp = np.zeros((T, N), np.float32); B_r = np.zeros((T, N), np.float32)
        B_d = np.zeros((T, N), np.float32); B_v = np.zeros((T + 1, N), np.float32); B_boot = np.zeros((T, N), np.float32)
        norm.update(obs)
        for t in range(T):
            o = norm(obs).astype(np.float32)
            with torch.no_grad():
                ot = torch.from_numpy(o); d = agent.dist(ot); act = d.sample()
                lp = d.log_prob(act).sum(-1); v = agent.v(ot).squeeze(-1)
            B_o[t] = o; B_a[t] = act.numpy(); B_lp[t] = lp.numpy(); B_v[t] = v.numpy()
            obs, rew, done, info = env.step(np.clip(act.numpy(), -1, 1).astype(np.float64))
            obs = obs.copy()
            B_r[t] = rew; B_d[t] = done
            timeout = (done > 0) & (info[:, 1] > 0)
            if timeout.any():
                with torch.no_grad():
                    B_boot[t, timeout] = agent.v(torch.from_numpy(norm(env.obs_last[timeout]).astype(np.float32))).squeeze(-1).numpy()
            ep_ret += rew; ep_len += 1
            for e in np.where(done > 0)[0]:
                fin_ret.append(ep_ret[e]); fin_len.append(ep_len[e]); fin_fell.append(info[e, 0]); ep_ret[e] = 0; ep_len[e] = 0
        with torch.no_grad():
            B_v[T] = agent.v(torch.from_numpy(norm(obs).astype(np.float32))).squeeze(-1).numpy()
        adv = np.zeros((T, N), np.float32); g = 0
        for t in reversed(range(T)):
            nv = B_v[t + 1] * (1 - B_d[t]) + gamma * 0 + B_boot[t] * B_d[t]
            delta = B_r[t] + gamma * nv - B_v[t]
            g = delta + gamma * lam * (1 - B_d[t]) * g
            adv[t] = g
        ret = adv + B_v[:T]
        fo = torch.from_numpy(B_o.reshape(-1, NOBS)); fa = torch.from_numpy(B_a.reshape(-1, NA))
        flp = torch.from_numpy(B_lp.reshape(-1)); fadv = torch.from_numpy(adv.reshape(-1)); fret = torch.from_numpy(ret.reshape(-1))
        fadv = (fadv - fadv.mean()) / (fadv.std() + 1e-8)
        n = fo.shape[0]
        for _ in range(epochs):
            perm = torch.randperm(n)
            for s in range(0, n, mb):
                idx = perm[s:s + mb]
                d = agent.dist(fo[idx]); lp = d.log_prob(fa[idx]).sum(-1)
                ratio = (lp - flp[idx]).exp()
                l1 = ratio * fadv[idx]; l2 = ratio.clamp(1 - clip, 1 + clip) * fadv[idx]
                lpi = -torch.min(l1, l2).mean()
                lv = 0.5 * (agent.v(fo[idx]).squeeze(-1) - fret[idx]).pow(2).mean()
                loss = lpi + lv - 0.0 * d.entropy().sum(-1).mean()
                opt.zero_grad(); loss.backward(); nn.utils.clip_grad_norm_(agent.parameters(), 1.0); opt.step()
        with torch.no_grad(): agent.logstd.clamp_(-2.5, -0.5)
        it += 1
        if fin_len:
            ml = float(np.mean(fin_len[-2000:])); fr = float(np.mean(fin_fell[-2000:]))
            # curriculum: harder hits and more injuries once they mostly stay up
            # ...and stay up well (a squat that merely avoids the ground doesn't count: mean reward over the gate)
            if ml > 0.7 * E.EP_LEN and fr < 0.35 and float(B_r.mean()) > a.gate: curr = min(1.0, curr + 0.01)
            rec = dict(it=it, min=round((time.time() - t_start) / 60, 2), samples=it * N * T, ret=round(float(np.mean(fin_ret[-2000:])), 2),
                       len=round(ml, 1), fell=round(fr, 3), curr=round(curr, 3), std=round(float(agent.logstd.exp().mean()), 3),
                       r=round(float(B_r.mean()), 3))
            log.write(json.dumps(rec) + "\n"); log.flush()
            if it % 10 == 0: print(rec, flush=True)
            fin_ret, fin_len, fin_fell = fin_ret[-4000:], fin_len[-4000:], fin_fell[-4000:]
        if it % 25 == 0:
            ck = dict(agent=agent.state_dict(), opt=opt.state_dict(), norm=(norm.mean, norm.var, norm.count), it=it, curr=curr, smooth=E.SMOOTH,
                      size=a.size, hidden=SIZES[a.size])
            torch.save(ck, os.path.join(out, "ckpt.pt"))
    ck = dict(agent=agent.state_dict(), opt=opt.state_dict(), norm=(norm.mean, norm.var, norm.count), it=it, curr=curr, smooth=E.SMOOTH,
              size=a.size, hidden=SIZES[a.size])
    torch.save(ck, os.path.join(out, "ckpt.pt"))


if __name__ == "__main__":
    main()
