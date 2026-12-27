import { useCallback, useEffect, useState } from 'react'
import {
  Activity,
  CircleDot,
  LayoutDashboard,
  MessageSquare,
  Radio,
  RefreshCw,
  Settings,
  Users,
} from 'lucide-react'
import { Link, useLocation, useParams } from 'react-router-dom'
import { api } from './api'
import { ThemeToggle } from './components/layout/Navbar'
import { Alert, Badge, Button, Card, CardHeader } from './components/ui'

type ProviderHealth = {
  name: string
  model: string
  configured: boolean
  available: boolean
  cooldownSeconds: number
  taskCooldownSeconds: Record<string, number>
  requestsToday: number
  requestLimit: number | null
  backgroundRequestsToday: number
  backgroundRequestLimit: number | null
  estimatedTokensPerMinute: number
  lastFailure: string | null
  lastSuccessfulAt: string | null
}

type Overview = {
  activeMatches: number
  completedMatches: number
  users: number
  predictions: number
  chatMessages: number
  connectedClients: number
  simulator: { running: boolean; demoStatus: string; sequence: number }
  ai: {
    configured: boolean
    model: string
    primaryProvider: string
    fallbackProvider: string | null
    fallbackEnabled: boolean
    lastSuccessfulAt: string | null
    providers: ProviderHealth[]
    pendingCommentary: number
    fallbackCommentary: number
    pendingSummaries: number
    fallbackSummaries: number
  }
  recentErrors: Array<{ timestamp: string; event: string; errorCode: string }>
  database: string
}

type MatchRow = {
  id: string
  format: string
  status: string
  sequence: number
  teams: unknown
  source?: 'SIMULATED' | 'EXTERNAL'
  lastSyncedAt?: string | null
}

type UserRow = {
  id: string
  name: string
  email: string
  role: 'FAN' | 'ADMIN'
  createdAt: string
  _count: { predictions: number; chatMessages: number }
}

type ChatRow = {
  id: string
  matchId: string
  name: string
  email: string
  text: string
  status: string
  createdAt: string
}

const nav = [
  ['/admin', 'Overview', LayoutDashboard],
  ['/admin/matches', 'Matches', Radio],
  ['/admin/users', 'Users', Users],
  ['/admin/moderation', 'Chat moderation', MessageSquare],
  ['/admin/system', 'System health', Settings],
] as const

