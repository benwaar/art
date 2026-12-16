#!/usr/bin/env bash
set -euo pipefail
# Assemble the GitHub Pages site into ./_site
#   /               landing page
#   /shaders/       built shader player
#   /natural-noise/ statement (from natural-noise.md) + p5 sketches under code/
#   /refract/       idea page (from idea.md)
cd "$(dirname "${BASH_SOURCE[0]}")/.."
out=_site
mkdir -p "$out" && find "$out" -mindepth 1 -delete  # keep dir so a running server survives rebuilds

md_page() { # <src.md> <dest.html> <title> <after-body.html>
  pandoc -f gfm -t html5 -s --metadata pagetitle="$3" --metadata lang=en \
    --css ../styles.css --css ../extras.css -B site/md-before.html -A "$4" "$1" -o "$2"
}

echo "==> shaders"
bash shaders/build.sh
cp -R shaders/dist "$out/shaders"
rm -rf shaders/dist

echo "==> natural-noise"
mkdir -p "$out/natural-noise"
cp -R natural-noise/* "$out/natural-noise/"
rm "$out/natural-noise/natural-noise.md"
md_page natural-noise/natural-noise.md "$out/natural-noise/index.html" "Natural Noise" site/md-after-natural-noise.html

echo "==> refract"
mkdir -p "$out/refract"
cp refract/*.jpg "$out/refract/"
md_page refract/idea.md "$out/refract/index.html" "Refract" site/md-after-refract.html

cp site/styles.css site/extras.css "$out/"
cp site/index.html "$out/index.html"
touch "$out/.nojekyll"
echo "==> site built in $out/"
