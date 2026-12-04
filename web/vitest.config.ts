import { resolve } from 'node:path'
import { defineConfig, mergeConfig } from 'vitest/config'
import viteConfig from './vite.config.ts'

export default mergeConfig(
  viteConfig,
  defineConfig({
    // Tests read the Contract with `docs/api.md?raw`, which lives outside `web/`.
    server: { fs: { allow: [resolve(import.meta.dirname, '..')] } },
    test: {
      environment: 'jsdom',
      include: ['tests/**/*.test.{ts,tsx}'],
      setupFiles: ['./tests/support/setup.ts'],
      restoreMocks: true,
    },
  }),
)
