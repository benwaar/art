#!/usr/bin/env bash
set -euo pipefail
# Assemble the GitHub Pages site into ./_site
#   /               landing page
#   /shaders/       built shader player
#   /natural-noise/ p5 sketches under code/ (no index page)
#   /refract/studio/ browser studio (style weights + sample photos)
cd "$(dirname "${BASH_SOURCE[0]}")/.."
out=_site
mkdir -p "$out" && find "$out" -mindepth 1 -delete  # keep dir so a running server survives rebuilds

echo "==> shaders"
bash shaders/build.sh
cp -R shaders/dist "$out/shaders"
rm -rf shaders/dist

echo "==> natural-noise"
mkdir -p "$out/natural-noise"
cp -R natural-noise/* "$out/natural-noise/"
rm -f "$out/natural-noise/notes.md" "$out/natural-noise/README.md"

echo "==> refract studio"
mkdir -p "$out/refract"
cp -R refract/studio "$out/refract/studio"

echo "==> compute"
mkdir -p "$out/compute"
cp -R compute/*.js "$out/compute/"
cp -R compute/testbed "$out/compute/testbed"
if [ -d compute/wasm/pkg ]; then
  mkdir -p "$out/compute/wasm/pkg"
  cp compute/wasm/pkg/*.js compute/wasm/pkg/*.wasm "$out/compute/wasm/pkg/"
fi
if [ -d compute/wasm/pkg-simd ]; then
  mkdir -p "$out/compute/wasm/pkg-simd"
  cp compute/wasm/pkg-simd/*.js compute/wasm/pkg-simd/*.wasm "$out/compute/wasm/pkg-simd/"
fi

mkdir -p "$out/site"
cp site/styles.css site/ui.css "$out/site/"
cp site/favicon.svg "$out/site/favicon.svg"
cp site/favicon.svg "$out/favicon.svg"
cp site/styles.css site/ui.css "$out/"
cp site/ui.css "$out/shaders/assets/"  # player.css imports it
cp site/index.html "$out/index.html"
touch "$out/.nojekyll"
echo "==> site built in $out/"
