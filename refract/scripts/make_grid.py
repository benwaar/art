"""Grid of renders: rows = test images, columns = original + styles.

Run from refract/:  .venv/bin/python scripts/make_grid.py
"""
import argparse
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
FREE = ROOT / "outputs" / "free"
IMAGES = ["monet", "earthrise", "wave", "bluemarble", "forest", "city"]
STYLES = [
    ("neon-calm", "neon-calm-f6-s1000-init"),
    ("rothko-smooth", "rothko-smooth-f6-s1000-init-b25"),
    ("turner", "turner-f6-s1000-init-b40"),
    ("newman", "newman-f6-s1000-init-b25"),
]
CELL = (360, 270)
HEAD = 28


def fit(path: Path) -> Image.Image:
    im = Image.open(path).convert("RGB")
    im.thumbnail(CELL)
    cell = Image.new("RGB", CELL, (20, 20, 20))
    cell.paste(im, ((CELL[0] - im.width) // 2, (CELL[1] - im.height) // 2))
    return cell


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--images", nargs="*", default=IMAGES)
    ap.add_argument("--out", default="outputs/grid.png")
    args = ap.parse_args()
    images = args.images
    cols = ["original"] + [s for s, _ in STYLES]
    grid = Image.new("RGB", (CELL[0] * len(cols), HEAD + CELL[1] * len(images)), (20, 20, 20))
    draw = ImageDraw.Draw(grid)
    for c, label in enumerate(cols):
        draw.text((c * CELL[0] + 8, 8), label, fill=(255, 255, 255))
    for r, img in enumerate(images):
        paths = [ROOT / "data" / "test" / f"{img}.jpg"] + [FREE / f"{prefix}-{img}.png" for _, prefix in STYLES]
        for c, p in enumerate(paths):
            grid.paste(fit(p), (c * CELL[0], HEAD + r * CELL[1]))
    out = ROOT / args.out
    grid.save(out)
    print("saved", out)


if __name__ == "__main__":
    main()
