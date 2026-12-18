"""Step 1 baseline: apply the GIMP-style curve and compare to the GIMP result.

Run from refract/:  .venv/bin/python scripts/baseline.py
Writes renders and histograms to outputs/baseline/.
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import torch

from refract.curve_lut import (
    GIMP_ABERTAWE_POINTS,
    apply_lut,
    build_lut,
    identity_lut,
    wave_lut,
)
from refract.image_io import load_image, save_image, to_uint8

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "outputs" / "baseline"


def histogram_figure(images: dict[str, torch.Tensor], path: Path) -> None:
    fig, axes = plt.subplots(1, len(images), figsize=(4 * len(images), 3), sharey=True)
    for ax, (name, img) in zip(axes, images.items()):
        arr = to_uint8(img)
        for c, col in enumerate("rgb"):
            ax.hist(arr[..., c].ravel(), bins=64, range=(0, 255), color=col, alpha=0.5)
        ax.set_title(name)
        ax.set_yscale("log")
    fig.tight_layout()
    fig.savefig(path, dpi=100)
    plt.close(fig)


def main() -> None:
    photo = load_image(ROOT / "data" / "abertawe.jpg")
    gimp = load_image(ROOT / "docs" / "abertawe-adj.jpg")

    curve = build_lut(GIMP_ABERTAWE_POINTS)
    results = {
        "identity": apply_lut(photo, identity_lut()),
        "gimp-curve": apply_lut(photo, curve),
        "wave-2": apply_lut(photo, wave_lut(2.0)),
        "wave-4": apply_lut(photo, wave_lut(4.0)),
    }
    for name, img in results.items():
        save_image(img, OUT / f"{name}.png")

    mean_abs = (results["gimp-curve"] - gimp).abs().mean().item()
    print(f"mean abs diff vs GIMP result: {mean_abs:.4f} (0 = identical, 1 = max)")

    histogram_figure(
        {"original": photo, "ours": results["gimp-curve"], "GIMP": gimp},
        OUT / "histograms.png",
    )
    print(f"wrote {OUT}")


if __name__ == "__main__":
    main()
