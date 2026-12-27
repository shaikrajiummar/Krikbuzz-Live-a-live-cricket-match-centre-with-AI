import { useEffect, useState } from 'react'
import { Trophy } from 'lucide-react'
import { api } from './api'
import { Alert, Badge, Button, Card, CardHeader, Skeleton } from './components/ui'
import type { Standing } from './types'

type Fan = { name: string } | null
type PredictionWindow = { cycle: number; innings: number; over: number; open: boolean }
type Prediction = {
  id: string
  cycle: number
  innings: number
  overNumber: number
  bucket: '0-5' | '6-10' | '11+'
  status: 'OPEN' | 'LOCKED' | 'SETTLED' | 'VOID'
  points: number
  overRuns: number | null
  correct: boolean | null
}
type Personal = {
  window: PredictionWindow
  prediction: Prediction | null
  history: Prediction[]
  currentUserRank: number | null
}
type ExternalMarket = {
  open: boolean
  reason: string | null
  selections?: string[]
  labels?: Record<string, string>
  buckets?: string[]
}
type ExternalMarkets = {
  lockAt: string | null
  matchWinner: ExternalMarket
  firstInningsTotal: ExternalMarket
}
type ExternalPrediction = {
  id: string
  kind: 'MATCH_WINNER' | 'FIRST_INNINGS_TOTAL'
  selection: string
  status: 'OPEN' | 'LOCKED' | 'SETTLED' | 'VOID'
  points: number
  correct: boolean | null
}
type ExternalPersonal = {
  history: ExternalPrediction[]
  markets: ExternalMarkets
  currentUserRank: number | null
}
type Leaderboard = { cycle: number; leaderboard: Standing[] }
type PanelEvent = {
  type: string
  cycle?: number
  innings?: number
  over?: number
  leaderboard?: Standing[]
}
type ExternalMatch = {
  format: string
  scheduledAt: string | null
  homeName: string
  awayName: string
}

