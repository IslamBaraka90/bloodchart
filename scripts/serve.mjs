import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { markets } from './markets.mjs';

const root = new URL('../web/', import.meta.url);
const types = {
  html: 'text/html; charset=utf-8', css: 'text/css', js: 'text/javascript',
  svg: 'image/svg+xml', wasm: 'application/wasm',
};
export const server = createServer(async (request, response) => {
  const path = request.url.split('?')[0];
  if (path.startsWith('/api/')) return markets(request,response);
  const file = path === '/' ? 'index.html' : path.slice(1);
  const type = types[file.split('.').at(-1)];
  if (type && /^[\w-]+\.\w+$/.test(file)) {
    try {
      const bytes = await readFile(new URL(file, root));
      response.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' });
      response.end(bytes);
      return;
    } catch { /* Missing assets get the same response as unknown paths. */ }
  }
  response.writeHead(404);
  response.end('Not found');
});
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const port = Number(process.env.PORT || 4173);
  server.listen(port, '127.0.0.1', () => console.log('BloodChart at http://127.0.0.1:' + port));
}
