import { useState } from 'react'
import { Modal } from './Modal'
import { PersonName } from './RankBadge'
import type { DishSaveResult, PublicProfile, RecMatch } from '../types'

export function ThankYouPrompt({
  result,
  people,
  onThank,
  onLink,
  onClose,
}: {
  result: DishSaveResult
  people: PublicProfile[]
  onThank: (dishId: string) => Promise<void>
  onLink: (dishId: string, match: RecMatch) => Promise<void>
  onClose: () => void
}) {
  const [busy, setBusy] = useState(false)
  const match = result.match
  const recommender = match ? people.find((person) => person.id === match.recommenderId) : undefined

  return (
    <Modal title={match ? 'Did this recommendation land?' : 'Did someone recommend this?'} onClose={onClose}>
      <div className="space-y-4" data-testid="thank-you-prompt">
        {match ? (
          <>
            <div className="space-y-2 text-sm leading-relaxed">
              {recommender ? (
                <p className="flex flex-wrap items-center gap-2">
                  <PersonName name={recommender.displayName} rank={recommender.rank} />
                  <span>recommended {match.dishName}.</span>
                </p>
              ) : (
                <p>Someone recommended {match.dishName}.</p>
              )}
              <p>A thank-you lets them know it was worth passing along.</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className="btn-primary"
                data-testid="thank-you-button"
                disabled={busy}
                onClick={() => {
                  setBusy(true)
                  void onThank(result.id).finally(() => {
                    setBusy(false)
                    onClose()
                  })
                }}
              >
                Thank you
              </button>
              <button type="button" className="btn-secondary" onClick={onClose}>
                Not now
              </button>
            </div>
          </>
        ) : result.nearbyRecs.length > 0 ? (
          <>
            <p className="text-sm leading-relaxed">You logged a dish at a place someone recommended. Link it if this was the one.</p>
            <div className="space-y-2">
              {result.nearbyRecs.map((item) => {
                const person = people.find((profile) => profile.id === item.recommenderId)
                return (
                  <button
                    key={`${item.kind}-${item.recommendationId}`}
                    type="button"
                    className="card flex w-full items-center justify-between px-4 py-3 text-left"
                    data-testid="link-recommendation"
                    disabled={busy}
                    onClick={() => {
                      setBusy(true)
                      void onLink(result.id, item).finally(() => {
                        setBusy(false)
                      })
                    }}
                  >
                    <span>
                      <span className="block font-semibold">{item.dishName}</span>
                      <span className="text-sm text-muted">{person?.displayName ?? 'A friend'} recommended this</span>
                    </span>
                    <span className="text-sm font-semibold text-ember">Link</span>
                  </button>
                )
              })}
            </div>
            <button type="button" className="btn-secondary" onClick={onClose}>
              No recommendation
            </button>
          </>
        ) : (
          <button type="button" className="btn-primary" onClick={onClose}>
            Done
          </button>
        )}
      </div>
    </Modal>
  )
}
