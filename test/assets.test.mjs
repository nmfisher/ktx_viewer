import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../cloudflare/src/index.js';
test('asset responses preserve status, MIME type, cache headers and body',async()=>{
  for(const [status,type] of [[200,'text/css'],[404,'text/html'],[200,'application/wasm']]) {
    const response=await worker.fetch(new Request('https://example.test/asset'),{ASSETS:{fetch:async()=>new Response('body',{status,headers:{'Content-Type':type,ETag:'test'}})}});
    assert.equal(response.status,status);assert.equal(response.headers.get('Content-Type'),type);assert.equal(response.headers.get('ETag'),'test');assert.equal(await response.text(),'body');
  }
});
