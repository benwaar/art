"""Phase 2a: can a small MLP reproduce the GIMP result from the photo?

Run from refract/:  .venv/bin/python scripts/train_reproduce.py [--fourier N] [--steps N]
"""
import argparse
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import torch

from refract.image_io import load_image, save_image
from refract.tone_net import ToneNet, render, save_tone_net, train_reproduce

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "outputs" / "reproduce"


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--fourier", type=int, default=0)
    ap.add_argument("--hidden", type=int, default=64)
    ap.add_argument("--layers", type=int, default=3)
    ap.add_argument("--steps", type=int, default=2000)
    ap.add_argument("--lr", type=float, default=3e-3)
    ap.add_argument("--name", default=None)
    ap.add_argument("--save", action="store_true", help="save weights to outputs/reproduce/<name>.pt")
    args = ap.parse_args()
    name = args.name or f"f{args.fourier}-h{args.hidden}x{args.layers}-s{args.steps}"

    torch.manual_seed(0)
    photo = load_image(ROOT / "data" / "abertawe.jpg")
    gimp = load_image(ROOT / "docs" / "abertawe-adj.jpg")

    net = ToneNet(args.hidden, args.layers, args.fourier)
    t0 = time.time()
    log = train_reproduce(net, photo, gimp, steps=args.steps, lr=args.lr)
    out = render(net, photo)
    mad = (out - gimp).abs().mean().item()
    print(f"{name}: final batch loss {log.losses[-1]:.5f}  "
          f"mean abs diff vs GIMP {mad:.4f}  ({time.time() - t0:.0f}s)  [LUT baseline: 0.0094]")
    save_image(out, OUT / f"{name}.png")
    if args.save:
        save_tone_net(net, OUT / f"{name}.pt")
        print(f"saved weights to {OUT / f'{name}.pt'}")


if __name__ == "__main__":
    main()
