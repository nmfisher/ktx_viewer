#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
KTX_SOURCE_DIR="${KTX_SOURCE_DIR:-$ROOT/.build/KTX-Software}"
REVISION=4d6fc70eaf62ad0558e63e8d97eb9766118327a6
if [[ ! -f "$KTX_SOURCE_DIR/include/ktx.h" ]]; then
  mkdir -p "$(dirname "$KTX_SOURCE_DIR")"
  GIT_LFS_SKIP_SMUDGE=1 git clone --depth 1 --branch v4.4.2 https://github.com/KhronosGroup/KTX-Software.git "$KTX_SOURCE_DIR"
fi
if [[ "$(git -C "$KTX_SOURCE_DIR" rev-parse HEAD)" != "$REVISION" ]]; then
  echo "Expected KTX-Software v4.4.2 ($REVISION). Use a separate checkout." >&2
  exit 1
fi
if [[ "${1:-}" == "--fixtures" ]]; then
  git -C "$KTX_SOURCE_DIR" lfs install --local
  git -C "$KTX_SOURCE_DIR" lfs pull --include='tests/testimages/color_grid_basis.ktx2,tests/testimages/rgba-reference.ktx,tests/testimages/rgba-mipmap-reference-basis.ktx2,tests/testimages/arraytex_7_mipmap_reference_u.ktx2,tests/testimages/3dtex_7_reference_u.ktx2,tests/testimages/cubemap_goldengate_uastc_rdo4_zstd5_rd.ktx2,tests/testimages/astc_ldr_6x6_arraytex_7_mipmap.ktx2,tests/testimages/color_grid_zstd.ktx2,tests/testimages/texturearray_bc3_unorm.ktx,tests/testimages/etc2-rgba8.ktx'
fi
