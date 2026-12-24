import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

process.env.VITE_BUILD ??= Date.now().toString(36); // copies of pages kept in a browser belong to one build (api.js)

export default defineConfig({
  root: 'client',
  plugins: [react()],
  build: { outDir: 'dist', emptyOutDir: true },
  server: { port: 5173, proxy: { '/api': 'http://localhost:4000' } },
});
