#!/usr/bin/env bash
# One-time setup for tools/music on Ubuntu/Debian: FluidSynth + MuseScore General soundfont, 7-Zip, ffmpeg,
# Python deps, and the two CC0 FreePats packs. Then renders the drum one-shots.
set -euo pipefail
cd "$(dirname "$0")"
apt-get install -y fluidsynth musescore-general-soundfont p7zip-full ffmpeg
pip install numpy scipy numba soundfile mido matplotlib
mkdir -p dl/piano dl/synthperc
curl -fL -o dl/piano/piano.7z "https://freepats.zenvoid.org/Piano/UprightPianoKW/UprightPianoKW-SFZ+FLAC-20220221.7z"
curl -fL -o dl/synthperc/perc.7z "https://freepats.zenvoid.org/Percussion/SynthesizerPercussion/SynthesizerPercussion-SFZ-20220718.7z"
(cd dl/piano && 7z x -y piano.7z > /dev/null)
(cd dl/synthperc && 7z x -y perc.7z > /dev/null)
python3 kit.py
