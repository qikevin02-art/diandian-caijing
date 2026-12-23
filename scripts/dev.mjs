// 本地开发服务器（等价 wrangler dev 的简化版，无需安装任何依赖）
// 用法：npm run dev  然后打开 http://127.0.0.1:8787
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import worker from '../src/worker.js';

const ROOT = new URL('../public/', import.meta.url).pathname;
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json', '.txt': 'text/plain; charset=utf-8' };
const port = +(process.env.PORT || 8787);

const env = {
  ASSETS: {
    async fetch(request) {
      const url = new URL(request.url);
      let path = decodeURIComponent(url.pathname);
      if (path === '/') path = '/index.html';
      const file = normalize(join(ROOT, path));
      if (!file.startsWith(ROOT)) return new Response('Forbidden', { status: 403 });
      try {
        const body = await readFile(file);
        return new Response(body, { headers: { 'content-type': MIME[extname(file)] || 'application/octet-stream' } });
      } catch {
        const body = await readFile(join(ROOT, 'index.html'));
        return new Response(body, { headers: { 'content-type': MIME['.html'] } });
      }
    },
  },
};

createServer(async (req, res) => {
  const request = new Request(`http://127.0.0.1:${port}${req.url}`, { method: req.method, headers: req.headers });
  const response = await worker.fetch(request, env, { waitUntil() {} });
  res.writeHead(response.status, Object.fromEntries(response.headers));
  res.end(Buffer.from(await response.arrayBuffer()));
}).listen(port, () => console.log(`典典财经本地版：http://127.0.0.1:${port}`));
