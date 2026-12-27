import { useCallback, useEffect, useRef, useState } from 'react'
import { Activity, ChevronDown, Wifi, WifiOff } from 'lucide-react'
import { api } from './api'
import AiMatchPanel from './AiMatchPanel'
import PredictionsPanel from './PredictionsPanel'
import { Navbar } from './components/layout/Navbar'
import { Alert, Badge, Button, Card, CardHeader, Skeleton } from './components/ui'
import { useMatchSocket } from './hooks/useMatchSocket'
import type {
  BallEvent,
  InningsCard,
  LiveEvent,
  MatchDetail,
  MinimalUser,
  PredictionEvent,
  Score,
} from './types'

function deliveryText(ball: BallEvent) {
  const d = ball.delivery
  if (d.wicket) return `W · ${d.wicket.kind}`
  if (d.kind === 'wide') return d.runs > 1 ? `Wd ${d.runs}` : 'Wd'
  if (d.kind === 'noBall') return `Nb ${d.runs}`
  if (d.kind === 'bye') return `B ${d.runs}`
  if (d.kind === 'legBye') return `Lb ${d.runs}`
  return String(d.batterRuns)
}

const TABS = [
  ['live', 'Overview'],
  ['scorecard', 'Scorecard'],
  ['commentary', 'Commentary'],
  ['predictions', 'Predictions'],
  ['leaderboard', 'Leaderboard'],
  ['chat', 'Fan Chat'],
  ['ask', 'Ask the Match'],
] as const

