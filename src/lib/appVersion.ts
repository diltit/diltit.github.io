/** Build id baked into the JS bundle. Compared against /version.json at runtime. */
export const APP_VERSION = import.meta.env.VITE_APP_VERSION ?? 'dev'

const VERSION_PATH = `${import.meta.env.BASE_URL}version.json`.replace(/\/{2,}/g, '/')
const CHECK_INTERVAL_MS = 5 * 60 * 1000
const STALE_HINT_KEY = 'diltit.staleBuildHint'

export type VersionCheckResult = { current: string; remote: string | null; updateAvailable: boolean }

/** Fetch the deploy's version.json with cache busting (GitHub Pages caches aggressively). */
export async function fetchRemoteVersion(signal?: AbortSignal): Promise<string | null> {
  const url = `${VERSION_PATH}?t=${Date.now()}`
  try {
    const response = await fetch(url, {
      cache: 'no-store',
      headers: { Accept: 'application/json' },
      signal,
    })
    if (!response.ok) return null
    const body = (await response.json()) as { version?: unknown }
    return typeof body.version === 'string' && body.version.trim() ? body.version.trim() : null
  } catch {
    return null
  }
}

export function isNewerVersion(remote: string | null, current: string = APP_VERSION): boolean {
  if (!remote || !current || current === 'dev') return false
  return remote !== current
}

export async function checkForAppUpdate(signal?: AbortSignal): Promise<VersionCheckResult> {
  const remote = await fetchRemoteVersion(signal)
  return {
    current: APP_VERSION,
    remote,
    updateAvailable: isNewerVersion(remote, APP_VERSION),
  }
}

export function looksLikeStaleClientError(message: string): boolean {
  return (
    /permission denied for (table|relation) profiles/i.test(message) ||
    /Could not find the ['`].+['`] column of ['`]profiles['`]/i.test(message) ||
    /column .+ does not exist/i.test(message)
  )
}

export function markStaleBuildHint(): void {
  try {
    sessionStorage.setItem(STALE_HINT_KEY, '1')
  } catch {
    /* ignore */
  }
}

export function consumeStaleBuildHint(): boolean {
  try {
    if (sessionStorage.getItem(STALE_HINT_KEY) !== '1') return false
    sessionStorage.removeItem(STALE_HINT_KEY)
    return true
  } catch {
    return false
  }
}

export { CHECK_INTERVAL_MS }
