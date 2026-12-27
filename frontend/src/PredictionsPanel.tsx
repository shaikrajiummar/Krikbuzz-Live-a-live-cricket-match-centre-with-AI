import { useEffect, useState } from 'react'
import { api } from './api'

type Fan = { name: string } | null
type Window = { cycle: number; innings: number; over: number; open: boolean }
type Prediction = { id: string; cycle: number; innings: number; overNumber: number; bucket: '0-5' | '6-10' | '11+'; status: 'OPEN' | 'LOCKED' | 'SETTLED' | 'VOID'; points: number; overRuns: number | null; correct: boolean | null }
type Standing = { rank: number; name: string; totalPoints: number; totalSettledPredictions: number; correctPredictions: number }
type Personal = { window: Window; prediction: Prediction | null; history: Prediction[]; currentUserRank: number | null }
type Leaderboard = { cycle: number; leaderboard: Standing[] }
type Event = { type: string; cycle?: number; innings?: number; over?: number; leaderboard?: Standing[] }

export default function PredictionsPanel({ user, event, matchId = 'demo', available = true, unavailableReason = 'Verified delivery data is unavailable for this match.' }: { user: Fan; event: Event | null; matchId?: string; available?: boolean; unavailableReason?: string }) {
  const [personal, setPersonal] = useState<Personal | null>(null)
  const [leaderboard, setLeaderboard] = useState<Standing[]>([])
  const [bucket, setBucket] = useState<'0-5' | '6-10' | '11+'>('0-5')
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [refresh, setRefresh] = useState(0)

  useEffect(() => {
    let cancelled = false
    async function load() {
      setLoading(true); setError('')
      try {
        const [standings, mine] = await Promise.all([
          api.get<Leaderboard>(`/matches/${matchId}/leaderboard`),
          user && available ? api.get<Personal>(`/matches/${matchId}/predictions`) : Promise.resolve(null),
        ])
        if (cancelled) return
        setLeaderboard(standings.leaderboard); setPersonal(mine)
      } catch (cause) { if (!cancelled) setError(cause instanceof Error ? cause.message : 'Could not load predictions') }
      finally { if (!cancelled) setLoading(false) }
    }
    void load(); return () => { cancelled = true }
  }, [user, refresh, matchId, available])

  useEffect(() => {
    if (!event) return
    if (event.type === 'leaderboard' && event.leaderboard) setLeaderboard(event.leaderboard)
    if (event.type === 'prediction_window_open' || event.type === 'prediction_locked' || event.type === 'leaderboard') setRefresh(value => value + 1)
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
    </article>

    <article className="match-panel leaderboard-panel" id="leaderboard">
      <div className="panel-title"><div><span className="panel-overline">CURRENT CYCLE</span><h2>Leaderboard</h2></div></div>
      {!available ? <div className="empty-inline prediction-unavailable" role="status">Leaderboard points require completed, verified over deliveries. No runs are inferred from score snapshots.</div> : loading ? <div className="empty-inline" role="status">Loading leaderboard…</div> : error ? <div className="prediction-error" role="alert">{error}</div> : leaderboard.length === 0 ? <div className="empty-inline">No settled predictions yet. Be first to play.</div> : <ol className="leaderboard-list">{leaderboard.map(row => <li key={`${row.rank}-${row.name}`}><b className="leader-rank">{row.rank}</b><span className="leader-name">{row.name}{user?.name === row.name && <small>YOU</small>}</span><span className="leader-points">{row.totalPoints}<small> pts · {row.correctPredictions}/{row.totalSettledPredictions} correct</small></span></li>)}</ol>}
    </article>
  </section>
}
