import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import createBasis from '../web/vendor/basis_preview.mjs';
import {inspectHeader} from '../web/ktx-header.mjs';

const basis = await createBasis();
const fixture = name => readFile(new URL(`../web/examples/${name}.ktx2`, import.meta.url));
test('XUBC7 reconstructs the independently encoded BC7 reference at every mip', async () => {
  const reference = await fixture('bc7'), bytes = await fixture('xubc7');
  const header = inspectHeader(bytes);
  assert.equal(header.supercompression, 6);
  assert.ok(reference.length > bytes.length);
  const document = new basis.Document(bytes);
  try {
    for (let mip = 0; mip < header.levels; mip++) {
      document.image(mip, 0, 0, 0);
      const offset = Number(reference.readBigUInt64LE(80 + mip * 24));
      const length = Number(reference.readBigUInt64LE(88 + mip * 24));
      assert.deepEqual(Buffer.from(document.bc7Blocks()), reference.subarray(offset, offset + length));
    }
  } finally { document.delete(); }
});

for (const footprint of [4, 6, 8]) test(`XUASTC LDR ${footprint}×${footprint} previews every mip`, async () => {
  const bytes = await fixture(`xuastc-${footprint}`);
  const header = inspectHeader(bytes);
  assert.equal(header.supercompression, 5);
  const document = new basis.Document(bytes);
  try {
    assert.equal(document.info().blockWidth, footprint);
    for (let mip = 0; mip < header.levels; mip++) {
      const {width, height, bytes: rgba} = document.image(mip, 0, 0, 0);
      assert.equal(width, Math.max(1, header.width >> mip));
      assert.equal(height, Math.max(1, header.height >> mip));
      assert.equal(rgba.length, width * height * 4);
      assert.ok(rgba.some((value, i) => i % 4 === 0 && value !== rgba[0]));
    }
  } finally { document.delete(); }
});

test('rejects mismatched codec identifiers and unknown schemes', async () => {
  const bytes = await fixture('xubc7');
  bytes.writeUInt32LE(5, 44);
  assert.throws(() => inspectHeader(bytes), /descriptor/);
  bytes.writeUInt32LE(7, 44);
  assert.throws(() => inspectHeader(bytes), /Unsupported supercompression/);
});
