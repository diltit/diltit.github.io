import { Component, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { demoMode } from './lib/config'
import { DEMO_STORAGE_KEY } from './lib/demoApi'
import './index.css'
import '@fontsource/fraunces/latin-500.css'
import '@fontsource/fraunces/latin-600.css'
import '@fontsource/fraunces/latin-700.css'
import '@fontsource/outfit/latin-400.css'
import '@fontsource/outfit/latin-500.css'
import '@fontsource/outfit/latin-600.css'
import '@fontsource/outfit/latin-700.css'

class AppErrorBoundary extends Component<{ children: ReactNode }, { message: string | null }> {
  state = { message: null as string | null }

  static getDerivedStateFromError(error: Error) {
    return { message: error.message || 'Something broke.' }
  }

  render() {
    if (!this.state.message) return this.props.children
    return (
      <div className="grid min-h-screen place-items-center bg-paper px-6 text-center">
        <div className="max-w-md">
          <h1 className="text-3xl">Something broke.</h1>
          <p className="mt-2 text-sm text-muted">{this.state.message}</p>
          <button
            type="button"
            className="btn-primary mt-5"
            onClick={() => {
              if (demoMode) {
                try {
                  localStorage.removeItem(DEMO_STORAGE_KEY)
                } catch {
                  /* ignore */
                }
              }
              window.location.href = '/'
            }}
          >
            {demoMode ? 'Reset demo data' : 'Reload'}
          </button>
        </div>
      </div>
    )
  }
}

const root = document.getElementById('root')
if (!root) throw new Error('Root element missing')

createRoot(root).render(
  <AppErrorBoundary>
    <App />
  </AppErrorBoundary>,
)
