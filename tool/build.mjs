import {cp, mkdir, access, mkdtemp, rename} from 'node:fs/promises';
const root = new URL('../',import.meta.url);
await access(new URL('web/vendor/ktx_decoder.wasm',root));
await mkdir(new URL('.build/',root),{recursive:true});
await mkdir(new URL('cloudflare/dist/',root),{recursive:true});
const stage = await mkdtemp(new URL('.build/site-',root));
for (const file of ['index.html','texture-compression.html','compression.mjs','examples','decoder-client.mjs','sitemap.xml','style.css','viewer.mjs','renderer.mjs','pixels.mjs','decoder-worker.mjs','ktx-header.mjs','vendor']) {
  await cp(new URL(`web/${file}`,root),`${stage}/${file}`,{recursive:true});
}
// Preserve the previous generated site while removing stale Dart assets from the output.
try {await rename(new URL('cloudflare/dist/web',root),`${stage}-previous`);} catch (error) {if(error.code!=='ENOENT')throw error;}
await rename(stage,new URL('cloudflare/dist/web',root));
console.log('Built static viewer in cloudflare/dist/web');
