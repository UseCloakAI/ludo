#!/bin/sh
# Fetch the CC0 sources build.py needs:  sh tools/human/fetch.sh <folder>
set -e
D=${1:?folder}; mkdir -p "$D/assets" "$D/fabrics"; cd "$D"
[ -d mh ] || { git clone -q --depth 1 --filter=blob:none --sparse https://github.com/makehumancommunity/makehuman.git mh; git -C mh sparse-checkout set makehuman/data; }
[ -d assets/skins ] || { curl -fsSL -o sys.zip https://files.makehumancommunity.org/asset_packs/makehuman_system_assets/makehuman_system_assets_cc0.zip; unzip -q -o sys.zip -d assets; }
for f in denim:denim_fabric_04 jersey:cotton_jersey leather:brown_leather wool:caban; do
  [ -f "fabrics/${f%%:*}.jpg" ] || curl -fsSL -o "fabrics/${f%%:*}.jpg" "https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/${f#*:}/${f#*:}_nor_gl_1k.jpg" &
done; wait
