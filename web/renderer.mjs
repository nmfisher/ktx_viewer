import {toFloatPixels} from './pixels.mjs';
const vertex = `#version 300 es
out vec2 uv;
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  uv = p; gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;
const fragment = `#version 300 es
precision highp float;
in vec2 uv;
uniform sampler2D image;
uniform vec2 flip;
uniform float exposure;
uniform int channel;
uniform bool toneMap;
uniform bool manualSrgb;
uniform bool premultiplied;
uniform ivec4 swizzle;
out vec4 color;
vec3 linearize(vec3 c) {return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(vec3(0.04045), c));}
vec3 encode(vec3 c) {return mix(c * 12.92, 1.055 * pow(max(c, 0.0), vec3(1.0/2.4)) - 0.055, step(vec3(0.0031308), c));}
float component(vec4 c, int i) {if (i == 4) return 0.0; if (i == 5) return 1.0; return c[i];}
void main() {
  vec2 p = mix(uv, 1.0 - uv, flip);
  vec4 raw = texture(image, p);
  vec4 c = vec4(component(raw,swizzle.x),component(raw,swizzle.y),component(raw,swizzle.z),component(raw,swizzle.w));

  if (channel >= 1 && channel <= 4) {
    float value = c[channel-1]; c = vec4(vec3(value),1.0);
  } else {
    if (manualSrgb) c.rgb = linearize(c.rgb);
    if (premultiplied && c.a > 0.0) c.rgb /= c.a;
    if (channel == 5) c.a = 1.0;
  }
  c.rgb *= exp2(exposure);
  if (toneMap) c.rgb = max(c.rgb, 0.0) / (1.0 + max(c.rgb,0.0));
  // Alpha and individual channel inspection are displayed as raw values.
  vec3 shown = channel >= 1 && channel <= 4 ? c.rgb : encode(c.rgb);
  float tile = mod(floor(gl_FragCoord.x/12.0)+floor(gl_FragCoord.y/12.0),2.0);
  color = vec4(mix(vec3(mix(0.72,0.9,tile)),shown,clamp(c.a,0.0,1.0)),1.0);
}`;
export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    const gl = this.gl = canvas.getContext('webgl2', {alpha: false, antialias: false, preserveDrawingBuffer: true});
    if (!gl) throw new Error('This viewer requires WebGL2.');
    for (const name of ['WEBGL_compressed_texture_s3tc','WEBGL_compressed_texture_s3tc_srgb','EXT_texture_compression_bptc','EXT_texture_compression_rgtc','WEBGL_compressed_texture_etc','WEBGL_compressed_texture_astc','WEBGL_compressed_texture_pvrtc','EXT_texture_norm16']) gl.getExtension(name);
    this.compressedFormats = new Set(gl.getParameter(gl.COMPRESSED_TEXTURE_FORMATS));
    const compile = (type, source) => {
      const shader = gl.createShader(type); gl.shaderSource(shader, source); gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
      return shader;
    };
    this.program = gl.createProgram();
    const shaders = [compile(gl.VERTEX_SHADER, vertex), compile(gl.FRAGMENT_SHADER, fragment)];
    shaders.forEach(s => gl.attachShader(this.program, s)); gl.linkProgram(this.program);
    shaders.forEach(s => gl.deleteShader(s));
    if (!gl.getProgramParameter(this.program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(this.program));
    gl.bindVertexArray(gl.createVertexArray());
  }
  setImage(image) {
    const gl = this.gl;
    if (image.width > gl.getParameter(gl.MAX_TEXTURE_SIZE) || image.height > gl.getParameter(gl.MAX_TEXTURE_SIZE)) throw new Error('Selected image exceeds this GPU’s texture size limit.');
    if (image.compressed && !this.compressedFormats.has(image.internalFormat)) throw new Error(`This GPU cannot display compressed format 0x${image.internalFormat.toString(16)}. Software fallback for this format is not available yet.`);
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    while (gl.getError() !== gl.NO_ERROR) { /* discard previous errors */ }
    try {
      if (image.compressed) {
        gl.compressedTexImage2D(gl.TEXTURE_2D, 0, image.internalFormat, image.width, image.height, 0, image.bytes);
        this.manualSrgb = false;
      } else {
        const converted = image.pixels ?? toFloatPixels(image);
        gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, image.width, image.height, 0, gl.RGBA, gl.FLOAT, converted);
        this.manualSrgb = image.info.transfer === 2;
      }
      const error = gl.getError();
      if (error) throw new Error(`Texture upload failed (WebGL 0x${error.toString(16)}).`);
    } catch (error) { gl.deleteTexture(texture); throw error; }
    if (this.texture) gl.deleteTexture(this.texture);
    this.texture = texture; this.image = image;
    this.canvas.width = image.width; this.canvas.height = image.height;
  }
  draw({exposure = 0, channel = 0, toneMap = false} = {}) {
    if (!this.texture) return;
    const gl = this.gl, info = this.image.info;
    gl.viewport(0,0,this.canvas.width,this.canvas.height); gl.useProgram(this.program);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D,this.texture);
    const u = name => gl.getUniformLocation(this.program, name);
    gl.uniform1i(u('image'),0);
    gl.uniform2f(u('flip'), info.orientation[0] === 'l' ? 1 : 0, info.orientation[1] === 'u' ? 0 : 1);
    gl.uniform1f(u('exposure'),exposure); gl.uniform1i(u('channel'),channel);
    gl.uniform1i(u('toneMap'),toneMap); gl.uniform1i(u('manualSrgb'),this.manualSrgb);
    gl.uniform1i(u('premultiplied'),info.premultiplied);
    const swizzle = /^[rgba01]{4}$/.test(info.swizzle) ? info.swizzle : 'rgba';
    gl.uniform4iv(u('swizzle'), [...swizzle].map(c => 'rgba01'.indexOf(c)));
    gl.drawArrays(gl.TRIANGLES,0,3);
  }
  clear() {
    const gl = this.gl;
    if (this.texture) gl.deleteTexture(this.texture);
    this.texture = null; this.image = null;
    gl.clearColor(0.95,0.95,0.95,1); gl.clear(gl.COLOR_BUFFER_BIT);
  }
}
