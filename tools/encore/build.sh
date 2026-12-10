#!/bin/sh
# Rebuilds Encore's opening video (apps/encore/intro.mp4 + intro.webm): the input notice and "Powered by Cloak"
# (0-11 s, taken unchanged in picture from the pre-brand opening in git history) followed by the Encore sting
# (11-15.4 s, tools/encore/intro.py). Dev only, not shipped. Needs python3 with skia-python, numpy, fonttools, and
# ffmpeg with libx264, libvpx-vp9, libopus. Run from anywhere: sh tools/encore/build.sh
set -e
cd "$(dirname "$0")/../.."
OPENING=59ee1db   # last commit with the opening alone
git show "$OPENING:apps/encore/intro.mp4" > /tmp/encore-opening.mp4
python3 tools/encore/intro.py --audio /tmp/encore-sting.wav --video /tmp/encore-sting.mkv
python3 tools/encore/intro.py --art games/encore/art.jpg
python3 tools/encore/assets.py
JOIN='[0:v]setsar=1,fps=30,format=yuv420p[v0];[1:v]setsar=1,fps=30,format=yuv420p[v1];[0:a]aresample=48000[a0];[2:a]aresample=48000[a1];[v0][a0][v1][a1]concat=n=2:v=1:a=1[v][a]'
ffmpeg -y -loglevel error -i /tmp/encore-opening.mp4 -i /tmp/encore-sting.mkv -i /tmp/encore-sting.wav -filter_complex "$JOIN" -map '[v]' -map '[a]' \
  -c:v libx264 -preset slow -profile:v high -level 4.1 -crf 25 -pix_fmt yuv420p -g 60 -c:a aac -b:a 128k -movflags +faststart apps/encore/intro.mp4
ffmpeg -y -loglevel error -i /tmp/encore-opening.mp4 -i /tmp/encore-sting.mkv -i /tmp/encore-sting.wav -filter_complex "$JOIN" -map '[v]' -map '[a]' \
  -c:v libvpx-vp9 -crf 36 -b:v 0 -row-mt 1 -cpu-used 3 -pix_fmt yuv420p -g 60 -c:a libopus -b:a 112k apps/encore/intro.webm
ls -la apps/encore/intro.mp4 apps/encore/intro.webm
