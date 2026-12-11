#!/bin/sh
# Rebuilds Encore's opening video (apps/encore/intro.mp4 + intro.webm), the Store hero art and the brand SVGs.
# The opening is one piece (tools/encore/opening.py): input notice, a breath, Encore, Powered by Cloak, then a fade to
# the loader's colour while the last chord rings on (apps/encore/intro.js hands over to the loader at TAIL).
# Dev only, not shipped. Needs python3 with skia-python, numpy, scipy, fonttools, mido; fluidsynth + fluid-soundfont-gm;
# ffmpeg with libx264, libvpx-vp9, libopus. Run from anywhere: sh tools/encore/build.sh   (about 10 min on 4 cores)
set -e
cd "$(dirname "$0")/../.."
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
python3 tools/encore/opening.py --audio "$T/score.wav"
for i in 0 1 2 3; do python3 tools/encore/opening.py --video "$T/part$i.mkv" --part $i 4 > "$T/log$i" & done; wait
printf "file '%s'\n" "$T/part0.mkv" "$T/part1.mkv" "$T/part2.mkv" "$T/part3.mkv" > "$T/parts.txt"
ffmpeg -y -loglevel error -f concat -safe 0 -i "$T/parts.txt" -c copy "$T/master.mkv"
python3 tools/encore/opening.py --art games/encore/art.jpg
python3 tools/encore/assets.py
# High quality for a dark, gradient-heavy picture (no banding, grain kept), still light enough for phones
ffmpeg -y -loglevel error -i "$T/master.mkv" -i "$T/score.wav" -map 0:v -map 1:a \
  -c:v libx264 -preset slower -profile:v high -level 4.1 -crf 18 -tune film -pix_fmt yuv420p -g 60 -bf 3 \
  -c:a aac -b:a 192k -movflags +faststart -shortest apps/encore/intro.mp4
ffmpeg -y -loglevel error -i "$T/master.mkv" -i "$T/score.wav" -map 0:v -map 1:a \
  -c:v libvpx-vp9 -crf 26 -b:v 0 -row-mt 1 -cpu-used 2 -pix_fmt yuv420p -g 60 -aq-mode 3 \
  -c:a libopus -b:a 160k -shortest apps/encore/intro.webm
ls -la apps/encore/intro.mp4 apps/encore/intro.webm
