import { defineConfig } from 'vitest/config'

// Separate from vite.config.ts so tests run in Node without the Cloudflare/React plugins.
export default defineConfig({
  resolve: {
    alias: {
      '@shared': new URL('./shared', import.meta.url).pathname,
      '@': new URL('./src', import.meta.url).pathname,
    },
  },
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
  },
})
