import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
// @ts-expect-error - 純 JavaScript 模組（無型別宣告）
import { createArduinoService } from './scripts/arduino-cli-service.mjs';

const projectRoot = fileURLToPath(new URL('.', import.meta.url));

/** 讓 `npm run dev` / `npm run preview` 也能使用 /api/arduino/* 驗證與上傳 */
function arduinoCliApi(): Plugin {
  const service = createArduinoService({ projectRoot });
  const middleware = (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    service
      .handle(req, res)
      .then((handled: boolean) => {
        if (!handled) next();
      })
      .catch(() => next());
  };
  return {
    name: 'arduino-cli-api',
    configureServer(server) {
      server.middlewares.use(middleware);
    },
    configurePreviewServer(server) {
      server.middlewares.use(middleware);
    },
  };
}

/** 產生 dist/sw.js：列出線上版離線使用時要儲存的檔案 */
function offlineServiceWorker(): Plugin {
  const sha256 = (data: string | Buffer) => createHash('sha256').update(data);
  // Git 在 Windows 可能把換行轉成 CRLF；統一成 LF，讓各平台建置結果相同
  const readNormalized = (file: string) =>
    /\.(html|js|css|svg|webmanifest)$/.test(file)
      ? readFileSync(file, 'utf8').replace(/\r\n/g, '\n')
      : readFileSync(file);
  return {
    name: 'offline-service-worker',
    apply: 'build',
    writeBundle(options) {
      const outDir = options.dir!;
      const files = readdirSync(outDir, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => path.relative(outDir, path.join(entry.parentPath, entry.name)).replaceAll(path.sep, '/'))
        // 編譯器約 15 MB，由 src/offline/toolchainCache.ts 在背景另外下載
        .filter((file) => file !== 'sw.js' && !file.startsWith('avr-wasm/'))
        .sort()
        .map((file) => [file, `sha256-${sha256(readNormalized(path.join(outDir, file))).digest('base64')}`]);
      const template = readNormalized(path.join(projectRoot, 'src/offline/serviceWorker.js')) as string;
      const list = JSON.stringify(files, null, 2);
      const version = sha256(template + list).digest('hex').slice(0, 12);
      writeFileSync(
        path.join(outDir, 'sw.js'),
        template.replace('__VERSION__', () => version).replace('__FILES__', () => list),
      );
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [react(), arduinoCliApi(), offlineServiceWorker()],
  worker: {
    format: 'es',
  },
  resolve: {
    preserveSymlinks: true,
  },
  server: {
    port: 5173,
    strictPort: false,
  },
  preview: {
    port: 4173,
    strictPort: false,
  },
});
