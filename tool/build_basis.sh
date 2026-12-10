#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p .build
src="${BASIS_SOURCE_DIR:-.build/basis-universal}"
revision=9bebe16726b3a61c8c213eeee3b7cffb462ef34e
if [[ ! -d "$src" ]]; then
  git clone --branch v2_50 --depth 1 https://github.com/BinomialLLC/basis_universal.git "$src"
fi
[[ "$(git -C "$src" rev-parse HEAD)" == "$revision" ]] || { echo "Expected Basis Universal v2_50" >&2; exit 1; }
sdk="${EMSDK:-/Volumes/T7/projects/emsdk}"
export EM_CONFIG="$sdk/.emscripten" EM_CACHE="${EM_CACHE:-$PWD/.build/em-cache}"
export PATH="$sdk/upstream/emscripten:$PATH"
emcc -O3 "$src/zstd/zstddeclib.c" -c -o .build/basis-zstd.o
em++ -std=c++17 -O3 -fno-strict-aliasing -fexceptions --bind -I"$src/transcoder" \
  native/basis_preview.cpp "$src/transcoder/basisu_transcoder.cpp" .build/basis-zstd.o \
  -sENVIRONMENT=worker,node -sALLOW_MEMORY_GROWTH=1 -sMAXIMUM_MEMORY=1073741824 \
  -sSTACK_SIZE=1048576 -sFILESYSTEM=0 -sEXPORT_EXCEPTION_HANDLING_HELPERS=1 -sMODULARIZE=1 \
  -o web/vendor/basis_preview.mjs
mkdir -p web/vendor/basis-licenses
cp "$src/LICENSE" "$src/NOTICE" "$src"/LICENSES/*.txt web/vendor/basis-licenses/
cp "$src/zstd/LICENSE" web/vendor/basis-licenses/Zstd.txt
