import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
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

export default defineConfig({
  base: './',
  plugins: [react(), arduinoCliApi()],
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
