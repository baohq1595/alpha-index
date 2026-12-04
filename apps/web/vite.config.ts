import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// The server binds to 127.0.0.1:8790; in dev the app is same-origin through this proxy.
const API = 'http://127.0.0.1:8790';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    proxy: {
      '/api': { target: API, changeOrigin: false },
      '/stream': { target: API, changeOrigin: false },
    },
  },
  build: { chunkSizeWarningLimit: 2000 },
});
