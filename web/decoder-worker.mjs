import {toFloatPixels} from './pixels.mjs';
import {inspectHeader} from './ktx-header.mjs';
let module, document, sourceInfo;
const modules = new Map();
async function loadModule(path) {
  if (!modules.has(path)) modules.set(path, import(path).then(({default: create}) => create()));
  return modules.get(path);
}
// Serialize requests even while the module is initializing.
let queue = Promise.resolve();
self.onmessage = ({data}) => {
  queue = queue.then(async () => {
    try {
      let result;
      if (data.action === 'open') {
        const bytes = new Uint8Array(data.bytes);
        const header = inspectHeader(bytes);
        document?.delete(); document = null;
        const extended = header.supercompression === 5 || header.supercompression === 6;
        module = await loadModule(extended ? './vendor/basis_preview.mjs' : './vendor/ktx_decoder.mjs');
        document = new module.Document(bytes);
        if (extended) {
          sourceInfo = {...header, ...document.info(), layers: Math.max(1, header.layers), depth: 1, dimensions: 2};
        } else {
          sourceInfo = {...document.info(), supercompression: header.supercompression};
          if (sourceInfo.needsTranscoding) document.transcode();
          const format = sourceInfo.vkFormat;
          if ((format >= 157 && format <= 184) || (format >= 1000066000 && format <= 1000066013)) document.decodeAstc();
        }
        result = sourceInfo;
      } else if (data.action === 'image') {
        if (!document) throw new Error('Open a texture first.');
        const {mip, layer, face, slice} = data.selection;
        result = document.image(mip, layer, face, slice);
        // WASM views must be copied before any allocation or worker transfer.
        result.bytes = result.bytes.slice();
        result.info = sourceInfo.codec ? sourceInfo : document.info();
        if (data.referenceBlocks && sourceInfo.codec === 'XUBC7') {
          const blocks = document.bc7Blocks();
          result.blockMatch = blocks.length === data.referenceBlocks.length &&
            blocks.every((byte, i) => byte === data.referenceBlocks[i]);
        }
        if (!result.compressed) {
          result.pixels = toFloatPixels(result);
          delete result.bytes;
        }
      } else if (data.action === 'close') {
        document?.delete(); document = null; result = null;
      } else throw new Error('Unknown decoder request.');
      self.postMessage({id: data.id, result}, result?.pixels ? [result.pixels.buffer] : result?.bytes ? [result.bytes.buffer] : []);
    } catch (error) {
      if (data.action === 'open') { document?.delete(); document = null; }
      let message = error?.message ?? String(error);
      if (typeof error === 'number' && module?.getExceptionMessage) {
        message = module.getExceptionMessage(error)[1];
        module.decrementExceptionRefcount(error);
      }
      self.postMessage({id: data.id, error: message});
    }
  });
};
