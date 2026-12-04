// @vitest-environment node
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { build } from 'vite'

// Requirements 15.2, 15.3, 15.4: real production build without VITE_USE_MOCK.

const ROOT = resolve(import.meta.dirname, '../..')
const OUT = resolve(ROOT, 'dist-test')
// An empty env directory, so a developer's `.env.local` (e.g. VITE_USE_MOCK=1)
// cannot leak into this production build.
const ENV_DIR = resolve(ROOT, 'dist-test-env')

function listFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name)
    return statSync(full).isDirectory() ? listFiles(full) : [full]
  })
}

describe('production build without VITE_USE_MOCK', () => {
  let files: string[] = []

  beforeAll(async () => {
    delete process.env.VITE_USE_MOCK
    rmSync(OUT, { recursive: true, force: true })
    rmSync(ENV_DIR, { recursive: true, force: true })
    mkdirSync(ENV_DIR, { recursive: true })
    await build({
      root: ROOT,
      envDir: ENV_DIR,
      logLevel: 'silent',
      mode: 'production',
      build: { outDir: OUT, emptyOutDir: true },
    })
    files = listFiles(OUT)
  }, 170_000)

  afterAll(() => {
    rmSync(OUT, { recursive: true, force: true })
    rmSync(ENV_DIR, { recursive: true, force: true })
  })

  it('copies _redirects into the output', () => {
    expect(existsSync(join(OUT, '_redirects'))).toBe(true)
  })

  it('does not ship mockServiceWorker.js', () => {
    expect(files.some((f) => f.endsWith('mockServiceWorker.js'))).toBe(false)
  })

  it('contains no Mock_Layer code or worker registration', () => {
    const forbidden = ['setupWorker', 'demo-organizer-token', 'kelas-web-dasar', 'mockServiceWorker']
    const text = files
      .filter((f) => /\.(js|css|html|map)$/.test(f))
      .map((f) => ({ f, c: readFileSync(f, 'utf8') }))
    for (const needle of forbidden) {
      const hits = text.filter((x) => x.c.includes(needle)).map((x) => x.f)
      expect({ needle, hits }).toEqual({ needle, hits: [] })
    }
  })
}, 180_000)
