import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {resolve,extname,sep} from 'node:path';
const root=fileURLToPath(new URL('../web/',import.meta.url));
const server=createServer(async(request,response)=>{
  const pathname=new URL(request.url,'http://localhost').pathname;
  const path=resolve(root,`.${pathname==='/'?'/index.html':pathname}`);
  if (!path.startsWith(root.endsWith(sep)?root:root+sep)) {response.writeHead(403).end();return;}
  try {
    const data=await readFile(path);
    response.writeHead(200,{'Content-Type':{'.html':'text/html','.xml':'application/xml','.mjs':'text/javascript','.css':'text/css','.wasm':'application/wasm'}[extname(path)]??'application/octet-stream'}).end(data);
  } catch {response.writeHead(404).end('Not found');}
});
server.listen(Number(process.env.PORT??8080),'127.0.0.1',()=>console.log(`Viewer: http://127.0.0.1:${server.address().port}`));
