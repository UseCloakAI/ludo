#!/bin/sh
# Renders Ludo's boot intro (brand/boot.mp4 + brand/boot.webm). Dev only, not shipped. Needs node + Playwright
# (Chromium) and ffmpeg with libx264, libvpx-vp9, libopus. Takes ~10 min (motion blur = 8-16 subframes a frame).
set -e
cd "$(dirname "$0")/../.."
python3 -m http.server 8765 >/dev/null 2>&1 & SRV=$!; trap 'kill $SRV' EXIT; sleep 1
node tools/intro/audio.js                       # src/bootsound.js through the UI engine -> /tmp/boot.raw
ffmpeg -y -loglevel error -f s16le -ar 48000 -ac 2 -i /tmp/boot.raw -af "atrim=0:5.5,afade=t=out:st=4.8:d=0.7" /tmp/boot.wav
node tools/intro/video.js 5.5                   # tools/intro/render.html -> /tmp/master.mkv (lossless)
ffmpeg -y -loglevel error -i /tmp/master.mkv -i /tmp/boot.wav -c:v libx264 -preset veryslow -profile:v main -level 4.0 -crf 22 -tune film \
  -pix_fmt yuv420p -g 60 -c:a aac -b:a 128k -movflags +faststart -shortest brand/boot.mp4
ffmpeg -y -loglevel error -i /tmp/master.mkv -i /tmp/boot.wav -c:v libvpx-vp9 -crf 34 -b:v 0 -row-mt 1 -cpu-used 1 -pix_fmt yuv420p -g 60 \
  -c:a libopus -b:a 112k -shortest brand/boot.webm
ls -la brand/boot.mp4 brand/boot.webm
