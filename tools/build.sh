#!/bin/sh
# Builds the deployable site into _site/ (GitHub Pages workflow and Cloudflare Pages both run this).
# Build id: GitHub run number on Actions, short commit on Cloudflare (Workers Builds or Pages), else "local".
set -e
cd "$(dirname "$0")/.."
rm -rf _site && mkdir _site
cp -r index.html sw.js src brand games _site/
cp tools/_headers _site/_headers
touch _site/.nojekyll
if [ -n "$GITHUB_RUN_NUMBER" ]; then B="$GITHUB_RUN_NUMBER"
elif [ -n "$WORKERS_CI_COMMIT_SHA$CF_PAGES_COMMIT_SHA" ]; then B="cf.$(echo "$WORKERS_CI_COMMIT_SHA$CF_PAGES_COMMIT_SHA" | cut -c1-7)"
else B=local; fi
# _headers is host config, not a Ludo file: keep it out of the install manifest
python3 tools/manifest.py _site ludo "$(date -u +%y.%m)-$B" --releases releases.json _headers
