import { cloudflare } from '@cloudflare/vite-plugin';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// `vite dev` runs the Worker locally too (KV is simulated), so no Cloudflare login is needed.
export default defineConfig({
  plugins: [react(), cloudflare()],
  build: {
    chunkSizeWarningLimit: 700,
  },
});
