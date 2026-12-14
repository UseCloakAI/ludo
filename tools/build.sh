#!/bin/sh
# Builds the deployable site into _site/ (GitHub Pages workflow and Cloudflare Pages both run this).
# Build id: GitHub run number on Actions, short commit on Cloudflare (Workers Builds or Pages), else "local".
set -e
cd "$(dirname "$0")/.."
rm -rf _site && mkdir _site
cp -r index.html sw.js src brand games apps _site/
# Serve the engine and example independently of the console install.
python3 tools/sync_lge.py _site --demo
cp tools/_headers _site/_headers
touch _site/.nojekyll
if [ -n "$GITHUB_RUN_NUMBER" ]; then B="$GITHUB_RUN_NUMBER"
elif [ -n "$WORKERS_CI_COMMIT_SHA$CF_PAGES_COMMIT_SHA" ]; then B="cf.$(echo "$WORKERS_CI_COMMIT_SHA$CF_PAGES_COMMIT_SHA" | cut -c1-7)"
else B=local; fi
# The `beta` branch builds the Beta channel (src/channel.js): every build is its own version
CH=""; [ "$WORKERS_CI_BRANCH" = beta ] && CH="--channel beta"
# _headers is host config, not a Ludo file: keep it out of the install manifest
python3 tools/manifest.py _site ludo "$(date -u +%y.%m)-$B" --releases releases.json $CH _headers apps lge
# Downloadable apps built in this repo (apps/<id>/, each needs a releases.json): installed on their own with
# their own ludo.json, not as part of Ludo. Updates are offered when their releases.json version changes.
for d in _site/apps/*/; do
  id=$(basename "$d")
  python3 tools/manifest.py "$d" "$id" "$(date -u +%y.%m)-$B" --releases "apps/$id/releases.json" $CH releases.json
done
