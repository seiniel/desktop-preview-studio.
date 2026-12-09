import path from 'node:path';
import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: {
    rollupOptions: {
      input: {
        main: path.resolve(__dirname, 'index.html'),
        versionB: path.resolve(__dirname, 'version-b.html'),
      },
    },
  },
  server: {
    host: '0.0.0.0',
    port: 3000,
    allowedHosts: [
      'localhost',
      '127.0.0.1',
      '.run.app',
      '.aistudio.google.com',
      '.corp.google.com',
    ],
    fs: {
      deny: ['.env', '.env.*', '.git', 'server/**', '*.pem', '*.key'],
    },
    hmr: false,
  },
});
