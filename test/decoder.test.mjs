import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import createDecoder from '../web/vendor/ktx_decoder.mjs';
import {inspectHeader} from '../web/ktx-header.mjs';
import {toFloatPixels} from '../web/pixels.mjs';
const module = await createDecoder();
const fixtures = process.env.KTX_FIXTURES ?? new URL('../.build/KTX-Software/tests/testimages', import.meta.url).pathname;
const cases = [
  ['color_grid_basis.ktx2', {needsTranscoding:true}],
  ['rgba-reference.ktx', {version:1}],
  ['rgba-mipmap-reference-basis.ktx2', {}],
  ['arraytex_7_mipmap_reference_u.ktx2', {layers:7}],
  ['3dtex_7_reference_u.ktx2', {depth:7}],
  ['cubemap_goldengate_uastc_rdo4_zstd5_rd.ktx2', {faces:6}],
  ['astc_ldr_6x6_arraytex_7_mipmap.ktx2', {layers:7}],
  ['color_grid_zstd.ktx2', {}],
  ['texturearray_bc3_unorm.ktx', {}],
  ['etc2-rgba8.ktx', {}],
];
for (const [name,expected] of cases) test(name, async () => {
  const bytes = new Uint8Array(await readFile(`${fixtures}/${name}`));
  inspectHeader(bytes);
  const document = new module.Document(bytes);
  try {
    const info = document.info();
    for (const [key,value] of Object.entries(expected)) assert.equal(info[key],value,key);
    if (info.needsTranscoding) document.transcode();
    if (name.startsWith('astc')) document.decodeAstc();
    let images = 0;
    for (let mip=0; mip<info.levels; mip++) for (let layer=0; layer<info.layers; layer++) for (let face=0; face<info.faces; face++) for(let slice=0;slice<Math.max(1,info.depth>>mip);slice++) {
      const image = document.image(mip,layer,face,slice);
      image.bytes = image.bytes.slice();
      assert.equal(image.width,Math.max(1,info.width>>mip));
      assert.equal(image.height,Math.max(1,info.height>>mip));
      assert.ok(image.bytes.length);
      if (!image.compressed) {
        const pixels = toFloatPixels(image);
        assert.equal(pixels.length,image.width*image.height*4);
        assert.ok(pixels.every(Number.isFinite));
      }
      images++;
    }
    console.log(`${name}: ${images} subresources`);
    assert.throws(() => document.image(info.levels,0,0,0));
  } finally {document.delete();}
});
test('rejects malformed headers before WASM allocations', () => {
  assert.throws(()=>inspectHeader(new Uint8Array(80)),/signature/);
});
test('float preview preserves negative HDR values', () => {
  const bytes = new Uint8Array(new Float32Array([-4,0.5,12,1]).buffer);
  assert.deepEqual([...toFloatPixels({width:1,height:1,alignment:1,format:0x1908,type:0x1406,bytes})],[-4,0.5,12,1]);
});

test('raw and ZLIB KTX2 preserve exact pixels for every cubemap array subresource', async () => {
  const {ktx2} = await import('./fixtures.mjs');
  for (const scheme of [0,3]) {
    const bytes=ktx2({scheme,layers:2,faces:6,levels:2});
    assert.equal(inspectHeader(bytes).supercompression,scheme);
    const document=new module.Document(bytes);
    try {
      const info=document.info(); assert.equal(info.layers,2); assert.equal(info.faces,6); assert.equal(info.levels,2);
      for(let mip=0;mip<2;mip++) for(let layer=0;layer<2;layer++) for(let face=0;face<6;face++) {
        const image=document.image(mip,layer,face,0), pixelIndex=(layer*6+face)*image.width*image.height;
        assert.deepEqual([...image.bytes.slice(0,4)],[(pixelIndex*37)%256,(pixelIndex*61)%256,mip*91,255]);
      }
    } finally {document.delete();}
  }
});
test('rejects truncated levels, excessive dimensions and unsafe 64-bit offsets', async () => {
  const {ktx2}=await import('./fixtures.mjs');
  const bytes=ktx2();
  assert.throws(()=>inspectHeader(bytes.slice(0,-8)),/outside/);
  const v=new DataView(bytes.buffer);
  v.setBigUint64(80,2n**60n,true); assert.throws(()=>inspectHeader(bytes),/too large/);
  v.setUint32(20,0xffffffff,true); assert.throws(()=>inspectHeader(bytes),/dimensions/);
});
test('packed HDR formats preserve values above one', () => {
  const bytes=new Uint8Array(new Uint32Array([(16<<6)|((15<<6)<<11)|((15<<5)<<22)]).buffer);
  const image={width:1,height:1,alignment:4,format:0x1907,type:0x8c3b,bytes};
  assert.deepEqual([...toFloatPixels(image)],[2,1,1,1]);
});

test('BC software decoding covers all seven formats and cropped edge blocks', async () => {
  const {ktx1}=await import('./fixtures.mjs');
  for (const [format,size,first,expected] of [
    [0x83f1,8,[0,248,224,7],[1,0,0,1]],
    [0x83f2,16,[],[0,0,0,0]],
    [0x83f3,16,[],[0,0,0,0]],
    [0x8dbc,8,[129],[-1,0,0,1]],
    [0x8dbe,16,[129],[-1,0,0,1]],
    [0x8e8f,16,[],[0,0,0,1]],
    [0x8e8c,16,[],[0,0,0,0]],
  ]) {
    const bytes=new Uint8Array(68+size); bytes.set(ktx1().slice(0,68));
    const view=new DataView(bytes.buffer);
    view.setUint32(16,0,true);view.setUint32(24,0,true);view.setUint32(28,format,true);
    view.setUint32(36,1,true);view.setUint32(40,1,true);view.setUint32(64,size,true);bytes.set(first,68);
    const doc=new module.Document(bytes);
    try {const image=doc.image(0,0,0,0);assert.equal(image.compressed,false);assert.deepEqual([...toFloatPixels(image)],expected,`format ${format.toString(16)}`);} finally {doc.delete();}
  }
});
