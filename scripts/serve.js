// Small static file server for playing locally. No dependencies.
//   npm start                 http://localhost:8080
//   npm start -- --lan        also reachable from a phone on the same network
//   PORT=3000 npm start
import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { realpath, stat } from 'node:fs/promises';
import { networkInterfaces } from 'node:os';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.md': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon',
  '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json', '.txt': 'text/plain; charset=utf-8',
};
const root = await realpath(resolve(fileURLToPath(import.meta.url), '../..'));
const lan = process.argv.includes('--lan');

const server = createServer(async (req, res) => {
  const fail = (code, text) => { res.writeHead(code, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end(text); };
  if (req.method !== 'GET' && req.method !== 'HEAD') return fail(405, 'Method not allowed');
  try {
    const path = decodeURIComponent(req.url.split(/[?#]/)[0]);
    if (path.includes('\0') || path.split(/[\\/]/).some(p => p.startsWith('.'))) return fail(404, 'Not found'); // also hides .git
    let file = join(root, path);
    if ((await stat(file)).isDirectory()) file = join(file, 'index.html');
    file = await realpath(file);                          // a link must not lead out of the project either
    if (!file.startsWith(root + sep)) return fail(404, 'Not found');
    const info = await stat(file);
    if (!info.isFile()) return fail(404, 'Not found');
    res.writeHead(200, { 'Content-Type': TYPES[extname(file).toLowerCase()] || 'application/octet-stream', 'Content-Length': info.size, 'Cache-Control': 'no-cache' });
    if (req.method === 'HEAD') return res.end();
    createReadStream(file).on('error', () => res.destroy()).pipe(res);
  } catch (e) {
    fail(e instanceof URIError ? 400 : 404, 'Not found');
  }
});

let port = Number(process.env.PORT) || 8080, tries = 0;
server.on('error', e => {
  if (e.code === 'EADDRINUSE' && !process.env.PORT && tries++ < 20) return listen(++port);
  console.error(e.code === 'EADDRINUSE' ? `Port ${port} is taken. Try PORT=3000 npm start` : e.message);
  process.exit(1);
});
const listen = p => server.listen(p, lan ? '0.0.0.0' : 'localhost');
server.on('listening', () => {
  console.log(`Regolith Works: http://localhost:${port}`);
  if (lan) for (const list of Object.values(networkInterfaces())) for (const a of list) if (a.family === 'IPv4' && !a.internal) console.log(`On your network: http://${a.address}:${port}`);
  console.log('Ctrl+C stops the server.');
});
listen(port);
