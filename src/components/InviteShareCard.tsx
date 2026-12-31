import { useEffect, useRef, useState } from 'react'
import { ConfirmModal } from './Modal'
import { FormError } from './ui'
import { useToast } from '../context/ToastContext'
import { api } from '../lib/api'
import { messageFrom } from '../lib/errors'
import { inviteQrPngBlob, renderInviteQr } from '../lib/inviteQr'
import { inviteUrl } from '../lib/invites'

export function InviteShareCard() {
  const toast = useToast()
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [token, setToken] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [confirmReset, setConfirmReset] = useState(false)
  const url = token ? inviteUrl(token) : ''
  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function'

  useEffect(() => {
    let cancelled = false
    api
      .getOrCreateMyInvite()
      .then((next) => {
        if (!cancelled) setToken(next)
      })
      .catch((caught: unknown) => {
        if (!cancelled) setError(messageFrom(caught))
      })
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (!url || !canvasRef.current) return
    void renderInviteQr(canvasRef.current, url).catch((caught: unknown) => setError(messageFrom(caught)))
  }, [url])

  async function copyLink() {
    if (!url) return
    try {
      await navigator.clipboard.writeText(url)
      toast('Invite link copied')
    } catch {
      setError('Could not copy the link. Select it and copy it yourself.')
    }
  }

  async function shareLink() {
    if (!url) return
    if (!canShare) {
      await copyLink()
      return
    }
    try {
      await navigator.share({
        title: 'Did I Like That?',
        text: 'Add me on Did I Like That? so we can swap dish notes.',
        url,
      })
    } catch (caught) {
      if (caught instanceof DOMException && caught.name === 'AbortError') return
      await copyLink()
    }
  }

  async function downloadQr() {
    if (!url) return
    setBusy(true)
    setError(null)
    try {
      const blob = await inviteQrPngBlob(url)
      const href = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = href
      link.download = 'dilt-invite-qr.png'
      link.click()
      URL.revokeObjectURL(href)
      toast('QR code downloaded')
    } catch (caught) {
      setError(messageFrom(caught))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="card space-y-4 p-4" data-testid="invite-share-card">
      <div>
        <h2>Invite a friend</h2>
        <p className="mt-1 text-sm text-muted">
          Share this link or QR code. They’ll see that you invited them, then send you a friend request.
        </p>
      </div>
      {url ? (
        <div className="flex flex-col items-center gap-3">
          <canvas
            ref={canvasRef}
            className="h-56 w-56 rounded-3xl bg-cream ring-1 ring-line"
            data-testid="invite-qr"
            aria-label="QR code for your invite link"
          />
          <p className="w-full break-all rounded-2xl bg-white px-3 py-2 text-center text-sm text-ink" data-testid="invite-link">
            {url}
          </p>
        </div>
      ) : (
        <p className="text-sm text-muted">{error ? 'Invite link unavailable.' : 'Loading your invite link…'}</p>
      )}
      <FormError message={error} />
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn-primary" data-testid="copy-invite" disabled={!url} onClick={() => void copyLink()}>
          Copy link
        </button>
        <button type="button" className="btn-secondary" data-testid="share-invite" disabled={!url} onClick={() => void shareLink()}>
          Share
        </button>
        <button type="button" className="btn-secondary" data-testid="download-invite-qr" disabled={!url || busy} onClick={() => void downloadQr()}>
          {busy ? 'Saving…' : 'Download QR'}
        </button>
        <button type="button" className="btn-ghost text-clay" data-testid="reset-invite" disabled={!url} onClick={() => setConfirmReset(true)}>
          Reset link
        </button>
      </div>
      {confirmReset ? (
        <ConfirmModal
          title="Reset your invite link?"
          body="The old link and QR code will stop working. Anyone you already invited with the old link will need the new one."
          confirmLabel="Reset link"
          onClose={() => setConfirmReset(false)}
          onConfirm={async () => {
            const next = await api.resetMyInvite()
            setToken(next)
            toast('Invite link reset')
          }}
        />
      ) : null}
    </section>
  )
}
