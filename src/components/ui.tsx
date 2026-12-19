import type { ReactNode } from 'react'
import { cx } from '../lib/format'
import { Mark } from './Mark'

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-medium text-ink">{label}</span>
      {children}
      {hint ? <span className="mt-1.5 block text-xs leading-relaxed text-muted">{hint}</span> : null}
    </label>
  )
}

export function FormError({ message }: { message: string | null }) {
  if (!message) return null
  return (
    <p className="rounded-2xl bg-emberSoft px-3 py-2 text-sm text-ember" role="alert">
      {message}
    </p>
  )
}

export function EmptyState({ title, body, action }: { title: string; body: string; action?: ReactNode }) {
  return (
    <div className="card px-5 py-10 text-center">
      <Mark className="mx-auto mb-4 h-14 w-14" alt="" />
      <h2>{title}</h2>
      <p className="mx-auto mt-2 max-w-sm text-sm leading-relaxed text-muted">{body}</p>
      <p className="mt-3 font-serif text-sm italic text-clay">Never forget a great bite.</p>
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  )
}

export function SectionHeading({ title, action }: { title: string; action?: ReactNode }) {
  return (
    <div className="mb-3 flex items-end justify-between gap-3">
      <h2>{title}</h2>
      {action}
    </div>
  )
}

export function StatusBadge({ kind }: { kind: 'admin' | 'member' | 'pending' | 'declined' }) {
  const label = kind === 'admin' ? 'Admin' : kind === 'member' ? 'Member' : kind === 'pending' ? 'Request pending' : 'Declined'
  const tone =
    kind === 'admin' ? 'bg-emberSoft text-ember' : kind === 'member' ? 'bg-sageSoft text-sage' : kind === 'pending' ? 'bg-goldSoft text-gold' : 'bg-line text-muted'
  return <span className={cx('inline-flex rounded-full px-2.5 py-1 text-xs font-semibold', tone)}>{label}</span>
}

export function Chip({
  pressed,
  onClick,
  children,
}: {
  pressed: boolean
  onClick: () => void
  children: ReactNode
}) {
  return (
    <button type="button" aria-pressed={pressed} onClick={onClick} className={cx('chip', pressed && 'chip-on')}>
      {children}
    </button>
  )
}
