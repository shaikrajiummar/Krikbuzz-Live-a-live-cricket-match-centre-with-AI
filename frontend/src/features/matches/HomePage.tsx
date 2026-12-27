import { useEffect, useState } from 'react'
import { ArrowRight, Calendar, Radio } from 'lucide-react'
import { Link } from 'react-router-dom'
import { api } from '../../api'
import { useAuth } from '../../auth'
import { Navbar } from '../../components/layout/Navbar'
import { Alert, Badge, Skeleton } from '../../components/ui'
import type { MatchSummary } from '../../types'

type Category = 'Live' | 'Upcoming' | 'Completed'

function shortCode(name: string, code?: string) {
  return (
    code ??
    name
      .split(/\s+/)
      .map((part) => part[0])
      .join('')
      .slice(0, 3)
      .toUpperCase()
  )
}

function cardScore(match: MatchSummary, home: boolean) {
  if (match.source === 'EXTERNAL') {
    return (home ? match.score.imported?.home : match.score.imported?.away) || 'Score unavailable'
  }
  const code = home ? (match.teams.home.code ?? 'IND') : (match.teams.away.code ?? 'AUS')
  return match.score.battingTeam === code ? `${match.score.runs}/${match.score.wickets}` : '—'
}

export default function HomePage() {
  const { user, logout } = useAuth()
  const [matches, setMatches] = useState<MatchSummary[]>([])
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [tab, setTab] = useState<Category>('Live')

  useEffect(() => {
    let active = true
    const load = async () => {
      try {
        const data = await api.get<{ matches: MatchSummary[] }>('/matches')
        if (active) {
          setMatches(data.matches)
          setError('')
        }
      } catch (e) {
        if (active) setError(e instanceof Error ? e.message : 'Matches could not be loaded')
      } finally {
        if (active) setLoading(false)
      }
    }
    void load()
    const timer = setInterval(() => void load(), 30_000)
    return () => {
      active = false
      clearInterval(timer)
    }
  }, [])

  const allMatches = matches.filter((match) => match.id !== 'demo')
  const counts: Record<Category, number> = {
    Live: allMatches.filter((m) => m.status === 'LIVE').length,
    Upcoming: allMatches.filter((m) => m.status === 'SCHEDULED').length,
    Completed: allMatches.filter((m) => m.status === 'COMPLETED').length,
  }
  const visible = allMatches.filter((match) =>
    tab === 'Live'
      ? match.status === 'LIVE'
      : tab === 'Completed'
        ? match.status === 'COMPLETED'
        : match.status === 'SCHEDULED',
  )
  const hasProvider = visible.some((match) => match.source === 'EXTERNAL')

  return (
    <div className="min-h-screen bg-[var(--kb-bg)]">
      <Navbar user={user} onLogout={logout} showMatchesLink />

      <main className="mx-auto max-w-[1280px] px-4 py-6 sm:px-6 sm:py-8">
        <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-[var(--kb-brand-700)]">
              Match Centre
            </p>
            <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-[var(--kb-text)] sm:text-3xl">
              Matches
            </h1>
          </div>

          <nav
            className="inline-flex w-full overflow-x-auto rounded-xl border border-[var(--kb-border)] bg-[var(--kb-surface)] p-1 sm:w-auto"
            aria-label="Match categories"
          >
            {(['Live', 'Upcoming', 'Completed'] as const).map((item) => {
              const selected = tab === item
              return (
                <button
                  key={item}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => setTab(item)}
                  className={`inline-flex h-9 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg px-3.5 text-sm font-semibold whitespace-nowrap transition sm:flex-initial ${
                    selected
                      ? 'bg-[var(--kb-brand-700)] text-white shadow-xs dark:text-[#052014]'
                      : 'text-[var(--kb-text-secondary)] hover:bg-[var(--kb-surface-subtle)]'
                  }`}
                >
                  {item === 'Live' && counts.Live > 0 && (
                    <span
                      className={`h-2 w-2 rounded-full ${
                        selected ? 'bg-[var(--kb-accent)]' : 'bg-[var(--kb-live-dot)]'
                      }`}
                    />
                  )}
                  {item}
                  <span
                    className={`tabular-nums text-xs ${
                      selected ? 'opacity-85' : 'text-[var(--kb-text-muted)]'
                    }`}
                  >
                    ({counts[item]})
                  </span>
                </button>
              )
            })}
          </nav>
        </div>

        {loading ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" role="status" aria-label="Loading matches">
            {[1, 2, 3].map((i) => (
              <div
                key={i}
                className="rounded-2xl border border-[var(--kb-border)] bg-[var(--kb-surface)] p-5"
              >
                <div className="flex items-center justify-between">
                  <Skeleton className="h-5 w-20" />
                  <Skeleton className="h-5 w-16 rounded-full" />
                </div>
                <div className="mt-5 grid gap-3">
                  <Skeleton className="h-6 w-full" />
                  <Skeleton className="h-6 w-4/5" />
                </div>
                <Skeleton className="mt-5 h-4 w-1/2" />
              </div>
            ))}
            <span className="visually-hidden">Loading matches…</span>
          </div>
        ) : error ? (
          <Alert>{error}</Alert>
        ) : visible.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[var(--kb-border)] bg-[var(--kb-surface)] px-6 py-14 text-center">
            <div className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-[var(--kb-surface-subtle)] text-[var(--kb-text-muted)]">
              {tab === 'Live' ? <Radio size={22} /> : <Calendar size={22} />}
            </div>
            <h2 className="mt-4 text-base font-bold text-[var(--kb-text)]">
              No {tab.toLowerCase()} matches right now
            </h2>
            <p className="mt-1 text-sm text-[var(--kb-text-muted)]">
              Check another tab or come back shortly for updated fixtures.
            </p>
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {visible.map((match) => {
              const external = match.source === 'EXTERNAL'
              const competition = match.score.imported?.competition ?? match.format
              const statusText = match.score.imported?.statusText ?? match.status
              const isLive = match.status === 'LIVE'
              const timestamp = match.scheduledAt
                ? new Date(match.scheduledAt).toLocaleString()
                : match.lastSyncedAt
                  ? `Updated ${new Date(match.lastSyncedAt).toLocaleTimeString()}`
                  : external
                    ? 'Awaiting provider update'
                    : `Cycle ${match.score.cycle} · ${match.score.overs} ov`

              return (
                <Link
                  key={match.id}
                  to={`/matches/${match.id}`}
                  aria-label={`${match.teams.home.name} versus ${match.teams.away.name}, ${statusText}, open match centre`}
                  className="group flex flex-col justify-between rounded-2xl border border-[var(--kb-border)] bg-[var(--kb-surface)] p-5 shadow-[var(--kb-shadow-xs)] transition-all hover:-translate-y-0.5 hover:border-[var(--kb-brand-500)]/50 hover:shadow-[var(--kb-shadow-sm)]"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-xs font-semibold text-[var(--kb-text-muted)]">
                        <strong className="mr-1.5 font-bold text-[var(--kb-text-secondary)]">
                          {match.format}
                        </strong>
                        {competition !== match.format ? competition : ''}
                      </span>
                      <Badge tone={isLive ? 'live' : match.stale ? 'warn' : 'neutral'}>
                        {isLive && <span className="kb-live-dot h-1.5 w-1.5 shadow-none" />}
                        {statusText}
                        {match.stale ? ' · stale' : ''}
                      </Badge>
                    </div>

                    <div className="mt-4 grid gap-3">
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex min-w-0 items-center gap-2.5">
                          <span className="grid h-8 w-10 shrink-0 place-items-center rounded-lg bg-[var(--kb-surface-subtle)] text-[11px] font-extrabold tracking-wide text-[var(--kb-brand-700)]">
                            {shortCode(match.teams.home.name, match.teams.home.code)}
                          </span>
                          <span className="truncate text-sm font-semibold text-[var(--kb-text)]">
                            {match.teams.home.name}
                          </span>
                        </div>
                        <b className="tabular-nums shrink-0 text-base font-extrabold text-[var(--kb-text)]">
                          {cardScore(match, true)}
                        </b>
                      </div>

                      <div className="flex items-center justify-between gap-3">
                        <div className="flex min-w-0 items-center gap-2.5">
                          <span className="grid h-8 w-10 shrink-0 place-items-center rounded-lg bg-[var(--kb-surface-subtle)] text-[11px] font-extrabold tracking-wide text-[var(--kb-brand-700)]">
                            {shortCode(match.teams.away.name, match.teams.away.code)}
                          </span>
                          <span className="truncate text-sm font-semibold text-[var(--kb-text)]">
                            {match.teams.away.name}
                          </span>
                        </div>
                        <b className="tabular-nums shrink-0 text-base font-extrabold text-[var(--kb-text)]">
                          {cardScore(match, false)}
                        </b>
                      </div>
                    </div>
                  </div>

                  <div className="mt-5 flex items-center justify-between gap-2 border-t border-[var(--kb-border-subtle)] pt-3.5 text-xs">
                    <span className="truncate text-[var(--kb-text-muted)]">{timestamp}</span>
                    <span className="inline-flex shrink-0 items-center gap-1 font-bold text-[var(--kb-brand-700)] transition-transform group-hover:translate-x-0.5">
                      Match centre
                      <ArrowRight size={14} />
                    </span>
                  </div>
                </Link>
              )
            })}
          </div>
        )}

        {hasProvider && (
          <p className="mt-6 text-right text-xs text-[var(--kb-text-muted)]">
            <a
              href="https://sportscore.com/developers/cricket-api/"
              target="_blank"
              rel="noreferrer"
              className="underline underline-offset-2 transition hover:text-[var(--kb-brand-700)]"
            >
              Powered by SportScore
            </a>
          </p>
        )}
      </main>
    </div>
  )
}

