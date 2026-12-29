/**
 * 單機版本機伺服器（無外部相依套件）。
 * - 提供 dist/ 靜態網頁
 * - 提供 /api/arduino/* 呼叫專案內的 Arduino CLI 進行驗證與上傳
 *
 * 用法：node serve-standalone.mjs --root <專案目錄> [--port 4173] [--no-open]
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { exec } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createArduinoService } from './arduino-cli-service.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);

function readFlag(name) {
  const idx = args.indexOf(name);
  return idx >= 0 ? args[idx + 1] : undefined;
}

const noOpen = args.includes('--no-open');
const requestedPort = Number(readFlag('--port') || 0);
const projectRoot = path.resolve(readFlag('--root') || path.join(__dirname, '..'));
const distDir = path.join(projectRoot, 'dist');

if (!fs.existsSync(path.join(distDir, 'index.html'))) {
  console.error(`[錯誤] 找不到 ${path.join(distDir, 'index.html')}，請先執行 npm.cmd run build`);
  process.exit(1);
}

const arduino = createArduinoService({ projectRoot });

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.gif': 'image/gif',
  '.cur': 'image/x-icon',
  '.ico': 'image/x-icon',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
  '.gz': 'application/gzip',
  '.tar': 'application/x-tar',
};

function serveStatic(req, res) {
  const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
  const relPath = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
  const fullPath = path.resolve(distDir, relPath);

  if (!fullPath.startsWith(distDir) || !fs.existsSync(fullPath) || fs.statSync(fullPath).isDirectory()) {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    fs.createReadStream(path.join(distDir, 'index.html')).pipe(res);
    return;
  }

  const ext = path.extname(fullPath).toLowerCase();
  res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
  fs.createReadStream(fullPath).pipe(res);
}

const server = http.createServer(async (req, res) => {
  if (await arduino.handle(req, res)) return;
  serveStatic(req, res);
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
