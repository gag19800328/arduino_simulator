/**
 * Zero-dependency local HTTP server for running the built offline standalone app.
 * Automatically picks an available port and launches the user's default browser.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { exec } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const args = process.argv.slice(2);
const noOpen = args.includes('--no-open');
const portFlagIdx = args.indexOf('--port');
const requestedPort =
  portFlagIdx >= 0 && args[portFlagIdx + 1] ? Number(args[portFlagIdx + 1]) : 0;
const positionalDir = args.find(
  (a, idx) => !a.startsWith('--') && (portFlagIdx < 0 || idx !== portFlagIdx + 1),
);
const distDir = positionalDir
  ? path.resolve(positionalDir)
  : path.resolve(__dirname, '..', 'dist');

if (!fs.existsSync(path.join(distDir, 'index.html'))) {
  console.error('[錯誤] 找不到 dist/index.html，請先執行 npm.cmd run build');
  process.exit(1);
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

const server = http.createServer((req, res) => {
  const urlPath = (req.url || '/').split('?')[0];
  const relPath = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
  const fullPath = path.resolve(distDir, relPath);

  if (!fullPath.startsWith(distDir) || !fs.existsSync(fullPath) || fs.statSync(fullPath).isDirectory()) {
    const indexPath = path.join(distDir, 'index.html');
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    fs.createReadStream(indexPath).pipe(res);
    return;
  }

  const ext = path.extname(fullPath).toLowerCase();
  res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
  fs.createReadStream(fullPath).pipe(res);
});

server.listen(requestedPort, '127.0.0.1', () => {
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 4173;
  const url = `http://127.0.0.1:${port}`;
  console.log('====================================================');
  console.log(' Scratch 3 → Arduino C/C++ 單機版已啟動（完全離線）');
  console.log(` 網址：${url}`);
  console.log(' 按 Ctrl+C 或關閉此視窗即可結束程式');
  console.log('====================================================');

  if (noOpen) return;

  if (process.platform === 'win32') {
    exec(`start "" "${url}"`);
  } else if (process.platform === 'darwin') {
    exec(`open "${url}"`);
  } else {
    exec(`xdg-open "${url}"`);
  }
});
