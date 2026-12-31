import { cx } from '../lib/format'
import type { RankId } from '../types'

const tones: Record<RankId, string> = {
  Taster: 'bg-claySoft text-clay',
  Regular: 'bg-goldSoft text-gold',
  Foodie: 'bg-sageSoft text-sage',
  Connoisseur: 'bg-emberSoft text-ember',
  Critic: 'bg-ink/10 text-ink',
  'DILT Legend': 'bg-ember text-white',
}

export function RankBadge({ rank, className }: { rank?: RankId | null; className?: string }) {
  if (!rank) return null
  const label = rank
  return (
    <span
      className={cx(
        'inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide',
        tones[label],
        className,
      )}
      data-testid="rank-badge"
      title={label}
    >
      {label}
    </span>
  )
}

export function PersonName({
  name,
  rank,
  className,
}: {
  name: string
  rank?: RankId | null
  className?: string
}) {
  return (
    <span className={cx('inline-flex min-w-0 items-center gap-1.5', className)}>
      <span className="truncate font-semibold">{name}</span>
      {rank ? <RankBadge rank={rank} /> : null}
    </span>
  )
}
