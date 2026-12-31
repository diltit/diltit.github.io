import { copyFileSync, writeFileSync } from 'node:fs'
import { execSync } from 'node:child_process'
import { resolve } from 'node:path'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'

function resolveAppVersion(): string {
  if (process.env.VITE_APP_VERSION?.trim()) return process.env.VITE_APP_VERSION.trim()
  if (process.env.GITHUB_SHA?.trim()) return process.env.GITHUB_SHA.trim().slice(0, 12)
  try {
    return execSync('git rev-parse --short HEAD', { encoding: 'utf8' }).trim()
  } catch {
    return `local-${Date.now()}`
  }
}

const appVersion = resolveAppVersion()

/** Emits /version.json so a running app can detect a newer deploy without hard-caching. */
function appVersionPlugin(version: string): Plugin {
  const body = JSON.stringify({ version })
  return {
    name: 'app-version',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = req.url?.split('?')[0]
        if (path === '/version.json') {
          res.setHeader('Content-Type', 'application/json')
          res.setHeader('Cache-Control', 'no-store')
          res.end(body)
          return
        }
        next()
      })
    },
    writeBundle(options) {
      const dir = options.dir ?? resolve(__dirname, 'dist')
      writeFileSync(resolve(dir, 'version.json'), body)
    },
  }
}

/** GitHub Pages serves 404.html for unknown paths. A copy of index.html lets client-side routes survive refresh. */
function githubPagesSpaFallback(): Plugin {
  return {
    name: 'github-pages-spa-fallback',
    apply: 'build',
    closeBundle() {
      const dist = resolve(__dirname, 'dist')
      copyFileSync(resolve(dist, 'index.html'), resolve(dist, '404.html'))
    },
  }
}

export default defineConfig({
  base: '/',
  define: {
    'import.meta.env.VITE_APP_VERSION': JSON.stringify(appVersion),
  },
  plugins: [react(), appVersionPlugin(appVersion), githubPagesSpaFallback()],
})
