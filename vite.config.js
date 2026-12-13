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
      output: {
        manualChunks(id) {
          if (!id.includes('/node_modules/')) return;
          if (id.includes('/node_modules/codemirror/') || id.includes('/node_modules/@codemirror/') || id.includes('/node_modules/@lezer/')) return 'editor-vendor';
          if (id.includes('/node_modules/wgsl_reflect/')) return 'wgsl-reflect';
          if (id.includes('/node_modules/glsl-to-wgsl/') || id.includes('/node_modules/@shaderfrog/')) return 'shader-parser';
        },
      },
    },
  },
});
