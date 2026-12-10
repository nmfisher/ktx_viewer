import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {resolve,extname,sep} from 'node:path';
import {ktx1,ktx2} from './fixtures.mjs';
const {chromium} = await import(process.env.PLAYWRIGHT_MODULE ?? 'playwright');
const root=fileURLToPath(new URL('../web/',import.meta.url));
const server=createServer(async (request,response)=>{
  const pathname=new URL(request.url,'http://localhost').pathname;
  const path=resolve(root,`.${pathname === '/' ? '/index.html' : pathname}`);
  if (!path.startsWith(root.endsWith(sep)?root:root+sep)) {response.writeHead(403).end();return;}
  try {
    const bytes=await readFile(path);
    response.writeHead(200,{'Content-Type':{'.html':'text/html','.mjs':'text/javascript','.css':'text/css','.wasm':'application/wasm'}[extname(path)]??'application/octet-stream'}).end(bytes);
  } catch {response.writeHead(404).end();}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
let browser;
try {
  browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH??'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',args:['--enable-unsafe-swiftshader']});
  const page=await browser.newPage(); const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.goto(`http://127.0.0.1:${server.address().port}`);
  await page.waitForFunction(()=>document.querySelector('#status').textContent==='Ready');
  const upload=async(name,bytes)=>{
    await page.locator('#file').setInputFiles({name,mimeType:'application/octet-stream',buffer:Buffer.from(bytes)});
    await page.waitForFunction(name=>document.querySelector('#status').textContent===name||document.querySelector('#status').classList.contains('error'),name,{timeout:30000});
    assert.equal(await page.locator('#status').textContent(),name);
    assert.ok(await page.locator('#canvas').isVisible());
  };
  for (const name of ['xubc7','xuastc-6']) {
    await upload(`${name}.ktx2`,await readFile(new URL(`../web/examples/${name}.ktx2`,import.meta.url)));
    assert.match(await page.locator('#details').textContent(), /XUBC7|XUASTC LDR/);
  }
  await page.getByRole('link',{name:/Compare XUBC7/}).click();
  await page.waitForSelector('#metrics:visible');
  assert.match(await page.locator('#match').textContent(), /Every byte matches/);
  await page.locator('#level').selectOption('1');
  await page.locator('#zoom').selectOption('4');
  for (const encoding of ['bc7','xuastc-4','xuastc-6','xuastc-8','xubc7']) {
    await page.locator('#encoding').selectOption(encoding);
    await page.waitForSelector('#metrics:visible');
    assert.equal(await page.locator('#comparison-status').textContent(),'192 × 128 texels · mip 1');
    assert.equal(await page.locator('#sample').evaluate(canvas => canvas.style.width),'768px');
    assert.equal(await page.locator('#match').isVisible(),encoding === 'xubc7');
  }
  await page.getByRole('link',{name:'← KTX Viewer'}).click();
  await upload('orientation.ktx',ktx1());
  assert.equal(await page.locator('#cubemap-controls').isVisible(),false);
  const pixels=await page.locator('#canvas').evaluate(canvas=>{
    const gl=canvas.getContext('webgl2'),p=new Uint8Array(16);gl.readPixels(0,0,2,2,gl.RGBA,gl.UNSIGNED_BYTE,p);return [...p];
  });
  assert.deepEqual(pixels,[0,0,255,255,255,255,255,255,255,0,0,255,0,255,0,255]);
  await page.locator('#channel').selectOption('1');
  const red=await page.locator('#canvas').evaluate(canvas=>{
    const gl=canvas.getContext('webgl2'),p=new Uint8Array(4);gl.readPixels(0,1,1,1,gl.RGBA,gl.UNSIGNED_BYTE,p);return [...p];
  });
  assert.deepEqual(red,[255,255,255,255]);
  await upload('array.ktx2',ktx2({scheme:3,layers:2,faces:6,levels:2}));
  assert.equal(await page.locator('.cubemap-button').count(),6);
  assert.equal(await page.locator('[data-face="0"]').getAttribute('aria-pressed'),'true');
  await page.locator('#layer').selectOption('1'); await page.locator('[data-face="5"]').click();
  assert.equal(await page.locator('[data-face="5"]').getAttribute('aria-pressed'),'true');
  assert.equal(await page.locator('[data-face="0"]').getAttribute('aria-pressed'),'false'); await page.locator('#mip').selectOption('1');
  await page.waitForFunction(()=>document.querySelector('#canvas').width===1&&document.querySelector('#status').textContent==='array.ktx2');
  const fixtures=process.env.KTX_FIXTURES??new URL('../.build/KTX-Software/tests/testimages', import.meta.url).pathname;
  for (const name of ['color_grid_basis.ktx2','cubemap_goldengate_uastc_rdo4_zstd5_rd.ktx2','3dtex_7_reference_u.ktx2','astc_ldr_6x6_arraytex_7_mipmap.ktx2','texturearray_bc3_unorm.ktx','etc2-rgba8.ktx']) {
    await upload(name,await readFile(`${fixtures}/${name}`));
  }
  await upload('lightroom.ktx',await readFile(`${process.env.FILAMENT_SOURCE_DIR??'/Volumes/T7/projects/filament'}/libs/ktxreader/tests/lightroom_ibl.ktx`));
  await page.screenshot({path:'/private/tmp/ktx-viewer-cubemap.png',fullPage:true});
  await page.locator('#file').setInputFiles({name:'bad.ktx2',mimeType:'application/octet-stream',buffer:Buffer.from('not a texture')});
  await page.waitForFunction(()=>document.querySelector('#status').classList.contains('error'));
  assert.match(await page.locator('#status').textContent(),/signature/);
  await upload('recovery.ktx',ktx1());
  await page.locator('#clear').click();
  assert.equal(await page.locator('#canvas').isVisible(),false);
  assert.equal(await page.locator('#controls').isVisible(),false);
  assert.equal(await page.locator('#status').textContent(),'Ready');
  assert.deepEqual(errors,[]);
  await upload('preview.ktx2',await readFile(`${fixtures}/color_grid_basis.ktx2`));
  await page.screenshot({path:'/private/tmp/ktx-viewer-preview.png',fullPage:true});
  console.log('Chrome passed: codec uploads, comparison controls, BC7 block check, pixel orientation, channels, subresources and error recovery.');
} finally {await browser?.close();await new Promise(resolve=>server.close(resolve));}
