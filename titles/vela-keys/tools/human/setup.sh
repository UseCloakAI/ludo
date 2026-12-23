#!/bin/sh
# From nothing to a finished people pack:  sh tools/human/setup.sh <work folder>
# Leaves the pack in <work folder>/pack. About 700 MB of CC0 sources are downloaded once and reused after that.
# Needs git, curl, unzip, python3 (with venv), node and npm. Run it again after changing build.py, skin.py or lod.mjs.
set -e
H=$(cd "$(dirname "$0")" && pwd); W=${1:?work folder}; mkdir -p "$W/node"; W=$(cd "$W" && pwd)
sh "$H/fetch.sh" "$W/src" &
[ -x "$W/venv/bin/python" ] || python3 -m venv "$W/venv"
"$W/venv/bin/python" -c "import numpy, scipy, PIL" 2>/dev/null || "$W/venv/bin/pip" install -q numpy scipy pillow
[ -d "$W/node/node_modules/meshoptimizer" ] || npm install --silent --no-audit --no-fund --prefix "$W/node" meshoptimizer@1.3
wait $!
"$W/venv/bin/python" "$H/build.py" "$W/src/mh/makehuman/data" "$W/src/assets" "$W/src/fabrics" "$W/pack"
NODE_MODULES_FROM="$W/node" node "$H/lod.mjs" "$W/pack"
node "$H/check.mjs" "$W/pack"
echo "pack: $W/pack"
