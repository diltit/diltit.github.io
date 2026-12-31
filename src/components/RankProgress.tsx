import { rankProgress } from '../lib/rewards'
import { RankBadge } from './RankBadge'

export function RankProgress({ points }: { points: number }) {
  const progress = rankProgress(points)
  return (
    <section className="card space-y-3 p-5" data-testid="rank-progress">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-sm text-muted">Your rank</p>
          <div className="mt-1 flex items-center gap-2">
            <p className="font-serif text-2xl">{progress.rank ?? 'No rank yet'}</p>
            <RankBadge rank={progress.rank} />
          </div>
        </div>
        <p className="text-sm font-semibold" data-testid="rank-points">
          {progress.points} points
        </p>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-line">
        <div className="h-full rounded-full bg-ember" style={{ width: `${Math.round(progress.ratio * 100)}%` }} />
      </div>
      <p className="text-sm text-muted">
        {progress.rank == null && progress.nextRank && progress.nextAt
          ? `${progress.points} / ${progress.nextAt} points to ${progress.nextRank}`
          : progress.nextRank
            ? `${progress.remaining} points to ${progress.nextRank}.`
            : 'You reached DILT Legend. Keep recommending the dishes worth repeating.'}
      </p>
    </section>
  )
}
