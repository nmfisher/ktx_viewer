import {Renderer} from './renderer.mjs';
import {MAX_FILE_BYTES} from './ktx-header.mjs';
const $ = id => document.getElementById(id);
class Decoder {
  constructor() {
    this.worker = new Worker(new URL('./decoder-worker.mjs', import.meta.url), {type:'module'});
    this.pending = new Map(); this.next = 0;
    this.worker.onmessage = ({data}) => {
      const request = this.pending.get(data.id); if (!request) return;
      this.pending.delete(data.id);
      if (data.error) request.reject(new Error(data.error)); else request.resolve(data.result);
    };
    this.worker.onerror = event => this.close(new Error(event.message || 'Decoder worker failed.'));
  }
  request(action, values = {}, transfer = []) {
    return new Promise((resolve,reject) => {
      const id = ++this.next; this.pending.set(id,{resolve,reject});
      this.worker.postMessage({id,action,...values},transfer);
    });
  }
  close(error = new DOMException('Cancelled','AbortError')) {
    this.worker.terminate();
    for (const {reject} of this.pending.values()) reject(error);
    this.pending.clear();
  }
}
let renderer, decoder, info, filename, generation = 0, selectionGeneration = 0, currentFace = 0;
function status(message, error = false) {
  $('status').textContent = message; $('status').classList.toggle('error',error);
}
function draw() {
  renderer?.draw({exposure: Number($('exposure').value),channel: Number($('channel').value),toneMap: $('tone-map').checked});
  $('exposure-value').value = `${$('exposure').value} EV`;
}
function select(id, count, labels) {
  const element = $(id); element.replaceChildren();
  for (let i = 0; i < count; i++) element.add(new Option(labels?.[i] ?? String(i),String(i)));
  element.parentElement.hidden = count <= 1;
}
function selection() {return {mip: +$('mip').value,layer: +$('layer').value,face: currentFace,slice: +$('slice').value};}
async function preview() {
  if (!decoder || !info) return;
  const current = generation, request = ++selectionGeneration, currentDecoder = decoder;
  status('Decoding selected image…');
  try {
    const image = await currentDecoder.request('image',{selection: selection()});
    if (current !== generation || request !== selectionGeneration) return;
    renderer.setImage(image); draw();
    $('canvas').hidden = false; $('placeholder').hidden = true;
    $('preview-format').textContent = `Preview: ${image.width} × ${image.height} · ${image.compressed ? `GPU format 0x${image.internalFormat.toString(16)}` : 'RGBA float display'}`;
    const warning = info.primaries > 1 || ![1,2].includes(info.transfer)
      ? ' · Color space is not fully supported; colors may differ.' : '';
    status(`${filename}${warning}`);
  } catch (error) {
    if (current !== generation || request !== selectionGeneration || error.name === 'AbortError') return;
    renderer.clear(); $('canvas').hidden = true; $('placeholder').hidden = false;
    $('empty').textContent = 'Metadata is available, but this image cannot be previewed.';
    $('preview-format').textContent = ''; status(error.message,true);
  }
}
async function open(file) {
  if (!file || !renderer) return;
  const current = ++generation; ++selectionGeneration;
  decoder?.close(); decoder = null; info = null;
  renderer.clear(); $('canvas').hidden = true; $('placeholder').hidden = false;
  $('empty').textContent = 'Loading texture…'; $('controls').hidden = true; $('metadata').hidden = true;
  $('clear').disabled = false; status(`Reading ${file.name}…`);
  try {
    if (file.size > MAX_FILE_BYTES) throw new Error('File exceeds the 256 MiB limit.');
    const bytes = await file.arrayBuffer(); if (current !== generation) return;
    decoder = new Decoder();
    info = await decoder.request('open',{bytes},[bytes]); if (current !== generation) return;
    filename = file.name;
    select('mip', info.levels); select('layer',info.layers); currentFace = 0; updateFaceButtons(); $('cubemap-controls').hidden = info.faces !== 6; select('slice',info.depth);
    $('exposure').value = '0'; $('tone-map').checked = false; $('channel').value = '0';
    $('controls').hidden = false; $('metadata').hidden = false;
    const details = {
      Container: `KTX ${info.version}`,
      Dimensions: `${info.width} × ${info.height}${info.dimensions === 3 ? ` × ${info.depth}` : ''}`,
      Subresources: `${info.levels} mip(s), ${info.layers} layer(s), ${info.faces} face(s)`,
      Format: info.version === 2 ? `VkFormat ${info.vkFormat}${info.needsTranscoding ? ' · Basis Universal' : ''}` : `GL 0x${info.glInternalFormat.toString(16)}`,
      Supercompression: ['None','BasisLZ','Zstandard','ZLIB'][info.supercompression],
      Color: `Transfer ${info.transfer}, primaries ${info.primaries}${info.premultiplied ? ', premultiplied alpha' : ''}`,
      Orientation: info.orientation.replaceAll('\0',''), Swizzle: info.swizzle || 'rgba',
    };
    $('details').replaceChildren();
    for (const [key,value] of Object.entries(details)) {
      const term = document.createElement('dt'), definition = document.createElement('dd');
      term.textContent = key; definition.textContent = value; $('details').append(term,definition);
    }
    await preview();
  } catch (error) {
    if (current !== generation || error.name === 'AbortError') return;
    decoder?.close(); decoder = null; info = null;
    $('empty').textContent = 'Choose another KTX or KTX2 file.'; status(error.message,true);
  }
}
$('file').onchange = () => {open($('file').files[0]); $('file').value = '';};
$('choose').onclick = () => $('file').click();
$('clear').onclick = () => {
  ++generation; ++selectionGeneration; decoder?.close(); decoder = null; info = null;
  renderer?.clear(); $('canvas').hidden = true; $('placeholder').hidden = false;
  $('empty').textContent = 'Drag a .ktx or .ktx2 file here, or click to select';
  $('controls').hidden = true; $('metadata').hidden = true; $('clear').disabled = true; status('Ready');
};
for (const event of ['dragover','drop']) document.addEventListener(event,e => e.preventDefault());
$('drop').ondrop = event => open(event.dataTransfer.files[0]);
$('drop').onclick = () => { if (renderer) $('file').click(); };
$('drop').onkeydown = event => {
  if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); $('drop').click(); }
};
function updateFaceButtons() {
  for (const button of document.querySelectorAll('.cubemap-button')) {
    const active = Number(button.dataset.face) === currentFace;
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
  }
}
for (const button of document.querySelectorAll('.cubemap-button')) button.onclick = () => {
  if (!info || info.faces !== 6) return;
  currentFace = Number(button.dataset.face); updateFaceButtons(); preview();
};
for (const id of ['mip','layer','slice']) $(id).onchange = () => {
  if (id === 'mip') select('slice',Math.max(1,info.depth >> +$('mip').value));
  preview();
};
for (const id of ['channel','exposure','tone-map']) $(id).oninput = draw;
$('canvas').addEventListener('webglcontextlost', event => {
  event.preventDefault(); ++generation; decoder?.close(); decoder = null; info = null;
  $('controls').hidden = true; status('Graphics context lost. Wait for recovery, then reopen the file.',true);
});
$('canvas').addEventListener('webglcontextrestored', () => {
  try {renderer = new Renderer($('canvas')); status('Graphics restored. Reopen the file.');} catch (error) {status(error.message,true);}
});
try {renderer = new Renderer($('canvas')); status('Ready');} catch (error) {status(error.message,true); $('choose').disabled = true;}
