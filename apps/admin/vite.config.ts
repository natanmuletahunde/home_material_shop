import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  base: '/admin/',
  plugins: [react(), tailwindcss()],
  // The same address as the API, because the login is kept in cookies that belong to one website.
  server: { port: 5173, strictPort: true, proxy: { '/api': 'http://localhost:4000' } },
  build: { outDir: '../../dist/web/admin', emptyOutDir: true },
  test: { environment: 'jsdom', include: ['test/**/*.test.tsx'], maxWorkers: 2, testTimeout: 15_000 },
});
