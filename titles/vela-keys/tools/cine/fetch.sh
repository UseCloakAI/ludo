#!/bin/sh
# One time: Embree (ray tracing) and Open Image Denoise, Intel's Apache-2.0 libraries, into the same cache Director Mode
# keeps its browser in. Then build the film renderer. Nothing here ships with the game.
set -e
here=$(cd "$(dirname "$0")" && pwd)
to=${VELA_CINE:-$HOME/.cache/vela-director}
mkdir -p "$to/dl"
get() { # name url sha256 strip
  [ -d "$to/$1" ] && return 0
  curl -fsSL -o "$to/dl/$1.tgz" "$2"
  echo "$3  $to/dl/$1.tgz" | sha256sum -c - >/dev/null
  mkdir -p "$to/$1.part" && tar xzf "$to/dl/$1.tgz" -C "$to/$1.part" --strip-components="$4" && mv "$to/$1.part" "$to/$1" && rm "$to/dl/$1.tgz"
}
get embree https://github.com/RenderKit/embree/releases/download/v4.3.3/embree-4.3.3.x86_64.linux.tar.gz 757e6e8b987d13ac34aa7c4c3657120fd54a78c2a1034e30dda5cd5df06f3cdd 0
get oidn https://github.com/RenderKit/oidn/releases/download/v2.3.3/oidn-2.3.3.x86_64.linux.tar.gz 3c385230d9e6f63527ba72f2229594dbac5051674219d72e0044b5d0b841796f 1
if [ ! -x "$to/cine" ] || [ -n "$(find "$here" -name '*.[ch]pp' -newer "$to/cine")" ]; then
  g++ -O3 -g1 -ffast-math -march=native -std=c++17 -fopenmp "$here/cine.cpp" -I"$to/embree/include" -I"$to/oidn/include" \
    -L"$to/embree/lib" -L"$to/oidn/lib" -l:libembree4.so.4 -l:libOpenImageDenoise.so.2 -lz -Wl,-rpath,"$to/embree/lib" -Wl,-rpath,"$to/oidn/lib" -o "$to/cine.new"
  mv "$to/cine.new" "$to/cine"
fi
echo "$to/cine"
