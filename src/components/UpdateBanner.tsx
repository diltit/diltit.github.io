import { useEffect, useRef, useState } from 'react'
import { CHECK_INTERVAL_MS, checkForAppUpdate, consumeStaleBuildHint } from '../lib/appVersion'

/**
 * Non-blocking banner when a newer deploy is available.
 * Checks on focus/visibility and on a slow interval; never polls noisily.
 * Safe in Demo Mode — missing version.json just skips the banner.
 */
export function UpdateBanner() {
  const [remoteVersion, setRemoteVersion] = useState<string | null>(null)
  const [staleHint, setStaleHint] = useState(false)
  const checking = useRef(false)
  const dismissedRemote = useRef<string | null>(null)

  useEffect(() => {
    if (consumeStaleBuildHint()) setStaleHint(true)

    const controller = new AbortController()

    async function runCheck() {
      if (checking.current || document.visibilityState === 'hidden') return
      checking.current = true
      try {
        const result = await checkForAppUpdate(controller.signal)
        if (result.updateAvailable && result.remote && dismissedRemote.current !== result.remote) {
          setRemoteVersion(result.remote)
        }
      } finally {
        checking.current = false
      }
    }

    void runCheck()
    const onVisible = () => {
      if (document.visibilityState === 'visible') void runCheck()
    }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('focus', onVisible)
    const timer = window.setInterval(() => void runCheck(), CHECK_INTERVAL_MS)

    return () => {
      controller.abort()
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('focus', onVisible)
      window.clearInterval(timer)
    }
  }, [])

  const updateAvailable = Boolean(remoteVersion)
  if (!updateAvailable && !staleHint) return null

  return (
    <div
      className="border-b border-ember/25 bg-emberSoft px-4 py-2.5 text-sm text-ember"
      data-testid="update-banner"
      role="status"
    >
      <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-3 lg:px-4">
        <p className="leading-snug">
          {staleHint && !updateAvailable
            ? 'This copy of the app may be out of date. Refresh to load the latest version.'
            : 'A new version is available. Refresh to get the latest fixes.'}
        </p>
        <div className="flex items-center gap-2">
          <button
            type="button"
            className="btn-primary min-h-9 px-3 py-1.5 text-xs"
            data-testid="update-refresh"
            onClick={() => window.location.reload()}
          >
            Refresh
          </button>
          <button
            type="button"
            className="btn-ghost min-h-9 px-2 py-1.5 text-xs text-ember"
            data-testid="update-dismiss"
            onClick={() => {
              if (remoteVersion) dismissedRemote.current = remoteVersion
              setRemoteVersion(null)
              setStaleHint(false)
            }}
          >
            Not now
          </button>
        </div>
      </div>
    </div>
  )
}
