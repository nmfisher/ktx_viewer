// Preflight before passing untrusted sizes to WASM. libktx does format validation.
const signature = [0xab, 0x4b, 0x54, 0x58, 0x20];
export const MAX_FILE_BYTES = 256 * 1024 * 1024;
export const MAX_DECODED_BYTES = 512 * 1024 * 1024;
export function inspectHeader(bytes) {
  if (bytes.byteLength > MAX_FILE_BYTES) throw new Error('File exceeds the 256 MiB limit.');
  if (bytes.length < 64 || !signature.every((b, i) => bytes[i] === b) ||
      ![0xbb, 0x0d, 0x0a, 0x1a, 0x0a].every((b, i) => bytes[i + 7] === b))
    throw new Error('Not a KTX file: invalid signature.');
  const version = bytes[5] === 0x31 && bytes[6] === 0x31 ? 1 : bytes[5] === 0x32 && bytes[6] === 0x30 ? 2 : 0;
  if (!version) throw new Error('Unsupported KTX version.');
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const little = version === 2 || v.getUint32(12, true) === 0x04030201;
  const u32 = offset => v.getUint32(offset, little);
  const range = (offset, length) => {
    if (!Number.isSafeInteger(offset) || !Number.isSafeInteger(length) || offset < 0 || length < 0 || offset > bytes.length || length > bytes.length - offset)
      throw new Error('KTX section points outside the file.');
  };
  const u64 = offset => {
    const value = v.getBigUint64(offset, true);
    if (value > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error('KTX offset is too large.');
    return Number(value);
  };
  if (version === 2 && bytes.length < 80) throw new Error('Truncated KTX2 header.');
  const base = version === 2 ? 20 : 36;
  const width = u32(base), height = u32(base + 4), depth = u32(base + 8);
  const layers = u32(base + 12), faces = u32(base + 16), levels = Math.max(1, u32(base + 20));
  if (!width || width > 32768 || height > 32768 || depth > 32768 || ![1, 6].includes(faces) || levels > 16)
    throw new Error('Invalid or excessive texture dimensions.');
  let estimate = 0;
  for (let mip = 0; mip < levels; mip++) {
    estimate += Math.max(1, width >> mip) * Math.max(1, height >> mip) * Math.max(1, depth >> mip) * Math.max(1, layers) * faces * 16;
  }
  if (estimate > MAX_DECODED_BYTES) throw new Error('Texture exceeds the 512 MiB decoded preview budget.');
  let supercompression = 0;
  if (version === 2) {
    supercompression = u32(44);
    if (![0, 1, 2, 3, 5, 6].includes(supercompression)) throw new Error(`Unsupported supercompression scheme ${supercompression}.`);
    range(80, levels * 24);
    range(u32(48), u32(52)); range(u32(56), u32(60)); range(u64(64), u64(72));
    if (supercompression === 5 || supercompression === 6) {
      const model = supercompression === 5 ? 169 : 170;
      if (u32(12) !== 0 || u32(52) < 28 || bytes[u32(48) + 12] !== model)
        throw new Error('KTX2 codec and data format descriptor do not match.');
      if (!height || depth) throw new Error('These Basis Universal codecs require 2D images.');
    }
    let inflated = 0;
    for (let i = 0; i < levels; i++) {
      const p = 80 + i * 24;
      range(u64(p), u64(p + 8));
      inflated += u64(p + 16);
    }
    if (inflated > MAX_DECODED_BYTES) throw new Error('Inflated texture exceeds the 512 MiB limit.');
  } else {
    range(64, u32(60));
  }
  return {version, width, height, depth, layers, faces, levels, supercompression};
}
