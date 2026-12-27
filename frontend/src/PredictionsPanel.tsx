import { useEffect, useState } from 'react'
import { api } from './api'

type Fan = { name: string } | null
type Window = { cycle: number; innings: number; over: number; open: boolean }
type Prediction = { id: string; cycle: number; innings: number; overNumber: number; bucket: '0-5' | '6-10' | '11+'; status: 'OPEN' | 'LOCKED' | 'SETTLED' | 'VOID'; points: number; overRuns: number | null; correct: boolean | null }
type Standing = { rank: number; name: string; totalPoints: number; totalSettledPredictions: number; correctPredictions: number }
type Personal = { window: Window; prediction: Prediction | null; history: Prediction[]; currentUserRank: number | null }
type ExternalPersonal = { history: ExternalPrediction[]; markets: ExternalMarkets; currentUserRank: number | null }
type Leaderboard = { cycle: number; leaderboard: Standing[] }
type Event = { type: string; cycle?: number; innings?: number; over?: number; leaderboard?: Standing[] }
type ExternalMarket = { open: boolean; reason: string | null; selections?: string[]; labels?: Record<string, string>; buckets?: string[] }
type ExternalMarkets = { lockAt: string | null; matchWinner: ExternalMarket; firstInningsTotal: ExternalMarket }
type ExternalPrediction = { id: string; kind: 'MATCH_WINNER' | 'FIRST_INNINGS_TOTAL'; selection: string; status: 'OPEN' | 'LOCKED' | 'SETTLED' | 'VOID'; points: number; correct: boolean | null }
type ExternalMatch = { format: string; scheduledAt: string | null; homeName: string; awayName: string }

