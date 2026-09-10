#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
if [[ "${1:-}" == "--wasm" ]]; then bash tool/build_wasm.sh; fi
node tool/build.mjs
