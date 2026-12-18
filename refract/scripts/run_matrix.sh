#!/usr/bin/env bash
# Run the four main styles on every test image. Run from refract/.
set -e
for img in monet earthrise wave bluemarble forest city; do
  for cfg in "neon-calm 0" "rothko-smooth 25" "turner 40" "newman 25"; do
    set -- $cfg
    .venv/bin/python scripts/train_free.py --style "$1" --init --steps 1000 --blur "$2" --image "data/test/$img.jpg" | grep -E "s: |saved"
  done
done
