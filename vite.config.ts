
import { defineConfig } from 'vite';

export default defineConfig({
  base: '/SIGNAL/',
  build: {
    outDir: 'dist',
    modulePreload: {
      polyfill: false,
    },
  },
  server: {
    port: 5173,
  },
  resolve: {
    alias: {
      '@': '/src',
    },
  },
});
