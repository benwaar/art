"""Phase 3: free-form training with a style preset.

Run from refract/:  .venv/bin/python scripts/train_free.py --style neon [--steps N] [--init]
"""
import argparse
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import torch

from refract.blur import blur
from refract.image_io import load_image, save_image
from refract.styles import get_style
from refract.tone_net import ToneNet, load_tone_net, render, save_tone_net
from refract.train_free import train_free

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "outputs" / "free"


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--style", default="neon")
    ap.add_argument("--fourier", type=int, default=6)
    ap.add_argument("--steps", type=int, default=1500)
    ap.add_argument("--init", action="store_true", help="start from outputs/reproduce/tone-net.pt")
    ap.add_argument("--blur", type=float, default=0.0, help="blur the photo first (sigma in pixels)")
    ap.add_argument("--image", default="data/abertawe.jpg", help="photo path, relative to refract/")
    ap.add_argument("--name", default=None)
    args = ap.parse_args()

    style = get_style(args.style)
    name = args.name or f"{style.name}-f{args.fourier}-s{args.steps}{'-init' if args.init else ''}{f'-b{args.blur:g}' if args.blur else ''}{'' if args.image == 'data/abertawe.jpg' else '-' + Path(args.image).stem}"
    src = blur(load_image(ROOT / args.image), args.blur)
    if args.init:
        net = load_tone_net(ROOT / "outputs" / "reproduce" / "tone-net.pt")
    else:
        torch.manual_seed(0)
        net = ToneNet(hidden=64, layers=3, fourier_bands=args.fourier)

    t0 = time.time()
    log = train_free(net, src, style, steps=args.steps)
    print(f"{name}: {time.time() - t0:.1f}s")
    for s, t, p in zip(log.steps, log.totals, log.parts):
        if s in (1, args.steps) or s % 500 == 0:
            print(f"  step {s:5d} total {t:.4f} " + " ".join(f"{k} {v:.4f}" for k, v in p.items()))

    OUT.mkdir(parents=True, exist_ok=True)
    save_image(render(net, src), OUT / f"{name}.png")
    save_tone_net(net, OUT / f"{name}.pt")
    print("saved", OUT / f"{name}.png")


if __name__ == "__main__":
    main()
