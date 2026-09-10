function half(value) {
  const sign = value & 0x8000 ? -1 : 1, exponent = value >> 10 & 31, fraction = value & 1023;
  return exponent === 31 ? (fraction ? NaN : sign * Infinity) : sign * (exponent ? 2 ** (exponent - 15) * (1 + fraction / 1024) : 2 ** -14 * fraction / 1024);
}
// Convert scalar data to float for one shader across integer, normalized and HDR inputs.
export function toFloatPixels(image) {
  const components = new Map([[0x1903,1],[0x8227,2],[0x1907,3],[0x1908,4],[0x80e0,3],[0x80e1,4],[0x8d94,1],[0x8228,2],[0x8d98,3],[0x8d99,4],[0x1909,1],[0x190a,2],[0x1906,1]]).get(image.format);
  if (!components) throw new Error(`Unsupported pixel layout 0x${image.format.toString(16)}.`);
  const types = new Map([[0x1400,[1,'getInt8',127]],[0x1401,[1,'getUint8',255]],[0x1402,[2,'getInt16',32767]],[0x1403,[2,'getUint16',65535]],[0x1404,[4,'getInt32',2147483647]],[0x1405,[4,'getUint32',4294967295]],[0x1406,[4,'getFloat32',1]],[0x140b,[2,'getUint16',1]]]);
  if ([0x8363,0x8033,0x8034,0x8368,0x8c3a,0x8c3b,0x8c3e].includes(image.type)) return packedPixels(image);
  const type = types.get(image.type);
  if (!type) throw new Error(`Packed pixel type 0x${image.type.toString(16)} is not supported yet.`);
  const [size, method, scale] = type;
  const row = Math.ceil(image.width * components * size / image.alignment) * image.alignment;
  if ((image.height-1)*row + image.width*components*size > image.bytes.byteLength) throw new Error('Truncated pixel data.');
  const v = new DataView(image.bytes.buffer, image.bytes.byteOffset, image.bytes.byteLength);
  const result = new Float32Array(image.width * image.height * 4);
  const integer = [0x8d94,0x8228,0x8d98,0x8d99].includes(image.format);
  for (let y = 0; y < image.height; y++) for (let x = 0; x < image.width; x++) {
    const p = (y * image.width + x) * 4;
    result[p+3] = 1;
    for (let c = 0; c < components; c++) {
      let value = v[method](y*row+(x*components+c)*size, true);
      if (image.type === 0x140b) value = half(value);
      else if (!integer && image.type !== 0x1406) value = Math.max(-1, value / scale);
      result[p+c] = value;
    }
    if ([0x80e0,0x80e1].includes(image.format)) [result[p],result[p+2]] = [result[p+2],result[p]];
    if ([0x1909,0x190a].includes(image.format)) {
      if (components === 2) result[p+3] = result[p+1];
      result[p+1] = result[p+2] = result[p];
    }
    if (image.format === 0x1906) {result[p+3] = result[p]; result[p] = result[p+1] = result[p+2] = 0;}
  }
  return result;
}

function unsignedFloat(value, mantissaBits) {
  const exponent = value >> mantissaBits, fraction = value & ((1 << mantissaBits) - 1);
  return exponent === 31 ? (fraction ? NaN : Infinity) : exponent ? 2 ** (exponent - 15) * (1 + fraction / 2 ** mantissaBits) : 2 ** -14 * fraction / 2 ** mantissaBits;
}
function packedPixels(image) {
  // Older Filament KTX1 writers used R11F_G11F_B10F as the pixel type too.
  const type = image.type === 0x8c3a && image.internalFormat === 0x8c3a ? 0x8c3b : image.type;
  const size = [0x8363,0x8033,0x8034].includes(type) ? 2 : 4;
  const row = Math.ceil(image.width * size / image.alignment) * image.alignment;
  if ((image.height-1)*row + image.width*size > image.bytes.byteLength) throw new Error('Truncated packed pixel data.');
  const view = new DataView(image.bytes.buffer,image.bytes.byteOffset,image.bytes.byteLength);
  const result = new Float32Array(image.width*image.height*4);
  for (let y=0; y<image.height; y++) for (let x=0; x<image.width; x++) {
    const n = size === 2 ? view.getUint16(y*row+x*size,true) : view.getUint32(y*row+x*size,true);
    let c;
    switch (type) {
      case 0x8363: c=[(n>>11)/31,((n>>5)&63)/63,(n&31)/31,1]; break;
      case 0x8033: c=[(n>>12)/15,((n>>8)&15)/15,((n>>4)&15)/15,(n&15)/15]; break;
      case 0x8034: c=[(n>>11)/31,((n>>6)&31)/31,((n>>1)&31)/31,n&1]; break;
      case 0x8368: {
        const integer = image.format === 0x8d99;
        c=[(n&1023)/(integer?1:1023),((n>>>10)&1023)/(integer?1:1023),((n>>>20)&1023)/(integer?1:1023),(n>>>30)/(integer?1:3)]; break;
      }
      case 0x8c3b: c=[unsignedFloat(n&2047,6),unsignedFloat((n>>>11)&2047,6),unsignedFloat(n>>>22,5),1]; break;
      case 0x8c3e: {const scale=2**((n>>>27)-24); c=[(n&511)*scale,((n>>>9)&511)*scale,((n>>>18)&511)*scale,1]; break;}
      default: throw new Error('Unsupported packed pixel type.');
    }
    if ([0x80e0,0x80e1].includes(image.format)) [c[0],c[2]]=[c[2],c[0]];
    result.set(c,(y*image.width+x)*4);
  }
  return result;
}
