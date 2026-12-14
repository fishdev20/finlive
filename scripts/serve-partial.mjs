/**
 * Serves the e2e build a second time with HSL's realtime feeds failing (the
 * fixture server answers 503 under /down), so Playwright can test partial
 * provider failures through the real Worker instead of a mocked API.
 * Expects the e2e build to exist: Playwright starts it after the main server.
 *
 *   node scripts/serve-partial.mjs <port> <main-url>
 */
import { spawn } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const [port, main] = process.argv.slice(2)
for (let i = 0; ; i++) {
  if ((await fetch(`${main}/api/health`).catch(() => null))?.ok) break
  if (i > 180) throw new Error(`${main} did not start`)
  await new Promise((r) => setTimeout(r, 1000))
}
const dir = new URL('../dist/finlive/', import.meta.url)
const config = JSON.parse(readFileSync(new URL('wrangler.json', dir), 'utf8'))
if (!config.vars.HSL_REALTIME_BASE_URL.startsWith('http://127.0.0.1')) throw new Error('dist/ is not an e2e build')
config.vars.HSL_REALTIME_BASE_URL += '/down'
const file = new URL('wrangler.partial.json', dir)
writeFileSync(file, JSON.stringify(config))
// Outside dist/: Wrangler watches that directory and would restart on every write to its own state.
const state = mkdtempSync(join(tmpdir(), 'finlive-partial-'))
const child = spawn('pnpm', ['exec', 'wrangler', 'dev', '-c', file.pathname, '--port', port, '--inspector-port', String(Number(port) + 5000), '--persist-to', state], { stdio: 'inherit' })
for (const s of ['SIGTERM', 'SIGINT']) process.on(s, () => child.kill(s))
child.on('exit', (code) => {
  rmSync(state, { recursive: true, force: true })
  process.exit(code ?? 0)
})
