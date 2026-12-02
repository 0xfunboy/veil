import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('.', import.meta.url));
const backendPort = process.env.PORT || '8790';
export default defineConfig({
  root,
  resolve: { alias: { '@veil/avatar-runtime': path.resolve(root, '../../packages/avatar-runtime/src/index.mjs') } },
  server: {
    host: '0.0.0.0', port: 5173, strictPort: true,
    allowedHosts: true,
    proxy: {
      '/api': { target: `http://127.0.0.1:${backendPort}`, changeOrigin: false },
      '/ws': { target: `ws://127.0.0.1:${backendPort}`, ws: true, changeOrigin: false }
    }
  },
  build: {
    outDir: path.resolve(root, '../../dist/client'),
    emptyOutDir: true,
    copyPublicDir: false,
    chunkSizeWarningLimit: 1600
  }
});
