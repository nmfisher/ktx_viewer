import {Decoder} from './decoder-client.mjs';
import {inspectHeader} from './ktx-header.mjs';
import {Renderer} from './renderer.mjs';

const $ = id => document.getElementById(id);
const files = new Map();
let renderer, decoder, generation = 0;

function sample(name) {
  if (!files.has(name)) {
    const loaded = fetch(`./examples/${name}.ktx2`).then(async response => {
      if (!response.ok) throw new Error('Could not load the example texture.');
      const bytes = await response.arrayBuffer();
      return {bytes, header: inspectHeader(new Uint8Array(bytes))};
    }).catch(error => { files.delete(name); throw error; });
    files.set(name, loaded);
  }
  return files.get(name);
}

function zoom() {
  const canvas = $('sample'), factor = Number($('zoom').value);
  canvas.style.width = `${canvas.width * factor}px`;
  canvas.style.height = `${canvas.height * factor}px`;
}

function referenceLevel(bytes, mip) {
  const view = new DataView(bytes);
  const entry = 80 + mip * 24;
  return new Uint8Array(bytes, Number(view.getBigUint64(entry, true)), Number(view.getBigUint64(entry + 8, true)));
}

const size = bytes => `${bytes.toLocaleString('en-US')} bytes`;
async function render() {
  const request = ++generation;
  const name = $('encoding').value;
  const viewport = document.querySelector('.texture-viewport');
  const scroll = [viewport.scrollLeft, viewport.scrollTop];
  $('download').href = `./examples/${name}.ktx2`;
  $('comparison-status').textContent = 'Decoding example…';
  $('metrics').hidden = true;
  try {
    const {bytes, header} = await sample(name);
    if (request !== generation) return;
    // The examples share a mip chain. Preserve the selection across encodings.
    if ($('level').length !== header.levels) {
      $('level').replaceChildren(...Array.from({length: header.levels}, (_, mip) => new Option(mip, mip)));
    }
    const mip = Number($('level').value);
    const info = await decoder.request('open', {bytes});
    if (request !== generation) return;
    const options = {selection: {mip, layer: 0, face: 0, slice: 0}};
    if (name === 'xubc7') {
      const reference = await sample('bc7');
      if (request !== generation) return;
      options.referenceBlocks = referenceLevel(reference.bytes, mip).slice();
    }
    const image = await decoder.request('image', options);
    if (request !== generation) return;
    renderer.setImage(image);
    renderer.draw();
    $('sample').hidden = false;
    zoom();
    viewport.scrollTo(...scroll);
    const target = name.startsWith('xuastc') ? 'ASTC' : 'BC7';
    const columns = Math.ceil(image.width / (info.blockWidth ?? 4));
    const rows = Math.ceil(image.height / (info.blockHeight ?? 4));
    $('file-size').textContent = size(bytes.byteLength);
    $('block-label').textContent = `${target} blocks · mip ${mip}`;
    $('block-size').textContent = size(columns * rows * 16);
    $('match-label').hidden = $('match').hidden = name !== 'xubc7';
    $('match').textContent = image.blockMatch ? 'Every byte matches the reference' : 'Blocks differ from the reference';
    $('metrics').hidden = false;
    $('comparison-status').textContent = `${image.width} × ${image.height} texels · mip ${mip}`;
  } catch (error) {
    if (request !== generation) return;
    $('sample').hidden = true;
    $('comparison-status').textContent = error.message;
  }
}

try {
  renderer = new Renderer($('sample'));
  decoder = new Decoder();
  $('encoding').onchange = $('level').onchange = render;
  $('zoom').onchange = zoom;
  render();
} catch (error) { $('comparison-status').textContent = error.message; }