export default function PredictionsPanel({
  user,
  event,
  matchId = 'demo',
  available = true,
  unavailableReason = 'Verified delivery data is unavailable for this match.',
  externalMatch = null,
}: {
  user: Fan
  event: PanelEvent | null
  matchId?: string
  available?: boolean
  unavailableReason?: string
  externalMatch?: ExternalMatch | null
}) {
  const [personal, setPersonal] = useState<Personal | null>(null)
  const [leaderboard, setLeaderboard] = useState<Standing[]>([])
  const [bucket, setBucket] = useState<'0-5' | '6-10' | '11+'>('0-5')
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [refresh, setRefresh] = useState(0)
  const [externalMarkets, setExternalMarkets] = useState<ExternalMarkets | null>(null)
  const [externalHistory, setExternalHistory] = useState<ExternalPrediction[]>([])
  const [externalRank, setExternalRank] = useState<number | null>(null)
  const [winnerChoice, setWinnerChoice] = useState('')
  const [totalChoice, setTotalChoice] = useState('')

  useEffect(() => {
    let cancelled = false
    async function load() {
      setLoading(true)
      setError('')
      try {
        const [standings, markets, mine] = await Promise.all([
          api.get<Leaderboard>(`/matches/${matchId}/leaderboard`),
          externalMatch
            ? api.get<{ markets: ExternalMarkets }>(`/matches/${matchId}/predictions/markets`)
            : Promise.resolve(null),
          user
            ? api.get<Personal | ExternalPersonal>(`/matches/${matchId}/predictions`)
            : Promise.resolve(null),
        ])
        if (cancelled) return
        setLeaderboard(standings.leaderboard)
        if (externalMatch) {
          setExternalMarkets(markets?.markets ?? null)
          setExternalHistory((mine as ExternalPersonal | null)?.history ?? [])
          setExternalRank((mine as ExternalPersonal | null)?.currentUserRank ?? null)
          setPersonal(null)
        } else {
          setPersonal(mine as Personal | null)
          setExternalMarkets(null)
          setExternalHistory([])
          setExternalRank(null)
        }
      } catch (cause) {
        if (!cancelled) {
          setError(cause instanceof Error ? cause.message : 'Could not load predictions')
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [user, refresh, matchId, available, externalMatch])

  useEffect(() => {
    if (!event) return
    if (event.type === 'leaderboard' && event.leaderboard) {
      setLeaderboard(event.leaderboard)
    }
    if (
      event.type === 'prediction_window_open' ||
      event.type === 'prediction_locked' ||
      event.type === 'prediction_settled' ||
      event.type === 'leaderboard'
    ) {
      setRefresh((value) => value + 1)
    }
  }, [event])

  async function submit() {
    if (!personal?.window.open) return
    setBusy(true)
    setError('')
    try {
      await api.post(`/matches/${matchId}/predictions`, {
        innings: personal.window.innings,
        over: personal.window.over,
        bucket,
      })
      setRefresh((value) => value + 1)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Prediction could not be submitted')
    } finally {
      setBusy(false)
    }
  }

  async function submitExternal(kind: 'winner' | 'first-innings-total', selection: string) {
    setBusy(true)
    setError('')
    try {
      await api.post(
        `/matches/${matchId}/predictions/${kind}`,
        kind === 'winner' ? { selection } : { bucket: selection },
      )
      setRefresh((value) => value + 1)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Prediction could not be submitted')
    } finally {
      setBusy(false)
    }
  }

  const prediction = personal?.prediction
  const stateLabel =
    prediction?.status === 'OPEN'
      ? 'Submitted · open until the first delivery'
      : prediction?.status === 'LOCKED'
        ? 'Locked · over in progress'
        : prediction?.status === 'SETTLED'
          ? `${prediction.correct ? 'Correct' : 'Settled'} · ${prediction.points} points`
          : prediction?.status === 'VOID'
            ? 'Voided · incomplete over'
            : null

  return (
    <section
      id="predictions"
      aria-label="Fan predictions and leaderboard"
      className="grid gap-4 md:grid-cols-2"
    >
      <Card>
        <CardHeader overline="FAN PREDICTIONS" title="Predict the over" />

        {!available ? (
          <Alert tone="info" role="status" className="text-xs">
            Predictions are paused: {unavailableReason}
          </Alert>
        ) : loading ? (
          <div role="status" className="space-y-3 py-2">
            <Skeleton className="h-4 w-2/3" />
            <div className="grid grid-cols-3 gap-2">
              <Skeleton className="h-10" />
              <Skeleton className="h-10" />
              <Skeleton className="h-10" />
            </div>
            <span className="visually-hidden">Loading prediction window…</span>
          </div>
        ) : error && !personal ? (
          <Alert className="text-xs">{error}</Alert>
        ) : !user ? (
          <div className="flex items-center justify-between gap-3 rounded-xl border border-dashed border-[var(--kb-border)] bg-[var(--kb-surface-muted)] px-4 py-4 text-sm text-[var(--kb-text-secondary)]">
            <span>Sign in to make a prediction.</span>
            <a href="/login" className="font-bold text-[var(--kb-brand-700)] hover:underline">
              Sign in
            </a>
          </div>
        ) : (
          personal && (
            <>
              <p className="text-sm font-bold text-[var(--kb-text)]">
                Cycle {personal.window.cycle} · Innings {personal.window.innings} · Over{' '}
                {personal.window.over}
                <span className="mt-1 block text-xs font-normal text-[var(--kb-text-muted)]">
                  Overs are numbered 1–20; a window closes on its first delivery.
                </span>
              </p>

              {stateLabel && (
                <div
                  className={`mt-3 rounded-xl px-3.5 py-2.5 text-xs font-bold ${
                    prediction?.status === 'SETTLED'
                      ? 'bg-[var(--kb-live-bg)] text-[var(--kb-live)]'
                      : prediction?.status === 'VOID'
                        ? 'bg-[var(--kb-warn-bg)] text-[var(--kb-warn)]'
                        : 'bg-[var(--kb-surface-subtle)] text-[var(--kb-text-secondary)]'
                  }`}
                >
                  {stateLabel}
                  {prediction?.overRuns !== null && prediction?.overRuns !== undefined
                    ? ` · ${prediction.overRuns} runs`
                    : ''}
                </div>
              )}

              {!prediction && personal.window.open && (
                <div className="mt-4 space-y-3">
                  <div className="grid grid-cols-3 gap-2" role="group" aria-label="Predicted total runs">
                    {(['0-5', '6-10', '11+'] as const).map((option) => {
                      const active = bucket === option
                      return (
                        <button
                          key={option}
                          type="button"
                          aria-pressed={active}
                          onClick={() => setBucket(option)}
                          className={`h-11 cursor-pointer rounded-xl border text-xs font-bold transition ${
                            active
                              ? 'border-[var(--kb-brand-600)] bg-[var(--kb-brand-50)] text-[var(--kb-brand-700)] ring-1 ring-[var(--kb-brand-600)]/20'
                              : 'border-[var(--kb-border)] bg-[var(--kb-surface)] text-[var(--kb-text-secondary)] hover:bg-[var(--kb-surface-subtle)]'
                          }`}
                        >
                          {option} runs
                        </button>
                      )
                    })}
                  </div>
                  <Button
                    type="button"
                    size="lg"
                    disabled={busy}
                    onClick={() => void submit()}
                    className="w-full"
                  >
                    {busy ? 'Submitting…' : 'Submit prediction'}
                  </Button>
                </div>
              )}

              {!personal.window.open && !prediction && (
                <p className="mt-3 text-xs text-[var(--kb-text-muted)]">
                  No upcoming over is available.
                </p>
              )}

              {error && <Alert className="mt-3 text-xs">{error}</Alert>}

              <p className="mt-4 border-t border-[var(--kb-border-subtle)] pt-3 text-xs text-[var(--kb-text-muted)]">
                Your current rank:{' '}
                <strong className="font-bold text-[var(--kb-brand-700)]">
                  {personal.currentUserRank ? `#${personal.currentUserRank}` : 'Not ranked yet'}
                </strong>
              </p>

              {personal.history.length > 0 && (
                <div className="mt-4 border-t border-[var(--kb-border-subtle)] pt-3">
                  <p className="text-[11px] font-bold uppercase tracking-[0.09em] text-[var(--kb-text-muted)]">
                    Your recent predictions
                  </p>
                  <div className="mt-2 space-y-1.5">
                    {personal.history.slice(0, 3).map((item) => (
                      <p
                        key={item.id}
                        className="flex items-center justify-between gap-2 text-xs text-[var(--kb-text-secondary)]"
                      >
                        <span>
                          Cycle {item.cycle} · Innings {item.innings} · Over {item.overNumber}:{' '}
                          {item.bucket}
                        </span>
                        <strong className="font-bold capitalize text-[var(--kb-text)]">
                          {item.status === 'SETTLED'
                            ? `${item.points} pts`
                            : item.status.toLowerCase()}
                        </strong>
                      </p>
                    ))}
                  </div>
                </div>
              )}
            </>
          )
        )}

        {externalMatch && (
          <div className="mt-4 grid gap-3 border-t border-[var(--kb-border-subtle)] pt-4 sm:grid-cols-2">
            <PredictionMarket
              title="Match winner"
              market={externalMarkets?.matchWinner ?? null}
              selections={externalMarkets?.matchWinner.selections ?? []}
              labels={externalMarkets?.matchWinner.labels}
              selected={winnerChoice}
              onSelect={setWinnerChoice}
              onSubmit={() => void submitExternal('winner', winnerChoice)}
              history={externalHistory.filter((item) => item.kind === 'MATCH_WINNER')}
              user={user}
              busy={busy}
              format={externalMatch.format}
            />
            <PredictionMarket
              title="First innings total"
              market={externalMarkets?.firstInningsTotal ?? null}
              selections={externalMarkets?.firstInningsTotal.buckets ?? []}
              selected={totalChoice}
              onSelect={setTotalChoice}
              onSubmit={() => void submitExternal('first-innings-total', totalChoice)}
              history={externalHistory.filter((item) => item.kind === 'FIRST_INNINGS_TOTAL')}
              user={user}
              busy={busy}
              format={externalMatch.format}
            />
            {user && (
              <p className="text-xs text-[var(--kb-text-muted)] sm:col-span-2">
                Your match rank:{' '}
                <strong className="font-bold text-[var(--kb-brand-700)]">
                  {externalRank ? `#${externalRank}` : 'Not ranked yet'}
                </strong>
              </p>
            )}
            {externalMarkets?.lockAt && (
              <small className="text-xs text-[var(--kb-text-muted)] sm:col-span-2">
                Both markets close five minutes before scheduled play ·{' '}
                {new Date(externalMarkets.lockAt).toLocaleString()}
              </small>
            )}
            {error && <Alert className="text-xs sm:col-span-2">{error}</Alert>}
          </div>
        )}
      </Card>

      <Card id="leaderboard">
        <CardHeader
          overline={externalMatch ? 'MATCH LEADERBOARD' : 'CURRENT CYCLE'}
          title="Leaderboard"
          action={<Trophy size={18} className="text-[var(--kb-brand-700)]" />}
        />

        {!available && (
          <Alert tone="info" role="status" className="mb-3 text-xs">
            New real-match predictions need a verified delivery feed. Existing settled results
            remain listed below.
          </Alert>
        )}

        {loading ? (
          <div role="status" className="space-y-2.5 py-2">
            {[1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-11 w-full rounded-xl" />
            ))}
            <span className="visually-hidden">Loading leaderboard…</span>
          </div>
        ) : error ? (
          <Alert className="text-xs">{error}</Alert>
        ) : leaderboard.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[var(--kb-border)] bg-[var(--kb-surface-muted)] px-4 py-8 text-center text-sm text-[var(--kb-text-muted)]">
            No settled predictions for this match yet.
          </div>
        ) : (
          <ol className="m-0 list-none divide-y divide-[var(--kb-border-subtle)] p-0">
            {leaderboard.map((row) => (
              <li
                key={`${row.rank}-${row.name}`}
                className="flex items-center gap-3 py-3"
              >
                <span
                  className={`grid h-7 w-7 shrink-0 place-items-center rounded-full text-xs font-extrabold tabular-nums ${
                    row.rank === 1
                      ? 'bg-[var(--kb-accent)] text-[#082c1d]'
                      : 'bg-[var(--kb-surface-subtle)] text-[var(--kb-text-secondary)]'
                  }`}
                >
                  {row.rank}
                </span>
                <span className="flex min-w-0 flex-1 items-center gap-2 text-sm font-semibold text-[var(--kb-text)]">
                  <span className="truncate">{row.name}</span>
                  {user?.name === row.name && <Badge tone="live">YOU</Badge>}
                </span>
                <span className="shrink-0 text-right tabular-nums">
                  <strong className="block text-sm font-extrabold text-[var(--kb-brand-700)]">
                    {row.totalPoints}
                  </strong>
                  <small className="block text-[11px] text-[var(--kb-text-muted)]">
                    pts · {row.correctPredictions}/{row.totalSettledPredictions} correct
                  </small>
                </span>
              </li>
            ))}
          </ol>
        )}
      </Card>
    </section>
  )
}

function PredictionMarket({
  title,
  market,
  selections,
  labels,
  selected,
  onSelect,
  onSubmit,
  history,
  user,
  busy,
  format,
}: {
  title: string
  market: ExternalMarket | null
  selections: string[]
  labels?: Record<string, string>
  selected: string
  onSelect: (value: string) => void
  onSubmit: () => void
  history: ExternalPrediction[]
  user: Fan
  busy: boolean
  format: string
}) {
  const existing = history[0]
  return (
    <section className="min-w-0 rounded-xl border border-[var(--kb-border)] bg-[var(--kb-surface-muted)] p-3.5">
      <h3 className="text-sm font-bold text-[var(--kb-text)]">{title}</h3>
      {market?.open && !existing ? (
        <div className="mt-3 space-y-2.5">
          <div className="grid grid-cols-1 gap-1.5" role="group" aria-label={`${title} options`}>
            {selections.map((choice) => {
              const label = labels?.[choice] ?? choice
              const active = selected === choice
              return (
                <button
                  key={choice}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onSelect(choice)}
                  className={`min-h-10 cursor-pointer rounded-xl border px-3 py-2 text-left text-xs font-bold transition ${
                    active
                      ? 'border-[var(--kb-brand-600)] bg-[var(--kb-brand-50)] text-[var(--kb-brand-700)]'
                      : 'border-[var(--kb-border)] bg-[var(--kb-surface)] text-[var(--kb-text-secondary)] hover:bg-[var(--kb-surface-subtle)]'
                  }`}
                >
                  {label}
                </button>
              )
            })}
          </div>
          {user ? (
            <Button
              type="button"
              size="md"
              disabled={busy || !selected}
              onClick={onSubmit}
              className="w-full"
            >
              {busy ? 'Submitting…' : `Submit ${title.toLowerCase()}`}
            </Button>
          ) : (
            <p className="text-xs text-[var(--kb-text-muted)]">
              Sign in to predict.{' '}
              <a href="/login" className="font-bold text-[var(--kb-brand-700)] hover:underline">
                Sign in
              </a>
            </p>
          )}
        </div>
      ) : existing ? (
        <div className="mt-2.5 rounded-xl bg-[var(--kb-surface)] px-3 py-2 text-xs font-bold text-[var(--kb-text-secondary)]">
          {labels?.[existing.selection] ?? existing.selection} · {existing.status.toLowerCase()}
          {existing.status === 'SETTLED' ? ` · ${existing.points} points` : ''}
        </div>
      ) : (
        <p className="mt-2 text-xs text-[var(--kb-text-muted)]">
          {market?.reason ??
            (format === 'Cricket'
              ? 'Provider match format is unavailable.'
              : 'Prediction market unavailable.')}
        </p>
      )}
      {history.length > 1 && (
        <div className="mt-3 space-y-1 border-t border-[var(--kb-border-subtle)] pt-2">
          {history.slice(1, 4).map((item) => (
            <p
              key={item.id}
              className="flex items-center justify-between gap-2 text-[11px] text-[var(--kb-text-muted)]"
            >
              <span>{labels?.[item.selection] ?? item.selection}</span>
              <strong className="capitalize text-[var(--kb-text-secondary)]">
                {item.status === 'SETTLED' ? `${item.points} pts` : item.status.toLowerCase()}
              </strong>
            </p>
          ))}
        </div>
      )}
    </section>
  )
}
