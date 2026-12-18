import { verdictLabel } from '../lib/constants'
import { cx } from '../lib/format'
import type { Verdict } from '../types'

const styles: Record<Verdict, string> = {
  loved: 'bg-emberSoft text-ember',
  liked: 'bg-sageSoft text-sage',
  skip: 'bg-claySoft text-clay',
}

export function VerdictBadge({ verdict }: { verdict: Verdict }) {
  return (
    <span className={cx('inline-flex rounded-full px-2.5 py-1 text-xs font-semibold', styles[verdict])}>
      {verdictLabel(verdict)}
    </span>
  )
}