export default function MatchCentre({
  matchId = 'demo',
  user,
  logout,
}: {
  matchId?: string
  user: MinimalUser
  logout: () => void
}) {
  const [match, setMatch] = useState<MatchDetail | null>(null)
  const [balls, setBalls] = useState<BallEvent[]>([])
  const [scorecards, setScorecards] = useState<InningsCard[]>([])
  const [offlineCard, setOfflineCard] = useState<{
    scorecards: InningsCard[]
    savedAt: string
  } | null>(null)
  const [loading, setLoading] = useState(true)
  const [cardLoading, setCardLoading] = useState(false)
  const [cardOpen, setCardOpen] = useState(true)
  const [error, setError] = useState('')
  const [predictionEvent, setPredictionEvent] = useState<PredictionEvent | null>(null)
  const [aiEvent, setAiEvent] = useState<LiveEvent | null>(null)
  const [activeTab, setActiveTab] = useState('live')
  const lastSeq = useRef(0)
  const [reload, setReload] = useState(0)

  const handleBall = useCallback((message: BallEvent) => {
    if (message.seq <= lastSeq.current) return
    lastSeq.current = message.seq
    setMatch((current) =>
      current ? { ...current, sequence: message.seq, score: message.score } : current,
    )
    setBalls((current) => [...current, message].slice(-36))
  }, [])

  const handleLiveEvent = useCallback((message: LiveEvent) => {
    if (message.type === 'score_update') {
      setAiEvent(message)
      setMatch((current) =>
        current
          ? {
              ...current,
              status: message.status,
              teams: message.teams,
              externalScore: message.score,
              lastSyncedAt: message.lastSyncedAt,
              stale: message.stale,
            }
          : current,
      )
      setReload((v) => v + 1)
      return
    }
    if (
      message.type === 'leaderboard' ||
      message.type === 'prediction_locked' ||
      message.type === 'prediction_window_open' ||
      message.type === 'prediction_settled'
    ) {
      setPredictionEvent(message)
      setAiEvent(message)
      return
    }
    if (message.type === 'commentary_update') {
      setBalls((current) =>
        current.map((ball) =>
          ball.seq === message.ballSeq
            ? { ...ball, commentary: message.commentary, commentarySource: message.source }
            : ball,
        ),
      )
      setAiEvent(message)
      return
    }
    if (
      message.type === 'chat_message' ||
      message.type === 'innings_summary' ||
      message.type === 'snapshot_ai_update' ||
      message.type === 'reconnected'
    ) {
      setAiEvent(message)
    }
  }, [])

  const handleSocketError = useCallback((msg: string) => {
    setError(msg)
  }, [])

  const { status, setStatus } = useMatchSocket({
    matchId,
    enabled: !loading && !error,
    lastSeq,
    onBall: handleBall,
    onEvent: handleLiveEvent,
    onError: handleSocketError,
  })

  useEffect(() => {
    let cancelled = false
    async function load() {
      setLoading(true)
      setError('')
      try {
        const data = await api.get<{ match: Omit<MatchDetail, 'score'>; score: Score }>(
          `/matches/${matchId}`,
        )
        if (cancelled) return
        const loadedMatch: MatchDetail = { ...data.match, score: data.score }
        setMatch(loadedMatch)
        lastSeq.current = data.match.sequence
        const [recent, card] = await Promise.all([
          api.get<{ balls: BallEvent[] }>(
            `/matches/${matchId}/balls?since=${Math.max(0, data.match.sequence - 12)}`,
          ),
          api.get<{ scorecards: InningsCard[] }>(`/matches/${matchId}/scorecard`),
        ])
        if (cancelled) return
        setBalls(recent.balls)
        setScorecards(card.scorecards)
        setOfflineCard(null)
        try {
          localStorage.setItem(
            `krikbuzz-public-scorecard-${matchId}`,
            JSON.stringify({ scorecards: card.scorecards, savedAt: new Date().toISOString() }),
          )
        } catch {
          // Offline cache is optional when storage is unavailable.
        }
        const last = recent.balls.at(-1)
        if (last && last.seq > lastSeq.current) {
          lastSeq.current = last.seq
          setMatch({ ...loadedMatch, sequence: last.seq, score: last.score })
        }
        setLoading(false)
      } catch (e) {
        if (!cancelled) {
          setError(e instanceof Error ? e.message : 'Could not load the match')
          try {
            const cached = localStorage.getItem(`krikbuzz-public-scorecard-${matchId}`)
            if (cached) {
              setOfflineCard(JSON.parse(cached) as { scorecards: InningsCard[]; savedAt: string })
            }
          } catch {
            // Ignore invalid or unavailable browser storage.
          }
          setLoading(false)
          setStatus('offline')
        }
      }
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [reload, matchId, setStatus])

  useEffect(() => {
    if (!match || match.source === 'EXTERNAL') return
    let disposed = false
    const timer = setInterval(() => {
      void api
        .get<{ scorecards: InningsCard[] }>(`/matches/${matchId}/scorecard`)
        .then((data) => {
          if (disposed) return
          setScorecards(data.scorecards)
          try {
            localStorage.setItem(
              `krikbuzz-public-scorecard-${matchId}`,
              JSON.stringify({ scorecards: data.scorecards, savedAt: new Date().toISOString() }),
            )
          } catch {
            // Offline cache is optional.
          }
        })
        .catch(() => undefined)
    }, 15_000)
    return () => {
      disposed = true
      clearInterval(timer)
    }
  }, [match?.source, matchId])

  async function toggleScorecard() {
    setCardOpen((value) => !value)
    if (scorecards.length) return
    setCardLoading(true)
    try {
      const data = await api.get<{ scorecards: InningsCard[] }>(`/matches/${matchId}/scorecard`)
      setScorecards(data.scorecards)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load scorecard')
    } finally {
      setCardLoading(false)
    }
  }

  const score = match?.score
  const teamScore = (code: string, imported: string | undefined) => {
    if (match?.source === 'EXTERNAL') return imported || 'Score unavailable'
    if (!score) return '—'
    if (code === score.battingTeam) return `${score.runs}/${score.wickets} (${score.overs} ov)`
    const previous = scorecards.find(
      (card) => card.cycle === score.cycle && card.battingTeam === code,
    )
    return previous ? `${previous.runs}/${previous.wickets} (${previous.overs} ov)` : '—'
  }

  const displayedCards = scorecards.filter(
    (card) => match?.source === 'EXTERNAL' || card.cycle === score?.cycle,
  )

  const statusLabel =
    status === 'live'
      ? match?.source === 'EXTERNAL'
        ? match.stale
          ? 'STALE'
          : 'CONNECTED'
        : 'LIVE'
      : status === 'connecting'
        ? 'CONNECTING'
        : status === 'reconnecting'
          ? 'RECONNECTING'
          : 'OFFLINE'

  const statusTone =
    status === 'live' && !match?.stale
      ? 'live'
      : status === 'offline'
        ? 'danger'
        : 'warn'

  return (
    <div className="min-h-screen bg-[var(--kb-bg)]">
      <Navbar user={user} onLogout={logout} showMatchesLink />

      <main className="mx-auto max-w-[1440px] px-3 py-4 sm:px-6 sm:py-5">
        <div className="mb-3 flex flex-wrap items-center gap-2.5">
          <span className="text-[11px] font-bold uppercase tracking-[0.1em] text-[var(--kb-text-muted)]">
            {match?.source === 'EXTERNAL' ? `CRICKET · ${match.format}` : 'INTERNATIONAL · T20'}
          </span>
          <Badge tone={statusTone} className="gap-1">
            {status === 'live' ? (
              <Wifi size={12} />
            ) : status === 'offline' ? (
              <WifiOff size={12} />
            ) : (
              <Activity size={12} />
            )}
            <span role="status" aria-label="WebSocket status">
              {statusLabel}
            </span>
          </Badge>
          {match?.source !== 'EXTERNAL' && (
            <Badge tone="info" className="ml-auto">
              SIMULATED MATCH
            </Badge>
          )}
        </div>

        {loading ? (
          <div role="status" aria-label="Loading match" className="space-y-4">
            <Skeleton className="h-28 w-full rounded-2xl" />
            <Skeleton className="h-10 w-full rounded-xl" />
            <div className="grid gap-4 lg:grid-cols-[260px_minmax(0,1fr)_320px]">
              <Skeleton className="h-64 rounded-2xl" />
              <Skeleton className="h-96 rounded-2xl" />
              <Skeleton className="h-80 rounded-2xl" />
            </div>
            <span className="visually-hidden">Loading live match</span>
          </div>
        ) : error && offlineCard ? (
          <Card className="mx-auto my-8 max-w-2xl">
            <Alert tone="warn" role="status" className="mb-4 text-xs">
              Offline scorecard · Last updated {new Date(offlineCard.savedAt).toLocaleString()}
            </Alert>
            <h1 className="text-xl font-extrabold text-[var(--kb-text)]">
              Saved public scorecard
            </h1>
            <div className="mt-4 space-y-4">
              {offlineCard.scorecards.length ? (
                offlineCard.scorecards.map((card) => (
                  <article
                    key={`${card.cycle}-${card.innings}`}
                    className="rounded-xl border border-[var(--kb-border-subtle)] bg-[var(--kb-surface-muted)] p-4"
                  >
                    <h2 className="text-sm font-bold text-[var(--kb-text)]">
                      Cycle {card.cycle} · Innings {card.innings} · {card.battingTeam}{' '}
                      {card.runs}/{card.wickets}{' '}
                      <small className="font-normal text-[var(--kb-text-muted)]">
                        {card.overs} ov
                      </small>
                    </h2>
                    <div className="mt-2 divide-y divide-[var(--kb-border-subtle)]">
                      {card.batters.map((b) => (
                        <p key={b.name} className="flex justify-between gap-3 py-1.5 text-xs">
                          <span className="text-[var(--kb-text-secondary)]">
                            {b.name}
                            {b.out ? ' · out' : ' · not out'}
                          </span>
                          <b className="tabular-nums text-[var(--kb-text)]">
                            {b.runs} ({b.balls})
                          </b>
                        </p>
                      ))}
                    </div>
                  </article>
                ))
              ) : (
                <p className="text-sm text-[var(--kb-text-muted)]">
                  No completed innings were cached yet.
                </p>
              )}
            </div>
            <Button
              type="button"
              size="lg"
              onClick={() => {
                setError('')
                setLoading(true)
                setReload((v) => v + 1)
              }}
              className="mt-5"
            >
              Try connection again
            </Button>
          </Card>
        ) : error ? (
          <Card className="mx-auto my-12 max-w-md text-center">
            <p role="alert" className="text-base font-bold text-[var(--kb-text)]">
              Match centre unavailable
            </p>
            <p className="mt-2 text-sm text-[var(--kb-text-muted)]">{error}</p>
            <Button
              type="button"
              onClick={() => {
                setError('')
                setLoading(true)
                setReload((v) => v + 1)
              }}
              className="mt-5"
            >
              Try again
            </Button>
          </Card>
        ) : (
          match &&
          score && (
            <>
              {/* Score Hero Strip */}
              <section
                aria-label="Current match score"
                className="grid gap-4 rounded-2xl border border-[var(--kb-border)] bg-[var(--kb-surface)] p-4 shadow-[var(--kb-shadow-xs)] sm:p-5 lg:grid-cols-[minmax(200px,270px)_minmax(0,1fr)_minmax(150px,210px)] lg:items-center"
              >
                <div className="min-w-0">
                  <span className="text-[11px] font-bold uppercase tracking-[0.09em] text-[var(--kb-brand-700)]">
                    {match.format} ·{' '}
                    {score.imported?.competition ??
                      (match.source === 'EXTERNAL' ? 'Cricket' : `Cycle ${score.cycle}`)}
                  </span>
                  <h1 className="mt-1 text-base font-extrabold leading-snug text-[var(--kb-text)] sm:text-lg">
                    {match.teams.home.name} vs {match.teams.away.name}
                  </h1>
                  <p className="mt-1 text-xs text-[var(--kb-text-muted)]">
                    {match.scheduledAt
                      ? new Date(match.scheduledAt).toLocaleString()
                      : match.lastSyncedAt
                        ? `Updated ${new Date(match.lastSyncedAt).toLocaleString()}`
                        : match.status === 'LIVE'
                          ? `Innings ${score.innings} · ${score.overs} overs`
                          : 'Awaiting first delivery'}
                  </p>
                </div>

                <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-3 border-y border-[var(--kb-border-subtle)] py-3 lg:border-x lg:border-y-0 lg:px-6 lg:py-0">
                  <div className="min-w-0">
                    <span className="block truncate text-xs font-semibold text-[var(--kb-text-muted)]">
                      {match.teams.home.name}
                    </span>
                    <b className="tabular-nums block text-lg font-extrabold text-[var(--kb-text)] sm:text-2xl">
                      {teamScore(match.teams.home.code ?? 'IND', score.imported?.home)}
                    </b>
                  </div>
                  <span className="text-xs font-semibold uppercase text-[var(--kb-text-muted)]">
                    vs
                  </span>
                  <div className="min-w-0 text-right lg:text-left">
                    <span className="block truncate text-xs font-semibold text-[var(--kb-text-muted)]">
                      {match.teams.away.name}
                    </span>
                    <b className="tabular-nums block text-lg font-extrabold text-[var(--kb-text)] sm:text-2xl">
                      {teamScore(match.teams.away.code ?? 'AUS', score.imported?.away)}
                    </b>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 lg:flex-col lg:items-start lg:justify-center">
                  <div className="inline-flex items-center gap-2 text-xs font-bold text-[var(--kb-text)]">
                    {match.status === 'LIVE' ? (
                      <span className="kb-live-dot" />
                    ) : (
                      <span className="h-2 w-2 rounded-full bg-[var(--kb-border)]" />
                    )}
                    {score.imported?.statusText ?? statusLabel}
                  </div>
                  {match.stale && (
                    <span className="text-xs font-semibold text-[var(--kb-warn)]">
                      Stale score snapshot
                    </span>
                  )}
                  {match.source === 'EXTERNAL' && (
                    <a
                      href="https://sportscore.com/developers/cricket-api/"
                      target="_blank"
                      rel="noreferrer"
                      className="text-xs font-semibold text-[var(--kb-brand-700)] underline underline-offset-2"
                    >
                      Powered by SportScore
                    </a>
                  )}
                </div>
              </section>

              {/* Sticky Section Tabs */}
              <nav
                aria-label="Match centre sections"
                className="sticky top-14 z-20 -mx-3 my-3 flex gap-1 overflow-x-auto border-b border-[var(--kb-border)] bg-[var(--kb-bg)]/95 px-3 backdrop-blur-sm sm:top-16 sm:mx-0 sm:px-0"
              >
                {TABS.map(([id, label]) => {
                  const selected = activeTab === id
                  return (
                    <a
                      key={id}
                      href={`#${id}`}
                      aria-current={selected ? 'true' : undefined}
                      onClick={() => {
                        setActiveTab(id)
                        if (id === 'scorecard') setCardOpen(true)
                      }}
                      className={`inline-flex h-10 shrink-0 items-center border-b-2 px-3 text-xs font-bold whitespace-nowrap transition sm:px-4 ${
                        selected
                          ? 'border-[var(--kb-brand-700)] text-[var(--kb-brand-700)]'
                          : 'border-transparent text-[var(--kb-text-muted)] hover:text-[var(--kb-text)]'
                      }`}
                    >
                      {label}
                    </a>
                  )
                })}
              </nav>

              {/* 3-Column Responsive Dashboard */}
              <div
                id="live"
                className="grid items-start gap-4 lg:grid-cols-[260px_minmax(0,1fr)_320px]"
              >
                {/* Left Sidebar: Match Facts & Crease */}
                <aside className="grid gap-4">
                  <Card id="overview">
                    <CardHeader
                      overline="MATCH CENTRE"
                      title={
                        score.imported?.competition ??
                        `${match.teams.home.name} vs ${match.teams.away.name}`
                      }
                    />
                    <dl className="m-0 divide-y divide-[var(--kb-border-subtle)] text-xs">
                      <div className="flex justify-between gap-2 py-2">
                        <dt className="text-[var(--kb-text-muted)]">Match</dt>
                        <dd className="m-0 text-right font-semibold text-[var(--kb-text)]">
                          {match.teams.home.name} vs {match.teams.away.name}
                        </dd>
                      </div>
                      <div className="flex justify-between gap-2 py-2">
                        <dt className="text-[var(--kb-text-muted)]">Format</dt>
                        <dd className="m-0 font-semibold text-[var(--kb-text)]">{match.format}</dd>
                      </div>
                      <div className="flex justify-between gap-2 py-2">
                        <dt className="text-[var(--kb-text-muted)]">Status</dt>
                        <dd className="m-0 text-right font-semibold text-[var(--kb-text)]">
                          {score.imported?.statusText ?? match.status}
                        </dd>
                      </div>
                      {match.scheduledAt && (
                        <div className="flex justify-between gap-2 py-2">
                          <dt className="text-[var(--kb-text-muted)]">Date</dt>
                          <dd className="m-0 text-right font-semibold text-[var(--kb-text)]">
                            {new Date(match.scheduledAt).toLocaleString()}
                          </dd>
                        </div>
                      )}
                      {match.lastSyncedAt && (
                        <div className="flex justify-between gap-2 py-2">
                          <dt className="text-[var(--kb-text-muted)]">Updated</dt>
                          <dd className="m-0 text-right font-semibold tabular-nums text-[var(--kb-text)]">
                            {new Date(match.lastSyncedAt).toLocaleTimeString()}
                          </dd>
                        </div>
                      )}
                    </dl>

                    <div className="mt-4 border-t border-[var(--kb-border-subtle)] pt-3">
                      <h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-[var(--kb-text-secondary)]">
                        Key figures
                      </h3>
                      <div className="space-y-1.5 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-[var(--kb-text-muted)]">
                            {match.teams.home.name}
                          </span>
                          <b className="tabular-nums shrink-0 text-[var(--kb-text)]">
                            {teamScore(match.teams.home.code ?? 'IND', score.imported?.home)}
                          </b>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-[var(--kb-text-muted)]">
                            {match.teams.away.name}
                          </span>
                          <b className="tabular-nums shrink-0 text-[var(--kb-text)]">
                            {teamScore(match.teams.away.code ?? 'AUS', score.imported?.away)}
                          </b>
                        </div>
                      </div>
                    </div>

                    {match.source !== 'EXTERNAL' && (
                      <div className="mt-4 grid gap-1.5 border-t border-[var(--kb-border-subtle)] pt-3 text-xs">
                        <div className="flex justify-between">
                          <span className="text-[var(--kb-text-muted)]">Innings</span>
                          <b className="tabular-nums text-[var(--kb-text)]">
                            {score.innings} · {score.overs} ov
                          </b>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-[var(--kb-text-muted)]">Current run rate</span>
                          <b className="tabular-nums text-[var(--kb-text)]">
                            {score.currentRunRate.toFixed(2)}
                          </b>
                        </div>
                        {score.target !== null && (
                          <>
                            <div className="flex justify-between">
                              <span className="text-[var(--kb-text-muted)]">Target</span>
                              <b className="tabular-nums text-[var(--kb-text)]">{score.target}</b>
                            </div>
                            <div className="flex justify-between">
                              <span className="text-[var(--kb-text-muted)]">To win</span>
                              <b className="tabular-nums text-[var(--kb-text)]">
                                {score.requiredRuns} runs · {score.remainingBalls} balls
                              </b>
                            </div>
                          </>
                        )}
                        {score.requiredRunRate > 0 && (
                          <div className="flex justify-between">
                            <span className="text-[var(--kb-text-muted)]">Required run rate</span>
                            <b className="tabular-nums text-[var(--kb-text)]">
                              {score.requiredRunRate.toFixed(2)}
                            </b>
                          </div>
                        )}
                      </div>
                    )}

                    {match.source === 'EXTERNAL' && (
                      <p className="mt-4 border-t border-[var(--kb-border-subtle)] pt-3 text-xs leading-relaxed text-[var(--kb-text-muted)]">
                        Validated delivery-by-delivery data is unavailable for this fixture. Team
                        totals and player figures refresh from provider scorecards.
                      </p>
                    )}
                  </Card>

                  {match.source !== 'EXTERNAL' && (
                    <Card>
                      <CardHeader overline="AT THE CREASE" title="Batting and bowling" />
                      <div className="divide-y divide-[var(--kb-border-subtle)]">
                        {[score.striker, score.nonStriker].filter(Boolean).map((b, i) => (
                          <div
                            key={b!.name}
                            className="flex items-center justify-between gap-2 py-2 text-xs"
                          >
                            <span className="truncate font-semibold text-[var(--kb-text)]">
                              {i === 0 && (
                                <span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-[var(--kb-live-dot)]" />
                              )}
                              {b!.name}
                              {i === 0 ? ' · on strike' : ''}
                            </span>
                            <b className="tabular-nums shrink-0 text-[var(--kb-text)]">
                              {b!.runs}{' '}
                              <small className="font-normal text-[var(--kb-text-muted)]">
                                ({b!.balls})
                              </small>
                            </b>
                          </div>
                        ))}
                        {!score.striker && !score.nonStriker && (
                          <p className="py-2 text-xs text-[var(--kb-text-muted)]">
                            No batters at the crease
                          </p>
                        )}
                      </div>

                      <div className="mt-3 flex items-center justify-between gap-2 border-t border-[var(--kb-border-subtle)] pt-3 text-xs">
                        <div>
                          <span className="block text-[11px] text-[var(--kb-text-muted)]">
                            Bowler
                          </span>
                          <b className="text-[var(--kb-text)]">{score.bowler.name}</b>
                        </div>
                        <div className="text-right tabular-nums">
                          <strong className="block text-sm text-[var(--kb-text)]">
                            {score.bowler.wickets}/{score.bowler.runs}
                          </strong>
                          <small className="text-[var(--kb-text-muted)]">
                            {Math.floor(score.bowler.balls / 6)}.{score.bowler.balls % 6} ov
                          </small>
                        </div>
                      </div>

                      <div className="mt-3 border-t border-[var(--kb-border-subtle)] pt-3 text-xs">
                        <div className="flex justify-between">
                          <span className="text-[var(--kb-text-muted)]">Extras</span>
                          <b className="tabular-nums text-[var(--kb-text)]">
                            {score.extras.wides +
                              score.extras.noBalls +
                              score.extras.byes +
                              score.extras.legByes}
                          </b>
                        </div>
                        <p className="mt-0.5 text-[11px] text-[var(--kb-text-muted)]">
                          Wd {score.extras.wides} · Nb {score.extras.noBalls} · B{' '}
                          {score.extras.byes} · Lb {score.extras.legByes}
                        </p>
                      </div>
                    </Card>
                  )}
                </aside>

                {/* Centre Column: Scorecard & Commentary */}
                <section className="grid min-w-0 gap-4">
                  {match.source === 'EXTERNAL' ? (
                    <>
                      <Card id="scorecard">
                        <CardHeader
                          overline="SCORECARD"
                          title="Batting and bowling"
                          action={<Badge tone="live">provider synced</Badge>}
                        />
                        {displayedCards.length ? (
                          <div className="space-y-6">
                            {displayedCards.map((card) => (
                              <article
                                key={`${card.cycle}-${card.innings}`}
                                className="border-t border-[var(--kb-border-subtle)] pt-4 first:border-t-0 first:pt-0"
                              >
                                <div className="mb-3 flex items-baseline justify-between gap-2">
                                  <h3 className="text-sm font-bold text-[var(--kb-text)]">
                                    {card.battingTeam}
                                  </h3>
                                  <div className="tabular-nums text-sm font-extrabold text-[var(--kb-text)]">
                                    {card.runs}/{card.wickets}{' '}
                                    <small className="font-normal text-[var(--kb-text-muted)]">
                                      {card.overs} ov
                                    </small>
                                  </div>
                                </div>

                                <div className="grid gap-5 xl:grid-cols-2">
                                  <div className="overflow-x-auto">
                                    <h4 className="mb-2 text-[11px] font-bold uppercase tracking-wide text-[var(--kb-text-muted)]">
                                      Batting
                                    </h4>
                                    <table className="w-full min-w-[300px] border-collapse text-xs">
                                      <thead>
                                        <tr className="border-b border-[var(--kb-border)] text-[11px] font-bold text-[var(--kb-text-muted)]">
                                          <th className="py-2 text-left">PLAYER</th>
                                          <th className="py-2 text-right">R</th>
                                          <th className="py-2 text-right">B</th>
                                          <th className="py-2 text-right">4s</th>
                                          <th className="py-2 text-right">6s</th>
                                          <th className="py-2 text-right">SR</th>
                                        </tr>
                                      </thead>
                                      <tbody className="divide-y divide-[var(--kb-border-subtle)]">
                                        {card.batters.map((player) => (
                                          <tr key={player.name}>
                                            <td className="py-2 pr-2" title={player.dismissal ?? undefined}>
                                              <span className="block font-semibold text-[var(--kb-text)]">
                                                {player.name}
                                              </span>
                                              <small className="block max-w-[160px] truncate text-[11px] text-[var(--kb-text-muted)]">
                                                {player.out
                                                  ? (player.dismissal ?? 'out')
                                                  : 'not out'}
                                              </small>
                                            </td>
                                            <td className="tabular-nums py-2 text-right font-bold text-[var(--kb-text)]">
                                              {player.runs}
                                            </td>
                                            <td className="tabular-nums py-2 text-right text-[var(--kb-text-secondary)]">
                                              {player.balls}
                                            </td>
                                            <td className="tabular-nums py-2 text-right text-[var(--kb-text-secondary)]">
                                              {player.fours}
                                            </td>
                                            <td className="tabular-nums py-2 text-right text-[var(--kb-text-secondary)]">
                                              {player.sixes}
                                            </td>
                                            <td className="tabular-nums py-2 text-right text-[var(--kb-text-secondary)]">
                                              {player.strikeRate ??
                                                (player.balls
                                                  ? ((player.runs * 100) / player.balls).toFixed(1)
                                                  : '0.0')}
                                            </td>
                                          </tr>
                                        ))}
                                      </tbody>
                                    </table>
                                  </div>

                                  <div className="overflow-x-auto">
                                    <h4 className="mb-2 text-[11px] font-bold uppercase tracking-wide text-[var(--kb-text-muted)]">
                                      Bowling
                                    </h4>
                                    <table className="w-full min-w-[260px] border-collapse text-xs">
                                      <thead>
                                        <tr className="border-b border-[var(--kb-border)] text-[11px] font-bold text-[var(--kb-text-muted)]">
                                          <th className="py-2 text-left">PLAYER</th>
                                          <th className="py-2 text-right">O</th>
                                          <th className="py-2 text-right">R</th>
                                          <th className="py-2 text-right">W</th>
                                          <th className="py-2 text-right">ECON</th>
                                        </tr>
                                      </thead>
                                      <tbody className="divide-y divide-[var(--kb-border-subtle)]">
                                        {card.bowlers.map((player) => (
                                          <tr key={player.name}>
                                            <td className="py-2 pr-2 font-semibold text-[var(--kb-text)]">
                                              {player.name}
                                            </td>
                                            <td className="tabular-nums py-2 text-right text-[var(--kb-text-secondary)]">
                                              {Math.floor(player.balls / 6)}.{player.balls % 6}
                                            </td>
                                            <td className="tabular-nums py-2 text-right text-[var(--kb-text-secondary)]">
                                              {player.runs}
                                            </td>
                                            <td className="tabular-nums py-2 text-right font-bold text-[var(--kb-text)]">
                                              {player.wickets}
                                            </td>
                                            <td className="tabular-nums py-2 text-right text-[var(--kb-text-secondary)]">
                                              {player.economy ??
                                                (player.balls
                                                  ? (player.runs / (player.balls / 6)).toFixed(1)
                                                  : '0.0')}
                                            </td>
                                          </tr>
                                        ))}
                                      </tbody>
                                    </table>
                                  </div>
                                </div>
                              </article>
                            ))}
                          </div>
                        ) : (
                          <p className="py-6 text-sm text-[var(--kb-text-muted)]">
                            Player scorecard detail is not available yet.
                          </p>
                        )}
                        {match.stale && (
                          <Alert tone="warn" role="status" className="mt-4 text-xs">
                            Provider data is stale · last update{' '}
                            {match.lastSyncedAt
                              ? new Date(match.lastSyncedAt).toLocaleString()
                              : 'unknown'}
                          </Alert>
                        )}
                      </Card>

                      <Card id="commentary">
                        <CardHeader
                          overline="PROVIDER SCORE SNAPSHOT"
                          title="AI match updates"
                          action={<Badge tone="neutral">Snapshot data</Badge>}
                        />
                        <p className="text-sm leading-relaxed text-[var(--kb-text-secondary)]">
                          SportScore provides score and innings snapshots for this fixture, not a
                          validated delivery sequence. Ball-by-ball commentary is unavailable. AI
                          match updates and per-innings summaries are generated from these verified
                          snapshots when provider and AI services are available; they are not
                          delivery commentary.
                        </p>
                      </Card>
                    </>
                  ) : (
                    <>
                      <Card id="scorecard" className="overflow-hidden p-0 sm:p-0">
                        <button
                          type="button"
                          onClick={() => void toggleScorecard()}
                          aria-expanded={cardOpen}
                          className="flex w-full cursor-pointer items-center justify-between px-4 py-3.5 text-left transition hover:bg-[var(--kb-surface-muted)] sm:px-5"
                        >
                          <span>
                            <span className="block text-[11px] font-bold uppercase tracking-[0.09em] text-[var(--kb-text-muted)]">
                              SCORECARD
                            </span>
                            <span className="text-sm font-bold text-[var(--kb-text)]">
                              Current innings and player figures
                            </span>
                          </span>
                          <ChevronDown
                            size={18}
                            className={`text-[var(--kb-text-muted)] transition-transform ${
                              cardOpen ? 'rotate-180' : ''
                            }`}
                          />
                        </button>
                        {cardOpen && (
                          <div className="border-t border-[var(--kb-border-subtle)] px-4 pb-4 pt-2 sm:px-5">
                            {cardLoading ? (
                              <p role="status" className="py-4 text-xs text-[var(--kb-text-muted)]">
                                Loading scorecard…
                              </p>
                            ) : displayedCards.length === 0 ? (
                              <p className="py-4 text-xs text-[var(--kb-text-muted)]">
                                No scorecard detail is available yet.
                              </p>
                            ) : (
                              displayedCards.map((card) => (
                                <article
                                  key={`${card.cycle}-${card.innings}`}
                                  className="border-b border-[var(--kb-border-subtle)] py-3 last:border-b-0"
                                >
                                  <div className="mb-3 flex items-baseline justify-between gap-2">
                                    <h3 className="text-xs font-bold text-[var(--kb-text)]">
                                      Innings {card.innings} ·{' '}
                                      {card.battingTeam === 'IND' ? 'India' : 'Australia'}
                                    </h3>
                                    <span className="tabular-nums text-sm font-extrabold text-[var(--kb-text)]">
                                      {card.runs}/{card.wickets}{' '}
                                      <small className="font-normal text-[var(--kb-text-muted)]">
                                        {card.overs} ov
                                      </small>
                                    </span>
                                  </div>

                                  <div className="grid gap-4 xl:grid-cols-2">
                                    <div className="overflow-x-auto">
                                      <table className="w-full border-collapse text-xs">
                                        <thead>
                                          <tr className="border-b border-[var(--kb-border)] text-[11px] font-bold text-[var(--kb-text-muted)]">
                                            <th className="py-1.5 text-left">BATTER</th>
                                            <th className="py-1.5 text-right">R</th>
                                            <th className="py-1.5 text-right">B</th>
                                            <th className="py-1.5 text-right">4s</th>
                                            <th className="py-1.5 text-right">6s</th>
                                          </tr>
                                        </thead>
                                        <tbody className="divide-y divide-[var(--kb-border-subtle)]">
                                          {card.batters.length ? (
                                            card.batters.map((b) => (
                                              <tr key={b.name}>
                                                <td className="py-1.5 pr-2 text-[var(--kb-text-secondary)]">
                                                  {b.name}
                                                  {b.out ? ' · out' : ' · not out'}
                                                </td>
                                                <td className="tabular-nums py-1.5 text-right font-bold text-[var(--kb-text)]">
                                                  {b.runs}
                                                </td>
                                                <td className="tabular-nums py-1.5 text-right text-[var(--kb-text-secondary)]">
                                                  {b.balls}
                                                </td>
                                                <td className="tabular-nums py-1.5 text-right text-[var(--kb-text-secondary)]">
                                                  {b.fours}
                                                </td>
                                                <td className="tabular-nums py-1.5 text-right text-[var(--kb-text-secondary)]">
                                                  {b.sixes}
                                                </td>
                                              </tr>
                                            ))
                                          ) : (
                                            <tr>
                                              <td
                                                colSpan={5}
                                                className="py-3 text-[var(--kb-text-muted)]"
                                              >
                                                No batting detail available.
                                              </td>
                                            </tr>
                                          )}
                                        </tbody>
                                      </table>
                                    </div>

                                    <div className="overflow-x-auto">
                                      <table className="w-full border-collapse text-xs">
                                        <thead>
                                          <tr className="border-b border-[var(--kb-border)] text-[11px] font-bold text-[var(--kb-text-muted)]">
                                            <th className="py-1.5 text-left">BOWLER</th>
                                            <th className="py-1.5 text-right">O</th>
                                            <th className="py-1.5 text-right">R</th>
                                            <th className="py-1.5 text-right">W</th>
                                          </tr>
                                        </thead>
                                        <tbody className="divide-y divide-[var(--kb-border-subtle)]">
                                          {card.bowlers.map((b) => (
                                            <tr key={b.name}>
                                              <td className="py-1.5 pr-2 text-[var(--kb-text-secondary)]">
                                                {b.name}
                                              </td>
                                              <td className="tabular-nums py-1.5 text-right text-[var(--kb-text-secondary)]">
                                                {Math.floor(b.balls / 6)}.{b.balls % 6}
                                              </td>
                                              <td className="tabular-nums py-1.5 text-right text-[var(--kb-text-secondary)]">
                                                {b.runs}
                                              </td>
                                              <td className="tabular-nums py-1.5 text-right font-bold text-[var(--kb-text)]">
                                                {b.wickets}
                                              </td>
                                            </tr>
                                          ))}
                                        </tbody>
                                      </table>
                                    </div>
                                  </div>
                                </article>
                              ))
                            )}
                          </div>
                        )}
                      </Card>

                      <Card id="commentary">
                        <CardHeader
                          overline="LIVE COMMENTARY"
                          title="Ball by ball"
                          action={
                            <span
                              aria-live="polite"
                              className="tabular-nums text-xs font-semibold text-[var(--kb-text-muted)]"
                            >
                              SEQ {match.sequence}
                            </span>
                          }
                        />
                        {balls.length === 0 ? (
                          <div className="rounded-xl border border-dashed border-[var(--kb-border)] py-8 text-center text-sm text-[var(--kb-text-muted)]">
                            Waiting for the first delivery.
                          </div>
                        ) : (
                          <>
                            <div
                              className="mb-3 flex gap-1.5 overflow-x-auto border-b border-[var(--kb-border-subtle)] pb-3"
                              aria-label="Recent deliveries"
                            >
                              {balls.slice(-12).map((b) => (
                                <span
                                  key={b.seq}
                                  title={`Sequence ${b.seq}`}
                                  className={`grid h-7 min-w-7 shrink-0 place-items-center rounded-full px-2 text-xs font-bold tabular-nums ${
                                    b.delivery.wicket
                                      ? 'bg-[var(--kb-danger-bg)] text-[var(--kb-danger)]'
                                      : b.delivery.runs === 4 || b.delivery.runs === 6
                                        ? 'bg-[var(--kb-live-bg)] text-[var(--kb-live)]'
                                        : 'bg-[var(--kb-surface-subtle)] text-[var(--kb-text-secondary)]'
                                  }`}
                                >
                                  {deliveryText(b)}
                                </span>
                              ))}
                            </div>

                            <ol
                              aria-label="Ball by ball commentary"
                              className="m-0 max-h-[380px] list-none divide-y divide-[var(--kb-border-subtle)] overflow-y-auto p-0"
                            >
                              {[...balls].reverse().map((ball) => (
                                <li
                                  key={ball.seq}
                                  className="grid grid-cols-[40px_48px_minmax(0,1fr)_auto] items-start gap-2.5 py-2.5 text-xs"
                                >
                                  <span className="tabular-nums font-semibold text-[var(--kb-text-muted)]">
                                    {ball.over}
                                  </span>
                                  <span
                                    className={`inline-flex min-w-[36px] justify-center rounded-md px-1.5 py-0.5 text-[11px] font-bold ${
                                      ball.delivery.wicket
                                        ? 'bg-[var(--kb-danger-bg)] text-[var(--kb-danger)]'
                                        : 'bg-[var(--kb-surface-subtle)] text-[var(--kb-text-secondary)]'
                                    }`}
                                  >
                                    {deliveryText(ball)}
                                  </span>
                                  <span className="leading-relaxed text-[var(--kb-text-secondary)]">
                                    {ball.commentary ??
                                      (ball.delivery.wicket
                                        ? `${ball.delivery.batter ?? 'Batter'} out (${ball.delivery.wicket.kind})`
                                        : ball.delivery.kind === 'ball'
                                          ? `${ball.delivery.batter ?? 'Batter'} · ${ball.delivery.batterRuns} run${ball.delivery.batterRuns === 1 ? '' : 's'}`
                                          : `${ball.delivery.kind} · ${ball.delivery.runs} run${ball.delivery.runs === 1 ? '' : 's'}`)}
                                    {ball.commentarySource === 'fallback'
                                      ? ' · fallback'
                                      : !ball.commentary
                                        ? ' · commentary pending'
                                        : ''}
                                  </span>
                                  <small className="tabular-nums text-[var(--kb-text-muted)]">
                                    #{ball.seq}
                                  </small>
                                </li>
                              ))}
                            </ol>
                          </>
                        )}
                      </Card>
                    </>
                  )}
                </section>

                {/* Right Sidebar: Fan Chat / Ask the Match / AI Updates */}
                <aside className="lg:sticky lg:top-[116px]">
                  <AiMatchPanel user={user} event={aiEvent} matchId={matchId} />
                </aside>
              </div>

              {/* Predictions & Leaderboard */}
              <div className="mt-4">
                <PredictionsPanel
                  user={user}
                  event={predictionEvent}
                  matchId={matchId}
                  available={match.source !== 'EXTERNAL'}
                  unavailableReason="SportScore has no validated delivery sequence for this fixture, so over totals cannot be settled safely."
                  externalMatch={
                    match.source === 'EXTERNAL'
                      ? {
                          format: match.format,
                          scheduledAt: match.scheduledAt ?? null,
                          homeName: match.teams.home.name,
                          awayName: match.teams.away.name,
                        }
                      : null
                  }
                />
              </div>

              <footer className="mt-6 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--kb-border)] pt-4 text-xs text-[var(--kb-text-muted)]">
                <strong className="tracking-wider text-[var(--kb-text-secondary)]">
                  KRIKBUZZ LIVE
                </strong>
                <span className="tabular-nums">
                  Seq {match.sequence} · scores from the match server
                </span>
              </footer>
            </>
          )
        )}
      </main>
    </div>
  )
}
