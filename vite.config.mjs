import { defineConfig } from 'vite';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const here = fileURLToPath(new URL('.', import.meta.url));
// root game/, relative base for a static bundle. Test pages live in game/pages/ (served in dev at /pages/*.html, also built).
export default defineConfig({
  root: resolve(here, 'game'),
  base: './',
  build: {
    outDir: resolve(here, 'dist'),
    emptyOutDir: true,
    target: 'es2022',
    rollupOptions: { input: { index: resolve(here, 'game/index.html'), smoke: resolve(here, 'game/pages/smoke.html') } },
  },
  server: { host: '127.0.0.1', fs: { allow: [here] } },
  optimizeDeps: { exclude: ['jolt-physics'] },
});
