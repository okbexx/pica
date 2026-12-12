import { defineConfig } from 'vite';
export default defineConfig({
  base: './',
  build: {
    target: 'es2024',
    rollupOptions: {
      output: { manualChunks: { runtime: ['@t3tools/shared/keybindings', '@t3tools/shared/projectSettings'] } },
    },
  },
  esbuild: { jsx: 'automatic' },
});
