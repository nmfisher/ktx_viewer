#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
export KTX_SOURCE_DIR="${KTX_SOURCE_DIR:-$ROOT/.build/KTX-Software}"
bash "$ROOT/tool/fetch_ktx.sh"
EMSDK="${EMSDK:-/Volumes/T7/projects/emsdk}"
export EM_CONFIG="$EMSDK/.emscripten"
export EM_CACHE="${EM_CACHE:-$ROOT/.build/em-cache}"
export PATH="$EMSDK/upstream/emscripten:$PATH"
if [[ ! -f "$KTX_SOURCE_DIR/include/ktx.h" ]]; then
  echo 'Set KTX_SOURCE_DIR to a KTX-Software v4.4.2 checkout (Filament does not vendor libktx).' >&2
  exit 1
fi
emcmake cmake -S "$ROOT/native" -B "$ROOT/.build/wasm" -G Ninja \
  -DCMAKE_BUILD_TYPE=Release -DKTX_SOURCE_DIR="$KTX_SOURCE_DIR"
cmake --build "$ROOT/.build/wasm" --target ktx_decoder -j 8
mkdir -p "$ROOT/web/vendor"
cp "$ROOT/.build/wasm/ktx_decoder.mjs" "$ROOT/.build/wasm/ktx_decoder.wasm" "$ROOT/web/vendor/"
cp "$KTX_SOURCE_DIR/LICENSE.md" "$ROOT/web/vendor/KTX-LICENSE.md"
cp "$KTX_SOURCE_DIR/NOTICE.md" "$ROOT/web/vendor/KTX-NOTICE.md"
cp -R "$KTX_SOURCE_DIR/LICENSES" "$ROOT/web/vendor/"
cp "$ROOT/native/vendor/bcdec.h" "$ROOT/web/vendor/BCDEC-SOURCE-AND-LICENSE.h"
cp "$KTX_SOURCE_DIR/external/astc-encoder/LICENSE.txt" "$ROOT/web/vendor/ASTC-LICENSE.txt"
printf 'KTX-Software v4.4.2\nSource commit: %s\nEmscripten: %s\n' \
  "$(git -C "$KTX_SOURCE_DIR" rev-parse HEAD)" "$(cat "$EMSDK/upstream/emscripten/emscripten-version.txt")" > "$ROOT/web/vendor/BUILD.txt"
printf 'bcdec source: https://github.com/iOrange/bcdec/tree/80859ed3b7afb1c527a2a99d70c61457bea72d0c\n' >> "$ROOT/web/vendor/BUILD.txt"
