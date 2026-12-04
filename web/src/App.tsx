import { BrowserRouter } from 'react-router-dom'
import AppShell from './AppShell.tsx'

/** The app: the router around the shell, configured from `VITE_CREWS` (Requirement 1.1). */
export default function App() {
  return (
    <BrowserRouter>
      <AppShell crews={import.meta.env.VITE_CREWS} />
    </BrowserRouter>
  )
}
