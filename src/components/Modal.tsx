import { X } from 'lucide-react'
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { messageFrom } from '../lib/errors'
import { FormError } from './ui'

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose
  const titleId = useId()

  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    if (!dialog.open) dialog.showModal()
    const onCancel = (event: Event) => {
      event.preventDefault()
      onCloseRef.current()
    }
    dialog.addEventListener('cancel', onCancel)
    return () => {
      dialog.removeEventListener('cancel', onCancel)
      if (dialog.open) dialog.close()
    }
  }, [])

  return (
    <dialog
      ref={ref}
      className="modal"
      aria-labelledby={titleId}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div className="pointer-events-none flex h-full items-end justify-center pb-4 sm:items-center sm:p-6">
        <div className="pointer-events-auto flex max-h-[min(92dvh,100%)] w-full flex-col overflow-hidden rounded-t-3xl bg-cream shadow-card sm:max-w-lg sm:rounded-3xl">
          <div className="flex shrink-0 items-start justify-between gap-3 px-5 pt-5">
            <h2 id={titleId}>{title}</h2>
            <button type="button" className="btn-ghost -mr-2 px-3" onClick={onClose} aria-label="Close">
              <X size={18} />
            </button>
          </div>
          {children}
        </div>
      </div>
    </dialog>
  )
}

export function ConfirmModal({
  title,
  body,
  confirmLabel,
  onConfirm,
  onClose,
}: {
  title: string
  body: string
  confirmLabel: string
  onConfirm: () => Promise<void>
  onClose: () => void
}) {
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  return (
    <Modal title={title} onClose={onClose}>
      <div className="px-5 pb-1">
      <p className="text-sm leading-relaxed text-muted">{body}</p>
      <div className="mt-3">
        <FormError message={error} />
      </div>
      </div>
      <div className="sheet-actions">
        <button type="button" className="btn-secondary" onClick={onClose} disabled={saving}>
          Cancel
        </button>
        <button
          type="button"
          className="btn-danger"
          disabled={saving}
          onClick={() => {
            setSaving(true)
            setError(null)
            void onConfirm()
              .then(onClose)
              .catch((caught: unknown) => {
                setError(messageFrom(caught))
                setSaving(false)
              })
          }}
        >
          {saving ? 'Working…' : confirmLabel}
        </button>
      </div>
    </Modal>
  )
}