export default function AdminDashboard({
  currentUserId,
  currentUserName,
  onLogout,
}: {
  currentUserId?: string
  currentUserName?: string
  onLogout?: () => void
} = {}) {
  const { pathname } = useLocation()
  const { id } = useParams()
  const [overview, setOverview] = useState<Overview | null>(null)
  const [matches, setMatches] = useState<MatchRow[]>([])
  const [users, setUsers] = useState<UserRow[]>([])
  const [messages, setMessages] = useState<ChatRow[]>([])
  const [search, setSearch] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')

  const refresh = useCallback(async () => {
    setError('')
    try {
      const data = await api.get<Overview>('/admin/overview')
      setOverview(data)
      if (pathname === '/admin' || pathname.includes('/matches')) {
        setMatches((await api.get<{ matches: MatchRow[] }>('/admin/matches')).matches)
      }
      if (pathname.includes('/users')) {
        setUsers(
          (await api.get<{ users: UserRow[] }>(`/admin/users?search=${encodeURIComponent(search)}`))
            .users,
        )
      }
      if (pathname.includes('/moderation')) {
        setMessages((await api.get<{ messages: ChatRow[] }>('/admin/moderation')).messages)
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Admin data could not be loaded')
    }
  }, [pathname, search])

  useEffect(() => {
    void refresh()
  }, [refresh])

  async function action(task: () => Promise<unknown>, success: string) {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await task()
      setNotice(success)
      await refresh()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Operation failed')
    } finally {
      setBusy(false)
    }
  }

  const isMatchDetail = /^\/admin\/matches\/[^/]+$/.test(pathname)
  const pageTitle = isMatchDetail
    ? 'Match operations'
    : (nav.find(([to]) => to === pathname)?.[1] ?? 'Operations')

  return (
    <div className="min-h-screen bg-[var(--kb-bg)] lg:grid lg:grid-cols-[248px_minmax(0,1fr)]">
      {/* Sidebar (desktop) / Top Bar (mobile) */}
      <aside className="border-b border-white/10 bg-[var(--kb-header-bg)] text-[var(--kb-header-fg)] lg:sticky lg:top-0 lg:flex lg:h-screen lg:flex-col lg:border-b-0 lg:border-r">
        <div className="flex items-center justify-between px-4 py-3.5 lg:px-5 lg:py-5">
          <Link to="/admin" className="inline-flex items-center gap-2 text-lg font-extrabold tracking-tight text-white">
            <span className="grid h-8 w-8 place-items-center rounded-xl bg-white/15 text-[var(--kb-accent)]">
              <CircleDot size={18} />
            </span>
            <span>
              krik<span className="text-[var(--kb-accent)]">buzz</span>
            </span>
            <span className="ml-1 rounded-md bg-white/10 px-1.5 py-0.5 text-[10px] font-bold tracking-wider text-white/85">
              OPERATIONS
            </span>
          </Link>
          <div className="lg:hidden">
            <ThemeToggle />
          </div>
        </div>

        <nav
          aria-label="Admin navigation"
          className="flex gap-1 overflow-x-auto px-3 pb-3 lg:flex-1 lg:flex-col lg:px-3 lg:py-2"
        >
          {nav.map(([to, label, Icon]) => {
            const active = pathname === to
            return (
              <Link
                key={to}
                to={to}
                className={`inline-flex shrink-0 items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm font-semibold whitespace-nowrap transition ${
                  active
                    ? 'bg-white/15 text-white'
                    : 'text-white/75 hover:bg-white/10 hover:text-white'
                }`}
              >
                <Icon size={17} />
                {label}
              </Link>
            )
          })}
        </nav>

        <div className="hidden items-center justify-between border-t border-white/10 px-5 py-4 lg:flex">
          <Link to="/" className="text-xs font-semibold text-white/80 hover:text-white">
            ← View fan site
          </Link>
          <ThemeToggle />
        </div>
      </aside>

      {/* Main Content */}
      <main className="mx-auto w-full max-w-[1280px] px-4 py-5 sm:px-6 sm:py-7">
        <header className="mb-6 flex flex-col gap-4 border-b border-[var(--kb-border)] pb-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-[var(--kb-brand-700)]">
              KRIKBUZZ LIVE / OPERATIONS
            </p>
            <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-[var(--kb-text)] sm:text-3xl">
              {pageTitle}
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="mr-1 text-sm font-medium text-[var(--kb-text-secondary)]">
              {currentUserName ?? 'Administrator'}
            </span>
            {onLogout && (
              <Button variant="secondary" size="sm" onClick={onLogout}>
                Sign out
              </Button>
            )}
            <Button variant="primary" size="sm" disabled={busy} onClick={() => void refresh()}>
              <RefreshCw size={14} className={busy ? 'animate-spin' : ''} />
              Refresh data
            </Button>
          </div>
        </header>

        {error && <Alert className="mb-4">{error}</Alert>}
        {notice && (
          <Alert tone="info" role="status" className="mb-4">
            {notice}
          </Alert>
        )}

        <div className="space-y-5">
          {pathname === '/admin' && (
            <>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                {[
                  ['Active matches', overview?.activeMatches],
                  ['Completed matches', overview?.completedMatches],
                  ['Registered users', overview?.users],
                  ['Predictions', overview?.predictions],
                  ['Approved chat', overview?.chatMessages],
                  ['WebSocket clients', overview?.connectedClients],
                ].map(([label, value]) => (
                  <Card key={String(label)} className="p-4">
                    <span className="block text-xs font-medium text-[var(--kb-text-muted)]">
                      {label}
                    </span>
                    <b className="tabular-nums mt-1.5 block text-2xl font-extrabold text-[var(--kb-text)]">
                      {value ?? '—'}
                    </b>
                  </Card>
                ))}
              </div>

              <Card>
                <CardHeader overline="LIVE OPERATIONS" title="Service status" />
                <div className="grid gap-3 md:grid-cols-3">
                  <div className="rounded-xl border border-[var(--kb-border-subtle)] bg-[var(--kb-surface-muted)] p-4">
                    <div className="flex items-center justify-between gap-2">
                      <b className="text-sm text-[var(--kb-text)]">Demo simulator</b>
                      <Badge tone={overview?.simulator.running ? 'live' : 'danger'}>
                        {overview?.simulator.running ? 'Running' : 'Stopped'}
                      </Badge>
                    </div>
                    <p className="mt-1.5 text-xs text-[var(--kb-text-secondary)]">
                      {overview?.simulator.demoStatus ?? 'Loading'} · seq{' '}
                      {overview?.simulator.sequence ?? '—'}
                    </p>
                    <small className="mt-1 block text-[11px] text-[var(--kb-text-muted)]">
                      Demo continues independently of admin actions.
                    </small>
                  </div>

                  <div className="rounded-xl border border-[var(--kb-border-subtle)] bg-[var(--kb-surface-muted)] p-4">
                    <div className="flex items-center justify-between gap-2">
                      <b className="text-sm text-[var(--kb-text)]">Database</b>
                      <Badge tone={overview?.database === 'connected' ? 'live' : 'danger'}>
                        {overview?.database ?? 'Checking'}
                      </Badge>
                    </div>
                  </div>

                  <div className="rounded-xl border border-[var(--kb-border-subtle)] bg-[var(--kb-surface-muted)] p-4">
                    <div className="flex items-center justify-between gap-2">
                      <b className="text-sm text-[var(--kb-text)]">AI providers</b>
                      <Badge
                        tone={
                          overview?.ai.providers?.some((p) => p.configured && p.available)
                            ? 'live'
                            : 'warn'
                        }
                      >
                        {overview?.ai.providers?.some((p) => p.configured && p.available)
                          ? 'Available'
                          : 'Unavailable'}
                      </Badge>
                    </div>
                    <p className="mt-1.5 text-xs text-[var(--kb-text-secondary)]">
                      {overview?.ai.primaryProvider ?? 'Loading'} primary
                      {overview?.ai.fallbackProvider
                        ? ` · ${overview.ai.fallbackProvider} fallback`
                        : ''}
                    </p>
                    <small className="mt-1 block text-[11px] text-[var(--kb-text-muted)]">
                      {overview?.ai.providers
                        ?.filter((p) => p.configured)
                        .map((p) => p.model)
                        .join(' · ') || 'No provider configured'}
                    </small>
                  </div>
                </div>
              </Card>

              <Card>
                <CardHeader
                  overline="MATCH CONTROL"
                  title="Current matches"
                  action={
                    <Link
                      to="/admin/matches"
                      className="text-xs font-bold text-[var(--kb-brand-700)] hover:underline"
                    >
                      Manage matches →
                    </Link>
                  }
                />
                <MatchTable
                  matches={matches}
                  load={async () =>
                    setMatches((await api.get<{ matches: MatchRow[] }>('/admin/matches')).matches)
                  }
                />
              </Card>
            </>
          )}

          {(pathname === '/admin' || pathname === '/admin/system') && <SportScoreMonitor />}

          {pathname === '/admin/matches' && (
            <>
              <Card>
                <CardHeader overline="CONFIGURATION" title="Create a simulated T20 match" />
                <p className="mb-4 text-xs leading-relaxed text-[var(--kb-text-muted)]">
                  Uses the existing India and Australia player configuration and scoring engine.
                  Innings are 20 overs. The protected demo match cannot be replaced.
                </p>
                <form
                  className="grid gap-3 sm:grid-cols-4 sm:items-end"
                  onSubmit={(event) => {
                    event.preventDefault()
                    const data = new FormData(event.currentTarget)
                    void action(
                      () =>
                        api.post('/admin/matches', {
                          id: String(data.get('id')).trim(),
                          homeName: String(data.get('homeName')).trim(),
                          awayName: String(data.get('awayName')).trim(),
                        }),
                      'Match created',
                    )
                  }}
                >
                  <label className="grid gap-1 text-xs font-semibold text-[var(--kb-text-secondary)]">
                    Match ID
                    <input
                      name="id"
                      required
                      pattern="[A-Za-z0-9_-]+"
                      maxLength={80}
                      placeholder="india-australia-2"
                      className="h-10 rounded-xl border border-[var(--kb-border)] bg-[var(--kb-surface-muted)] px-3 text-sm font-normal text-[var(--kb-text)]"
                    />
                  </label>
                  <label className="grid gap-1 text-xs font-semibold text-[var(--kb-text-secondary)]">
                    Home team
                    <input
                      name="homeName"
                      required
                      maxLength={80}
                      defaultValue="India"
                      className="h-10 rounded-xl border border-[var(--kb-border)] bg-[var(--kb-surface-muted)] px-3 text-sm font-normal text-[var(--kb-text)]"
                    />
                  </label>
                  <label className="grid gap-1 text-xs font-semibold text-[var(--kb-text-secondary)]">
                    Away team
                    <input
                      name="awayName"
                      required
                      maxLength={80}
                      defaultValue="Australia"
                      className="h-10 rounded-xl border border-[var(--kb-border)] bg-[var(--kb-surface-muted)] px-3 text-sm font-normal text-[var(--kb-text)]"
                    />
                  </label>
                  <Button type="submit" disabled={busy}>
                    Create T20 match
                  </Button>
                </form>
              </Card>

              <Card>
                <CardHeader overline="ALL MATCHES" title="Match management" />
                <MatchTable
                  matches={matches}
                  load={async () =>
                    setMatches((await api.get<{ matches: MatchRow[] }>('/admin/matches')).matches)
                  }
                />
              </Card>
            </>
          )}

          {isMatchDetail && id && <MatchOperations id={id} busy={busy} action={action} />}

          {pathname === '/admin/users' && (
            <Card>
              <CardHeader
                overline="ACCOUNT ACCESS"
                title="Registered users"
                action={
                  <input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search name or email"
                    aria-label="Search users"
                    className="h-9 w-56 rounded-xl border border-[var(--kb-border)] bg-[var(--kb-surface-muted)] px-3 text-xs text-[var(--kb-text)] placeholder:text-[var(--kb-text-muted)]"
                  />
                }
              />
              <div className="overflow-x-auto">
                <table className="w-full min-w-[680px] border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-[var(--kb-border)] text-left text-[11px] font-bold text-[var(--kb-text-muted)]">
                      <th className="py-2.5 pr-3">Name</th>
                      <th className="py-2.5 pr-3">Email</th>
                      <th className="py-2.5 pr-3">Role</th>
                      <th className="py-2.5 pr-3">Account</th>
                      <th className="py-2.5 pr-3 text-right">Predictions</th>
                      <th className="py-2.5 pr-3 text-right">Chat</th>
                      <th className="py-2.5 pr-3">Joined</th>
                      <th className="py-2.5">Access</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--kb-border-subtle)]">
                    {users.map((user) => (
                      <tr key={user.id}>
                        <td className="py-2.5 pr-3 font-semibold text-[var(--kb-text)]">
                          {user.name}
                        </td>
                        <td className="py-2.5 pr-3 text-[var(--kb-text-secondary)]">
                          {user.email}
                        </td>
                        <td className="py-2.5 pr-3">
                          <Badge tone={user.role === 'ADMIN' ? 'info' : 'neutral'}>
                            {user.role}
                          </Badge>
                        </td>
                        <td className="py-2.5 pr-3 text-[var(--kb-text-muted)]">Registered</td>
                        <td className="tabular-nums py-2.5 pr-3 text-right">
                          {user._count.predictions}
                        </td>
                        <td className="tabular-nums py-2.5 pr-3 text-right">
                          {user._count.chatMessages}
                        </td>
                        <td className="py-2.5 pr-3 text-[var(--kb-text-muted)]">
                          {new Date(user.createdAt).toLocaleDateString()}
                        </td>
                        <td className="py-2.5">
                          <select
                            disabled={user.id === currentUserId}
                            value={user.role}
                            aria-label={`Role for ${user.name}`}
                            onChange={(e) =>
                              void action(
                                () =>
                                  api.patch(`/admin/users/${user.id}/role`, {
                                    role: e.target.value,
                                  }),
                                'User role updated',
                              )
                            }
                            className="h-8 rounded-lg border border-[var(--kb-border)] bg-[var(--kb-surface-muted)] px-2 text-xs text-[var(--kb-text)] disabled:opacity-50"
                          >
                            <option value="FAN">Fan</option>
                            <option value="ADMIN">Admin</option>
                          </select>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {!users.length && (
                  <p className="py-6 text-center text-xs text-[var(--kb-text-muted)]">
                    No matching users.
                  </p>
                )}
              </div>
            </Card>
          )}

          {pathname === '/admin/moderation' && (
            <Card>
              <CardHeader overline="FAN CHAT" title="Approved messages" />
              <p className="mb-4 text-xs leading-relaxed text-[var(--kb-text-muted)]">
                Only messages that passed Gemini moderation are persisted. When moderation is
                unavailable, chat submissions fail closed and are not stored.
              </p>
              <div className="space-y-3">
                {messages.map((message) => (
                  <article
                    key={message.id}
                    className="flex flex-col gap-2 rounded-xl border border-[var(--kb-border-subtle)] bg-[var(--kb-surface-muted)] p-4 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-baseline gap-2 text-xs">
                        <strong className="text-[var(--kb-text)]">{message.name}</strong>
                        <span className="text-[var(--kb-text-muted)]">
                          {message.email} · match {message.matchId} ·{' '}
                          {new Date(message.createdAt).toLocaleString()}
                        </span>
                      </div>
                      <p className="mt-1 break-words text-sm text-[var(--kb-text-secondary)]">
                        {message.text}
                      </p>
                    </div>
                    <Button
                      variant="danger"
                      size="sm"
                      disabled={busy}
                      onClick={() =>
                        void action(
                          () => api.delete(`/admin/moderation/${message.id}`),
                          'Message removed',
                        )
                      }
                    >
                      Remove approved message
                    </Button>
                  </article>
                ))}
                {!messages.length && (
                  <p className="py-6 text-center text-xs text-[var(--kb-text-muted)]">
                    No persisted chat messages.
                  </p>
                )}
              </div>
            </Card>
          )}

          {pathname === '/admin/system' && (
            <>
              <Card>
                <CardHeader overline="TELEMETRY" title="System health" />
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {[
                    ['Database', overview?.database ?? 'Checking'],
                    ['WebSocket connections', String(overview?.connectedClients ?? '—')],
                    ['Demo simulator', overview?.simulator.running ? 'Running' : 'Unavailable'],
                    ['Primary AI provider', overview?.ai.primaryProvider ?? 'Loading'],
                    [
                      'Fallback provider',
                      overview?.ai.fallbackEnabled
                        ? (overview?.ai.fallbackProvider ?? 'Not configured')
                        : 'Disabled',
                    ],
                    [
                      'Last successful AI request',
                      overview?.ai.lastSuccessfulAt
                        ? new Date(overview.ai.lastSuccessfulAt).toLocaleString()
                        : 'None yet',
                    ],
                    ...(overview?.ai.providers ?? []).map((provider) => [
                      `${provider.name} · ${provider.model}`,
                      provider.configured
                        ? `${provider.available ? 'Available' : `Cooling down · ${provider.cooldownSeconds}s`} · ${provider.requestsToday}/${provider.requestLimit ?? '—'} requests today · ${provider.backgroundRequestsToday}/${provider.backgroundRequestLimit ?? '—'} background · ~${provider.estimatedTokensPerMinute} tokens/min · background cooldown ${provider.taskCooldownSeconds.commentary ?? 0}s`
                        : 'Not configured',
                    ]),
                    ['Pending commentary', String(overview?.ai.pendingCommentary ?? '—')],
                    ['Fallback commentary', String(overview?.ai.fallbackCommentary ?? '—')],
                    ['Pending summaries', String(overview?.ai.pendingSummaries ?? '—')],
                    ['Fallback summaries', String(overview?.ai.fallbackSummaries ?? '—')],
                  ].map(([name, value]) => (
                    <div
                      key={name}
                      className="rounded-xl border border-[var(--kb-border-subtle)] bg-[var(--kb-surface-muted)] p-3.5"
                    >
                      <div className="flex items-center gap-2 text-xs font-bold text-[var(--kb-text)]">
                        <Activity size={14} className="text-[var(--kb-brand-700)]" />
                        {name}
                      </div>
                      <p className="mt-1 text-xs leading-relaxed text-[var(--kb-text-secondary)]">
                        {value}
                      </p>
                    </div>
                  ))}
                </div>
                <p className="mt-4 text-xs text-[var(--kb-text-muted)]">
                  Provider keys are never shown. Availability reflects configuration and local
                  cooldown state; provider access is confirmed only by a successful request.
                </p>
              </Card>

              <Card>
                <CardHeader overline="PROCESS MEMORY · LAST 20" title="Recent service errors" />
                {overview?.recentErrors.length ? (
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-[var(--kb-border)] text-left text-[11px] font-bold text-[var(--kb-text-muted)]">
                          <th className="py-2 pr-3">Time</th>
                          <th className="py-2 pr-3">Service</th>
                          <th className="py-2">Code</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--kb-border-subtle)]">
                        {overview.recentErrors.map((item, index) => (
                          <tr key={`${item.timestamp}-${index}`}>
                            <td className="py-2 pr-3 text-[var(--kb-text-secondary)]">
                              {new Date(item.timestamp).toLocaleString()}
                            </td>
                            <td className="py-2 pr-3 font-medium text-[var(--kb-text)]">
                              {item.event}
                            </td>
                            <td className="py-2 font-mono text-[var(--kb-danger)]">
                              {item.errorCode}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="py-4 text-xs text-[var(--kb-text-muted)]">
                    No service errors recorded in this process.
                  </p>
                )}
              </Card>
            </>
          )}
        </div>
      </main>
    </div>
  )
}

function MatchTable({ matches, load }: { matches: MatchRow[]; load: () => Promise<void> }) {
  const [error, setError] = useState('')

  async function simulate(id: string) {
    setError('')
    try {
      await api.post(`/matches/${id}/simulate`, {})
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Simulation failed')
    }
  }

  return (
    <div className="overflow-x-auto">
      {error && <Alert className="mb-3 text-xs">{error}</Alert>}
      <table className="w-full min-w-[520px] border-collapse text-xs">
        <thead>
          <tr className="border-b border-[var(--kb-border)] text-left text-[11px] font-bold text-[var(--kb-text-muted)]">
            <th className="py-2 pr-3">Match</th>
            <th className="py-2 pr-3">Format</th>
            <th className="py-2 pr-3">Status</th>
            <th className="py-2 pr-3 text-right">Seq</th>
            <th className="py-2">Operations</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-[var(--kb-border-subtle)]">
          {matches.map((match) => (
            <tr key={match.id}>
              <td className="py-2.5 pr-3 font-semibold text-[var(--kb-text)]">{match.id}</td>
              <td className="py-2.5 pr-3 text-[var(--kb-text-secondary)]">{match.format}</td>
              <td className="py-2.5 pr-3">
                <Badge tone={match.status === 'LIVE' ? 'live' : 'neutral'}>{match.status}</Badge>
              </td>
              <td className="tabular-nums py-2.5 pr-3 text-right text-[var(--kb-text-secondary)]">
                {match.sequence}
              </td>
              <td className="py-2.5">
                {match.source === 'EXTERNAL' ? (
                  <span className="text-[var(--kb-text-muted)]">Provider managed</span>
                ) : (
                  <div className="flex items-center gap-3">
                    <Link
                      to={`/admin/matches/${match.id}`}
                      className="font-bold text-[var(--kb-brand-700)] hover:underline"
                    >
                      Open controls
                    </Link>
                    {match.id !== 'demo' && (
                      <Button variant="secondary" size="sm" onClick={() => void simulate(match.id)}>
                        Simulate ball
                      </Button>
                    )}
                  </div>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {!matches.length && (
        <p className="py-6 text-center text-xs text-[var(--kb-text-muted)]">No matches found.</p>
      )}
    </div>
  )
}

function MatchOperations({
  id,
  busy,
  action,
}: {
  id: string
  busy: boolean
  action: (task: () => Promise<unknown>, success: string) => Promise<void>
}) {
  const [kind, setKind] = useState('ball')
  const [runs, setRuns] = useState(0)
  const [extra, setExtra] = useState(0)
  const [wicket, setWicket] = useState('')
  const [data, setData] = useState<{
    balls: Array<{ seq: number; over: string; delivery: Record<string, unknown> }>
  } | null>(null)
  const [error, setError] = useState('')
  const [matchSource, setMatchSource] = useState<'SIMULATED' | 'EXTERNAL' | null>(null)

  useEffect(() => {
    let live = true
    void api
      .get<{ balls: Array<{ seq: number; over: string; delivery: Record<string, unknown> }> }>(
        `/matches/${id}/balls?since=0`,
      )
      .then((result) => {
        if (live) setData(result)
      })
      .catch((e) => {
        if (live) setError(e instanceof Error ? e.message : 'Delivery history unavailable')
      })
    return () => {
      live = false
    }
  }, [id])

  useEffect(() => {
    void api
      .get<{ match: MatchRow }>(`/matches/${id}`)
      .then((result) => setMatchSource(result.match.source ?? 'SIMULATED'))
      .catch(() => setMatchSource(null))
  }, [id])

  function changeKind(value: string) {
    setKind(value)
    setWicket('')
    if (['wide', 'bye', 'legBye'].includes(value)) setRuns(0)
    if (['bye', 'legBye'].includes(value)) setExtra(1)
  }

  const wicketKinds =
    kind === 'ball'
      ? ['bowled', 'caught', 'lbw', 'stumped', 'runOut', 'hitWicket']
      : kind === 'wide'
        ? ['runOut', 'stumped']
        : ['runOut']

  return (
    <Card>
      <CardHeader
        overline={id}
        title={matchSource === 'EXTERNAL' ? 'External match monitoring' : 'Manual delivery'}
      />
      {matchSource === 'EXTERNAL' ? (
        <p className="text-sm text-[var(--kb-text-muted)]">
          This match is managed by SportScore. Score snapshots are read only; no simulator or manual
          delivery controls are available.
        </p>
      ) : id === 'demo' ? (
        <p className="text-sm text-[var(--kb-text-muted)]">
          Manual deliveries are disabled for the continuous demo match. Use a separate managed
          match.
        </p>
      ) : (
        <form
          className="grid gap-3 sm:grid-cols-5 sm:items-end"
          onSubmit={(event) => {
            event.preventDefault()
            void action(
              () =>
                api.post(`/admin/matches/${id}/deliveries`, {
                  kind,
                  batterRuns: runs,
                  extraRuns: extra,
                  ...(wicket ? { wicket: { kind: wicket } } : {}),
                }),
              'Delivery committed through the scoring engine and broadcast pipeline',
            )
          }}
        >
          <label className="grid gap-1 text-xs font-semibold text-[var(--kb-text-secondary)]">
            Delivery type
            <select
              value={kind}
              onChange={(e) => changeKind(e.target.value)}
              className="h-10 rounded-xl border border-[var(--kb-border)] bg-[var(--kb-surface-muted)] px-2.5 text-sm text-[var(--kb-text)]"
            >
              {['ball', 'wide', 'noBall', 'bye', 'legBye'].map((item) => (
                <option key={item}>{item}</option>
              ))}
            </select>
          </label>
          <label className="grid gap-1 text-xs font-semibold text-[var(--kb-text-secondary)]">
            Batter runs
            <input
              type="number"
              min="0"
              max="6"
              value={runs}
              disabled={['wide', 'bye', 'legBye'].includes(kind)}
              onChange={(e) => setRuns(Number(e.target.value))}
              className="h-10 rounded-xl border border-[var(--kb-border)] bg-[var(--kb-surface-muted)] px-3 text-sm text-[var(--kb-text)] disabled:opacity-50"
            />
          </label>
          <label className="grid gap-1 text-xs font-semibold text-[var(--kb-text-secondary)]">
            Extra runs
            <input
              type="number"
              min={['bye', 'legBye'].includes(kind) ? 1 : 0}
              max="5"
              value={extra}
              onChange={(e) => setExtra(Number(e.target.value))}
              className="h-10 rounded-xl border border-[var(--kb-border)] bg-[var(--kb-surface-muted)] px-3 text-sm text-[var(--kb-text)]"
            />
          </label>
          <label className="grid gap-1 text-xs font-semibold text-[var(--kb-text-secondary)]">
            Wicket kind
            <select
              value={wicket}
              onChange={(e) => setWicket(e.target.value)}
              className="h-10 rounded-xl border border-[var(--kb-border)] bg-[var(--kb-surface-muted)] px-2.5 text-sm text-[var(--kb-text)]"
            >
              <option value="">No wicket</option>
              {wicketKinds.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </label>
          <Button type="submit" disabled={busy}>
            Commit delivery
          </Button>
        </form>
      )}

      <h3 className="mt-6 mb-2 text-xs font-bold uppercase tracking-wide text-[var(--kb-text-muted)]">
        Delivery history
      </h3>
      {error ? (
        <Alert className="text-xs">{error}</Alert>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-xs">
            <thead>
              <tr className="border-b border-[var(--kb-border)] text-left text-[11px] font-bold text-[var(--kb-text-muted)]">
                <th className="py-2 pr-3">Seq</th>
                <th className="py-2 pr-3">Over</th>
                <th className="py-2 pr-3">Type</th>
                <th className="py-2 pr-3">Runs</th>
                <th className="py-2">Wicket</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--kb-border-subtle)]">
              {(data?.balls ?? [])
                .slice(-100)
                .reverse()
                .map((ball) => (
                  <tr key={ball.seq}>
                    <td className="tabular-nums py-2 pr-3 text-[var(--kb-text-muted)]">
                      {ball.seq}
                    </td>
                    <td className="tabular-nums py-2 pr-3 font-semibold text-[var(--kb-text)]">
                      {ball.over}
                    </td>
                    <td className="py-2 pr-3 text-[var(--kb-text-secondary)]">
                      {String(ball.delivery.kind ?? 'ball')}
                    </td>
                    <td className="tabular-nums py-2 pr-3 text-[var(--kb-text)]">
                      {String(ball.delivery.runs ?? 0)}
                    </td>
                    <td className="py-2 text-[var(--kb-text-secondary)]">
                      {ball.delivery.wicket ? 'Yes' : '—'}
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
          {data && !data.balls.length && (
            <p className="py-4 text-xs text-[var(--kb-text-muted)]">
              No deliveries stored for this match.
            </p>
          )}
        </div>
      )}
    </Card>
  )
}

function SportScoreMonitor() {
  const [status, setStatus] = useState<{
    enabled: boolean
    requestsToday: number
    dailyLimit: number
    remainingRequests: number
    lastSuccessAt: string | null
    lastAttemptAt: string | null
    lastError: string | null
    deliveryData?: string
  } | null>(null)
  const [matches, setMatches] = useState<MatchRow[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function load() {
    try {
      const [health, all] = await Promise.all([
        api.get<typeof status>('/admin/sportscore'),
        api.get<{ matches: MatchRow[] }>('/admin/matches'),
      ])
      setStatus(health)
      setMatches(all.matches.filter((row) => row.source === 'EXTERNAL'))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Provider monitor unavailable')
    }
  }

  useEffect(() => {
    void load()
  }, [])

  async function refresh() {
    setBusy(true)
    setError('')
    try {
      await api.post('/admin/sportscore/refresh', {})
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Provider refresh failed')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card>
      <CardHeader
        overline="EXTERNAL DATA"
        title="SportScore synchronization"
        action={
          <Button
            variant="secondary"
            size="sm"
            disabled={busy || !status?.enabled || status.remainingRequests < 1}
            onClick={() => void refresh()}
          >
            {busy ? 'Refreshing…' : 'Refresh provider'}
          </Button>
        }
      />
      {error && <Alert className="mb-3 text-xs">{error}</Alert>}

      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-[var(--kb-border-subtle)] bg-[var(--kb-surface-muted)] p-3.5">
          <b className="block text-xs text-[var(--kb-text-muted)]">Provider</b>
          <span className="mt-1 block text-sm font-bold text-[var(--kb-text)]">
            {status?.enabled ? 'Enabled' : 'Disabled'}
          </span>
        </div>
        <div className="rounded-xl border border-[var(--kb-border-subtle)] bg-[var(--kb-surface-muted)] p-3.5">
          <b className="block text-xs text-[var(--kb-text-muted)]">Daily request budget</b>
          <span className="mt-1 block text-xs text-[var(--kb-text-secondary)]">
            {status
              ? `${status.requestsToday} used · ${status.remainingRequests} remaining of ${status.dailyLimit}`
              : 'Loading'}
          </span>
        </div>
        <div className="rounded-xl border border-[var(--kb-border-subtle)] bg-[var(--kb-surface-muted)] p-3.5">
          <b className="block text-xs text-[var(--kb-text-muted)]">Last successful sync</b>
          <span className="mt-1 block text-xs text-[var(--kb-text-secondary)]">
            {status?.lastSuccessAt
              ? new Date(status.lastSuccessAt).toLocaleString()
              : 'No successful sync this process'}
          </span>
        </div>
        <div className="rounded-xl border border-[var(--kb-border-subtle)] bg-[var(--kb-surface-muted)] p-3.5">
          <b className="block text-xs text-[var(--kb-text-muted)]">Delivery data and predictions</b>
          <span className="mt-1 block text-xs text-[var(--kb-text-secondary)]">
            {status?.deliveryData ?? 'Checking provider coverage'}
          </span>
        </div>
      </div>

      {status?.lastError && (
        <Alert className="mb-4 text-xs">Latest provider issue: {status.lastError}</Alert>
      )}

      <div className="overflow-x-auto">
        <table className="w-full min-w-[480px] border-collapse text-xs">
          <thead>
            <tr className="border-b border-[var(--kb-border)] text-left text-[11px] font-bold text-[var(--kb-text-muted)]">
              <th className="py-2 pr-3">Imported match</th>
              <th className="py-2 pr-3">Status</th>
              <th className="py-2 pr-3">Last database sync</th>
              <th className="py-2">Control</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--kb-border-subtle)]">
            {matches.map((match) => (
              <tr key={match.id}>
                <td className="py-2 pr-3 font-semibold text-[var(--kb-text)]">{match.id}</td>
                <td className="py-2 pr-3">
                  <Badge tone={match.status === 'LIVE' ? 'live' : 'neutral'}>{match.status}</Badge>
                </td>
                <td className="py-2 pr-3 text-[var(--kb-text-secondary)]">
                  {match.lastSyncedAt ? new Date(match.lastSyncedAt).toLocaleString() : '—'}
                </td>
                <td className="py-2 text-[var(--kb-text-muted)]">Read only · provider managed</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!matches.length && (
          <p className="py-4 text-center text-xs text-[var(--kb-text-muted)]">
            No external matches imported yet.
          </p>
        )}
      </div>

      <p className="mt-4 text-right text-xs text-[var(--kb-text-muted)]">
        <a
          href="https://sportscore.com/developers/cricket-api/"
          target="_blank"
          rel="noreferrer"
          className="underline underline-offset-2 hover:text-[var(--kb-brand-700)]"
        >
          Powered by SportScore
        </a>
      </p>
    </Card>
  )
}