export default function PredictionsPanel({ user, event, matchId = 'demo', available = true, unavailableReason = 'Verified delivery data is unavailable for this match.', externalMatch = null }: { user: Fan; event: Event | null; matchId?: string; available?: boolean; unavailableReason?: string; externalMatch?: ExternalMatch | null }) {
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
      setLoading(true); setError('')
      try {
        const [standings, markets, mine] = await Promise.all([
          api.get<Leaderboard>(`/matches/${matchId}/leaderboard`),
          externalMatch ? api.get<{ markets: ExternalMarkets }>(`/matches/${matchId}/predictions/markets`) : Promise.resolve(null),
          user ? api.get<Personal | ExternalPersonal>(`/matches/${matchId}/predictions`) : Promise.resolve(null),
        ])
        if (cancelled) return
        setLeaderboard(standings.leaderboard)
        if (externalMatch) {
          setExternalMarkets(markets?.markets ?? null)
          setExternalHistory((mine as ExternalPersonal | null)?.history ?? [])
          setExternalRank((mine as ExternalPersonal | null)?.currentUserRank ?? null)
          setPersonal(null)
        } else { setPersonal(mine as Personal | null); setExternalMarkets(null); setExternalHistory([]); setExternalRank(null) }
      } catch (cause) { if (!cancelled) setError(cause instanceof Error ? cause.message : 'Could not load predictions') }
      finally { if (!cancelled) setLoading(false) }
    }
    void load(); return () => { cancelled = true }
  }, [user, refresh, matchId, available, externalMatch])

  useEffect(() => {
    if (!event) return
    if (event.type === 'leaderboard' && event.leaderboard) setLeaderboard(event.leaderboard)
    if (event.type === 'prediction_window_open' || event.type === 'prediction_locked' || event.type === 'prediction_settled' || event.type === 'leaderboard') setRefresh(value => value + 1)
  }, [event])

  async function submit() {
    if (!personal?.window.open) return
    setBusy(true); setError('')
    try {
      await api.post(`/matches/${matchId}/predictions`, { innings: personal.window.innings, over: personal.window.over, bucket })
      setRefresh(value => value + 1)
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Prediction could not be submitted') }
    finally { setBusy(false) }
  }

  async function submitExternal(kind: 'winner' | 'first-innings-total', selection: string) {
    setBusy(true); setError('')
    try {
      await api.post(`/matches/${matchId}/predictions/${kind}`, kind === 'winner' ? { selection } : { bucket: selection })
      setRefresh(value => value + 1)
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Prediction could not be submitted') }
    finally { setBusy(false) }
  }

  const prediction = personal?.prediction
  const state = prediction?.status === 'OPEN' ? 'Submitted · open until the first delivery'
    : prediction?.status === 'LOCKED' ? 'Locked · over in progress'
      : prediction?.status === 'SETTLED' ? `${prediction.correct ? 'Correct' : 'Settled'} · ${prediction.points} points`
        : prediction?.status === 'VOID' ? 'Voided · incomplete over' : null

  return <section className="prediction-layout" id="predictions" aria-label="Fan predictions and leaderboard">
    <article className="match-panel prediction-panel">
      <div className="panel-title"><div><span className="panel-overline">FAN PREDICTIONS</span><h2>Predict the over</h2></div></div>
      {!available ? <div className="empty-inline prediction-unavailable" role="status">Predictions are paused: {unavailableReason}</div> : loading ? <div className="empty-inline" role="status">Loading prediction window…</div> : error && !personal ? <div className="prediction-error" role="alert">{error}</div> : !user ? <div className="prediction-login">Sign in to make a prediction.<a href="/login">Sign in</a></div> : personal && <>
        <p className="prediction-window">Cycle {personal.window.cycle} · Innings {personal.window.innings} · Over {personal.window.over}<small>Overs are numbered 1–20; a window closes on its first delivery.</small></p>
        {state && <p className={`prediction-state ${prediction?.status.toLowerCase()}`}>{state}{prediction?.overRuns !== null && prediction?.overRuns !== undefined ? ` · ${prediction.overRuns} runs` : ''}</p>}
        {!prediction && personal.window.open && <>
          <div className="bucket-options" role="group" aria-label="Predicted total runs">
            {(['0-5', '6-10', '11+'] as const).map(option => <button key={option} type="button" aria-pressed={bucket === option} className={bucket === option ? 'selected' : ''} onClick={() => setBucket(option)}>{option} runs</button>)}
          </div>
          <button className="prediction-submit" type="button" disabled={busy} onClick={() => void submit()}>{busy ? 'Submitting…' : 'Submit prediction'}</button>
        </>}
        {!personal.window.open && !prediction && <div className="empty-inline">No upcoming over is available.</div>}
        {error && <p className="prediction-error" role="alert">{error}</p>}
        <p className="personal-rank">Your current rank: <b>{personal.currentUserRank ? `#${personal.currentUserRank}` : 'Not ranked yet'}</b></p>
        {personal.history.length > 0 && <div className="personal-history"><span className="panel-overline">YOUR RECENT PREDICTIONS</span>{personal.history.slice(0, 3).map(item => <p key={item.id}>Cycle {item.cycle} · Innings {item.innings} · Over {item.overNumber}: {item.bucket} <b>{item.status === 'SETTLED' ? `${item.points} pts` : item.status.toLowerCase()}</b></p>)}</div>}
      </>}
      {externalMatch && <div className="external-prediction-markets">
        <PredictionMarket title="Match winner" market={externalMarkets?.matchWinner ?? null} selections={externalMarkets?.matchWinner.selections ?? []} labels={externalMarkets?.matchWinner.labels} selected={winnerChoice} onSelect={setWinnerChoice} onSubmit={() => void submitExternal('winner', winnerChoice)} history={externalHistory.filter(item => item.kind === 'MATCH_WINNER')} user={user} busy={busy} format={externalMatch.format}/>
        <PredictionMarket title="First innings total" market={externalMarkets?.firstInningsTotal ?? null} selections={externalMarkets?.firstInningsTotal.buckets ?? []} selected={totalChoice} onSelect={setTotalChoice} onSubmit={() => void submitExternal('first-innings-total', totalChoice)} history={externalHistory.filter(item => item.kind === 'FIRST_INNINGS_TOTAL')} user={user} busy={busy} format={externalMatch.format}/>
        {user && <p className="personal-rank">Your match rank: <b>{externalRank ? `#${externalRank}` : 'Not ranked yet'}</b></p>}
        {externalMarkets?.lockAt && <small className="prediction-cutoff">Both markets close five minutes before scheduled play · {new Date(externalMarkets.lockAt).toLocaleString()}</small>}
        {error && <p className="prediction-error" role="alert">{error}</p>}
      </div>}
    </article>

    <article className="match-panel leaderboard-panel" id="leaderboard">
      <div className="panel-title"><div><span className="panel-overline">{externalMatch ? 'MATCH LEADERBOARD' : 'CURRENT CYCLE'}</span><h2>Leaderboard</h2></div></div>
      {!available && <p className="empty-inline prediction-unavailable" role="status">New real-match predictions need a verified delivery feed. Existing settled results remain listed below.</p>}
      {loading ? <div className="empty-inline" role="status">Loading leaderboard…</div> : error ? <div className="prediction-error" role="alert">{error}</div> : leaderboard.length === 0 ? <div className="empty-inline">No settled predictions for this match yet.</div> : <ol className="leaderboard-list">{leaderboard.map(row => <li key={`${row.rank}-${row.name}`}><b className="leader-rank">{row.rank}</b><span className="leader-name">{row.name}{user?.name === row.name && <small>YOU</small>}</span><span className="leader-points">{row.totalPoints}<small> pts · {row.correctPredictions}/{row.totalSettledPredictions} correct</small></span></li>)}</ol>}
    </article>
  </section>
}

function PredictionMarket({ title, market, selections, labels, selected, onSelect, onSubmit, history, user, busy, format }: { title: string; market: ExternalMarket | null; selections: string[]; labels?: Record<string, string>; selected: string; onSelect: (value: string) => void; onSubmit: () => void; history: ExternalPrediction[]; user: Fan; busy: boolean; format: string }) {
  const existing = history[0]
  return <section className="prediction-market">
    <h3>{title}</h3>
    {market?.open && !existing ? <>
      <div className="bucket-options" role="group" aria-label={`${title} options`}>
        {selections.map(choice => { const label = labels?.[choice] ?? choice; return <button key={choice} type="button" aria-pressed={selected === choice} className={selected === choice ? 'selected' : ''} onClick={() => onSelect(choice)}>{label}</button> })}
      </div>
      {user ? <button className="prediction-submit" type="button" disabled={busy || !selected} onClick={onSubmit}>{busy ? 'Submitting…' : `Submit ${title.toLowerCase()}`}</button> : <p className="prediction-login">Sign in to predict. <a href="/login">Sign in</a></p>}
    </> : existing ? <p className={`prediction-state ${existing.status.toLowerCase()}`}>{labels?.[existing.selection] ?? existing.selection} · {existing.status.toLowerCase()}{existing.status === 'SETTLED' ? ` · ${existing.points} points` : ''}</p> : <p className="empty-inline">{market?.reason ?? (format === 'Cricket' ? 'Provider match format is unavailable.' : 'Prediction market unavailable.')}</p>}
    {history.length > 1 && <div className="personal-history">{history.slice(1, 4).map(item => <p key={item.id}>{labels?.[item.selection] ?? item.selection} <b>{item.status === 'SETTLED' ? `${item.points} pts` : item.status.toLowerCase()}</b></p>)}</div>}
  </section>
}
