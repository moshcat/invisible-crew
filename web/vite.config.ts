import { rmSync } from 'node:fs'
import { resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig, type Plugin } from 'vite'

/**
 * Vite copies `public/mockServiceWorker.js` into every build. Without
 * `VITE_USE_MOCK=1` nothing registers it, so remove it to keep all Mock_Layer
 * files out of the production output (Requirement 22.3).
 */
function dropMockWorkerScript(): Plugin {
  let workerScript: string | null = null
  return {
    name: 'drop-mock-worker-script',
    apply: 'build',
    configResolved(config) {
      const useMock = config.env.VITE_USE_MOCK === '1'
      workerScript = useMock ? null : resolve(config.root, config.build.outDir, 'mockServiceWorker.js')
    },
    closeBundle() {
      if (workerScript !== null) rmSync(workerScript, { force: true })
    },
  }
}

export default defineConfig({
  plugins: [react(), tailwindcss(), dropMockWorkerScript()],
})
