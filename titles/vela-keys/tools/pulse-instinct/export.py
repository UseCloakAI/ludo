"""LGE: Pulse Instinct — export a checkpoint for the browser.

    python3 export.py runs/light/ckpt.pt ../../lowtide/game/pulse/instinct-light.json
    python3 export.py runs/heavy/ckpt.pt ../../lowtide/game/pulse/instinct-heavy.json --onnx out.onnx

The JSON is what the game loads (instinct.js runs it synchronously, no extra runtime):
layer weights as base64 little-endian float32 (float16 with --half), the observation
normaliser, and the muscle rest targets the policy was trained against.
--onnx also writes a standard ONNX model (normaliser folded in) for ONNX Runtime Web
or any other tool.
"""
import argparse, base64, json, time
import numpy as np
import torch
import sim, env as E
from train import Agent


def b64(a, half):
    a = np.ascontiguousarray(a, np.float16 if half else np.float32)
    return base64.b64encode(a.astype("<f2" if half else "<f4").tobytes()).decode()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("ckpt"); ap.add_argument("out")
    ap.add_argument("--onnx", default=None); ap.add_argument("--half", action="store_true")
    a = ap.parse_args()
    ck = torch.load(a.ckpt, weights_only=False)
    ag = Agent(ck["hidden"]); ag.load_state_dict(ck["agent"]); ag.eval()
    mean, var, _ = ck["norm"]
    lins = [m for m in ag.pi if isinstance(m, torch.nn.Linear)]
    layers = [dict(i=l.in_features, o=l.out_features, w=b64(l.weight.detach().numpy(), a.half), b=b64(l.bias.detach().numpy(), a.half)) for l in lins]
    doc = dict(engine="LGE: Pulse Instinct", model=ck["size"], version=1, trained_it=int(ck["it"]), curriculum=float(ck["curr"]),
               exported=time.strftime("%Y-%m-%d"), dtype="f16" if a.half else "f32", act="elu", out="tanh",
               nobs=sim.NOBS, nact=sim.NA, sub=sim.SUB,
               mean=b64(mean, False), std=b64(np.sqrt(var + 1e-8), False), clip=8.0,
               rest=np.round(sim.MU_R, 6).tolist(), smooth=float(ck.get("smooth", 1.0)), layers=layers)
    with open(a.out, "w") as f: json.dump(doc, f, separators=(",", ":"))
    n = sum(l.in_features * l.out_features + l.out_features for l in lins)
    print(f"{a.out}: {n} params, {sum(l.in_features * l.out_features for l in lins)} MACs per decision")
    if a.onnx:
        class Wrap(torch.nn.Module):
            def __init__(s):
                super().__init__(); s.pi = ag.pi
                s.register_buffer("m", torch.tensor(mean, dtype=torch.float32)); s.register_buffer("sd", torch.tensor(np.sqrt(var + 1e-8), dtype=torch.float32))
            def forward(s, obs): return torch.tanh(s.pi(((obs - s.m) / s.sd).clamp(-8, 8)))
        torch.onnx.export(Wrap(), torch.zeros(1, sim.NOBS), a.onnx, input_names=["obs"], output_names=["action"],
                          dynamic_axes={"obs": {0: "n"}, "action": {0: "n"}}, opset_version=17, dynamo=False)
        print("onnx:", a.onnx)


if __name__ == "__main__":
    main()
