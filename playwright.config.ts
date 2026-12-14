import { defineConfig, devices } from '@playwright/test'

const PORT = 4174
/** The same build with HSL failing; see scripts/serve-partial.mjs and e2e/partial.spec.ts. */
const PARTIAL_PORT = 4175

/**
 * E2E runs against a production build served by `vite preview` (Worker in workerd),
 * with the `e2e` Wrangler environment pointing Digitraffic at the local fixture server.
 * Run `pnpm build` again afterwards before deploying (the e2e build bakes in the fixture URL).
 */
export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  retries: process.env.CI ? 1 : 0,
  reporter: [['list']],
  // Benchmarks are opt-in: pnpm bench:human
  grepInvert: process.env.BENCH ? undefined : /@bench/,
  use: { baseURL: `http://localhost:${PORT}`, trace: 'retain-on-failure' },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] }, testIgnore: /responsive\.spec\.ts/ },
    { name: 'mobile', use: { ...devices['Pixel 7'] }, testMatch: /responsive\.spec\.ts/ },
  ],
  webServer: [
    { command: 'node scripts/fixture-server.mjs 4599', url: 'http://127.0.0.1:4599/api/v1/metadata/stations', reuseExistingServer: false },
    {
      command: `VITE_SHOWCASE=1 CLOUDFLARE_ENV=e2e pnpm exec vite build && pnpm exec vite preview --port ${PORT} --strictPort --bypass-lock`,
      url: `http://localhost:${PORT}/api/health`,
      timeout: 180_000,
      reuseExistingServer: false,
    },
    { command: `node scripts/serve-partial.mjs ${PARTIAL_PORT} http://localhost:${PORT}`, url: `http://localhost:${PARTIAL_PORT}/api/health`, timeout: 240_000, reuseExistingServer: false },
  ],
})
