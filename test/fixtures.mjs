import {deflateSync} from 'node:zlib';
export function ktx1() {
  const bytes = new Uint8Array(84), v = new DataView(bytes.buffer);
  bytes.set([0xab,0x4b,0x54,0x58,0x20,0x31,0x31,0xbb,0x0d,0x0a,0x1a,0x0a]);
  [0x04030201,0x1401,1,0x1908,0x8058,0x1908,2,2,0,0,1,1,0,16].forEach((n,i)=>v.setUint32(12+i*4,n,true));
  // KTX defaults to right/down: first row is the top of the preview.
  bytes.set([255,0,0,255,0,255,0,255,0,0,255,255,255,255,255,255],68);
  return bytes;
}
export function ktx2({scheme=0, layers=0, faces=1, depth=0, levels=1}={}) {
  const dfd = new Uint8Array(92), d = new DataView(dfd.buffer);
  d.setUint32(0,92,true); d.setUint16(8,2,true); d.setUint16(10,88,true);
  dfd.set([1,1,1,0],12); dfd[20] = scheme ? 0 : 4;
  for (let c=0;c<4;c++) {
    const p=28+c*16; d.setUint16(p,c*8,true); dfd[p+2]=7; dfd[p+3]=c===3?15:c; d.setUint32(p+12,255,true);
  }
  const images=[];
  for(let mip=0;mip<levels;mip++) {
    const width=Math.max(1,2>>mip), height=width, slices=Math.max(1,depth>>mip);
    const raw=new Uint8Array(width*height*Math.max(1,layers)*faces*slices*4);
    for(let i=0;i<raw.length;i+=4) raw.set([(i/4*37)%256,(i/4*61)%256,(mip*91)%256,255],i);
    images.push({raw,data:scheme===3?deflateSync(raw):raw});
  }
  const dfdOffset=80+levels*24;
  let length=Math.ceil((dfdOffset+dfd.length)/8)*8;
  for(let mip=levels-1;mip>=0;mip--) {images[mip].offset=length; length=Math.ceil((length+images[mip].data.length)/8)*8;}
  const bytes=new Uint8Array(length),v=new DataView(bytes.buffer);
  bytes.set([0xab,0x4b,0x54,0x58,0x20,0x32,0x30,0xbb,0x0d,0x0a,0x1a,0x0a]);
  [37,1,2,2,depth,layers,faces,levels,scheme,dfdOffset,dfd.length,0,0].forEach((n,i)=>v.setUint32(12+i*4,n,true));
  bytes.set(dfd,dfdOffset);
  images.forEach(({raw,data,offset},mip)=>{
    v.setBigUint64(80+mip*24,BigInt(offset),true);v.setBigUint64(88+mip*24,BigInt(data.length),true);v.setBigUint64(96+mip*24,BigInt(raw.length),true);bytes.set(data,offset);
  });
  return bytes;
}
