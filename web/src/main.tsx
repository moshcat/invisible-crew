import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'

/**
 * Starts the Mock_Layer when `VITE_USE_MOCK=1` (Requirement 4.1). The dynamic
 * `import()` sits behind a build-time constant, so without the flag Vite drops
 * the branch and no mock module or worker registration reaches the bundle (4.2).
 */
async function enableMocking(): Promise<void> {
  if (import.meta.env.VITE_USE_MOCK !== '1') return
  const { startMockWorker } = await import('./mocks/browser.ts')
  await startMockWorker()
}

function render(): void {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  )
}

enableMocking().then(render, (error: unknown) => {
  // The app still renders; requests then go to the real base URLs in VITE_CREWS.
  console.error('Mock_Layer failed to start', error)
  render()
})
