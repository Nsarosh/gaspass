import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    host: '127.0.0.1',
  },
  build: {
    // K3 (8.5.80): route-level lazy loading + a shared vendor chunk, so the
    // app no longer ships as one 964 kB chunk. viem stays unsplit.
    chunkSizeWarningLimit: 600,
    rollupOptions: { output: { manualChunks: { vendor: ['react', 'react-dom', 'viem'] } } },
  },
});
