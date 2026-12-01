/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath, URL } from 'node:url';

export default defineConfig({
  // Relative base so the static build works under any sub-path (e.g. GitHub Pages /PlantPlanner/).
  base: './',
  // True only in Vercel builds (Vercel sets VERCEL=1); elsewhere no analytics code is bundled.
  define: { __ON_VERCEL__: JSON.stringify(process.env.VERCEL === '1') },
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  server: { port: 5183, strictPort: true },
  test: {
    globals: true,
    environment: 'node',
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
  },
});
