"""Figure for the deck: random pixel batch picked from photo and GIMP result.

Run from refract/:  .venv/bin/python scripts/make_training_figure.py
"""
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
DOCS = ROOT / "docs"


def mark_points(img: Image.Image, pts: np.ndarray, radius: int) -> Image.Image:
    out = img.copy()
    draw = ImageDraw.Draw(out)
    for x, y in pts:
        draw.ellipse(
            (x - radius, y - radius, x + radius, y + radius),
            outline=(255, 255, 255),
            fill=(249, 115, 22),
        )
    return out


def main() -> None:
    src = Image.open(DOCS / "abertawe.jpg").convert("RGB")
    tgt = Image.open(DOCS / "abertawe-adj.jpg").convert("RGB").resize(src.size)
    scale = 800 / src.width
    size = (800, int(src.height * scale))
    src, tgt = src.resize(size), tgt.resize(size)
    rng = np.random.default_rng(3)
    pts = np.stack([rng.integers(0, size[0], 60), rng.integers(0, size[1], 60)], axis=1)
    left, right = mark_points(src, pts, 7), mark_points(tgt, pts, 7)
    gap = 80
    canvas = Image.new("RGB", (size[0] * 2 + gap, size[1]), (255, 255, 255))
    canvas.paste(left, (0, 0))
    canvas.paste(right, (size[0] + gap, 0))
    draw = ImageDraw.Draw(canvas)
    cy = size[1] // 2
    draw.line((size[0] + 10, cy, size[0] + gap - 10, cy), fill=(26, 26, 46), width=6)
    draw.polygon(
        [(size[0] + gap - 10, cy - 14), (size[0] + gap - 10, cy + 14), (size[0] + gap + 4, cy)],
        fill=(26, 26, 46),
    )
    canvas.save(DOCS / "training-batch.png")
    print("Saved", DOCS / "training-batch.png")


if __name__ == "__main__":
    main()
