import { resolve } from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  root: resolve(__dirname, 'src/renderer'),
  base: './',
  plugins: [react(), tailwindcss()],
  build: {
    outDir: resolve(__dirname, 'dist/renderer'),
    emptyOutDir: true,
    rollupOptions: {
      input: {
        launcher: resolve(__dirname, 'src/renderer/launcher/index.html'),
        lyrics: resolve(__dirname, 'src/renderer/lyrics/index.html'),
        settings: resolve(__dirname, 'src/renderer/settings/index.html'),
        popover: resolve(__dirname, 'src/renderer/popover/index.html'),
        mini: resolve(__dirname, 'src/renderer/mini/index.html'),
        notch: resolve(__dirname, 'src/renderer/notch/index.html'),
        hud: resolve(__dirname, 'src/renderer/hud/index.html'),
        poster: resolve(__dirname, 'src/renderer/poster/index.html'),
      },
    },
  },
});
