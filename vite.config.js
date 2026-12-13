import { defineConfig } from 'vite';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const rootDir = dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  appType: 'mpa',
  server: { allowedHosts: true },
  preview: { allowedHosts: true },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    rollupOptions: {
      input: {
        main: resolve(rootDir, 'index.html'),
        browse: resolve(rootDir, 'browse/index.html'),
        updates: resolve(rootDir, 'updates/index.html'),
      },
    },
  },
});
