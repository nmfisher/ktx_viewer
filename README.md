# KTX Viewer

A static KTX1/KTX2 texture inspector using WebGL2 and a libktx WASM decoder in a dedicated worker. No Thermion, Filament runtime, Dart SDK, shared memory, or server-side decoding is required. Files stay in the browser.

## Run and build

The built WASM module is included under `web/vendor/`.

```sh
pnpm start                    # http://127.0.0.1:8080
bash build.sh                # static site → cloudflare/dist/web
```

The build does not deploy. The existing Cloudflare configuration points at this output directory. Previous generated sites are retained under `.build/site-*-previous`; this prevents old Dart assets from appearing in the new deployment output.

## Rebuild WASM

Filament's `/Volumes/T7/projects/filament` checkout includes Basis Universal and its own KTX reader, **not Khronos libktx**. This project builds KTX-Software independently, without modifying Filament.

Requirements: CMake, Ninja, Git, and Emscripten. The tested toolchain is Emscripten 5.0.1 at `/Volumes/T7/projects/emsdk`.

```sh
# Downloads the pinned upstream source into .build/KTX-Software, then builds:
EMSDK=/path/to/emsdk bash build.sh --wasm

# Or use an existing checkout:
KTX_SOURCE_DIR=/path/to/KTX-Software EMSDK=/path/to/emsdk bash build.sh --wasm
```

Source revision: KTX-Software v4.4.2, `4d6fc70eaf62ad0558e63e8d97eb9766118327a6`.
BC decoding uses the vendored bcdec header at revision `80859ed3b7afb1c527a2a99d70c61457bea72d0c`.
`web/vendor/BUILD.txt` records the build inputs. The initial build used `/private/tmp/ktx-viewer-libktx-src`.
Only the read library and our bindings are linked. The generated module is approximately 685 KiB before HTTP compression.
Licenses and notices are distributed alongside the WASM, including upstream's ETC decoder license and bcdec's license.

## Architecture

- `native/decoder.cpp`: owns a libktx document; exposes metadata and images by mip/layer/face/slice; decodes BC and ETC/EAC blocks.
- `web/ktx-header.mjs`: signature, bounds, offset and allocation preflight.
- `web/decoder-worker.mjs`: WASM loading, document lifetime, Basis/ASTC decoding, transferable preview buffers.
- `web/pixels.mjs`: scalar/packed pixel conversion to float without clipping HDR values.
- `web/renderer.mjs`: 2D WebGL preview, orientation, swizzle, exposure, alpha and channel display.
- `web/viewer.mjs`: file selection/drop, controls, metadata, errors and cancellation.

Each selected subresource is displayed as a 2D texture, including slices from texture types that WebGL cannot upload directly. A new file terminates the previous worker; clear/replacement releases the GPU texture. There are no unbounded preview caches.

## Current coverage

- KTX1 and KTX2 identification by file signature.
- None, BasisLZ, Zstandard and ZLIB supercompression through libktx.
- ETC1S and UASTC LDR transcoding to RGBA.
- XUBC7 and XUASTC LDR KTX2 previews via a separately loaded Basis Universal v2.50 WASM module.
- BC1–BC7, including signed BC4/BC5 and BC6H HDR, and ETC1/ETC2/EAC software decoding.
- KTX2 ASTC software decoding through libktx.
- Scalar 8/16/32-bit integer/normalized data, half/float data, and common packed formats: RGB565, RGBA4444/5551, RGB10A2, R11G11B10 float, RGB9E5.
- 1D/2D/3D textures, arrays, cubemaps and cubemap arrays, with stored mip and subresource selection.
- Linear/sRGB preview, orientation, swizzle, premultiplied alpha, channel isolation, exposure and optional HDR tone mapping.

This is broader support, not a claim of complete coverage of every KTX2 format. Remaining work includes arbitrary DFD-only layouts, depth/stencil and multi-plane formats, remaining packed layouts, newer universal/HDR encodings beyond this pinned libktx version, full color-primary/transfer conversion, and software fallbacks for remaining compressed families such as PVRTC. KTX1 ASTC currently requires GPU support. Unknown schemes/formats fail with a visible error; metadata remains available when only preview fails. Non-sRGB color spaces are explicitly flagged as approximate.

Files are limited to 256 MiB; preflight uses a conservative 512 MiB decoded budget and checks 64-bit offsets before WASM allocation. These are allocation limits, not a guarantee of total browser memory usage. GPU texture-size limits also apply.

## Validation

```sh
# Fetch the focused upstream fixture corpus (requires Git LFS):
bash tool/fetch_ktx.sh --fixtures
pnpm test

# Browser tests use an installed Chrome by default on macOS:
pnpm install
pnpm run test:browser
```

Override `KTX_FIXTURES` to point to another `tests/testimages` directory. Browser tests also accept `CHROME_PATH` and `FILAMENT_SOURCE_DIR`; the latter provides the existing `lightroom_ibl.ktx` HDR regression fixture.

Tests cover 161 upstream subresources, synthetic raw/ZLIB cubemap arrays, exact known pixel values, malformed offsets and dimensions, HDR conversion, and software BC decoding. Chrome tests verify rendered pixel orientation, channels, subresource controls, real files, errors and clearing. Firefox and Safari have not yet been validated.


## XUBC7 and XUASTC LDR

`web/texture-compression.html` compares five KTX2 encodings of an original procedural contour map. All contain six mips. The reference BC7 blocks were encoded independently with basisu DDS output (`-dds_format BC7 -dds_bc7f_level 0`) and wrapped with `ktx create --raw`. The XUBC7 encode used `-quality 100 -effort 1 -xubc7_bc7f -xubc7_rdo_level 0`. The XUASTC examples use 4×4, 6×6 and 8×8 blocks, quality 75, effort 1 and deblocking disabled. The inspector displays decoded texels before optional application-side filtering.

The dedicated worker loads one local WASM module for an upload. The XUBC7 path reconstructs BC7 blocks and decodes them with bcdec. XUASTC transcodes directly to RGBA. Rebuild this module with `bash tool/build_basis.sh` (same Emscripten setup as above). The script pins Basis Universal v2_50 to commit `9bebe16726b3a61c8c213eeee3b7cffb462ef34e`. Basis and Zstandard license notices ship under `web/vendor/basis-licenses/`.
