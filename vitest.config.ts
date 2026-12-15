import { defineConfig } from 'vitest/config';

// Unit + API tests run in Node. API tests use an in-memory KV
// (tests/helpers/kv.ts) so they need no Cloudflare account.
export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
  },
});
