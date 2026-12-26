import { useEffect, useRef, useState } from 'react'
import { Activity, CircleDot, ChevronDown, Wifi, WifiOff } from 'lucide-react'
import { Link } from 'react-router-dom'
import { api } from './api'
import PredictionsPanel from './PredictionsPanel'
import AiMatchPanel from './AiMatchPanel'

type User = { name: string; role: 'FAN' | 'ADMIN' } | null
type Score = { cycle:number; innings:number; battingTeam:'IND'|'AUS'; runs:number; wickets:number; legalBalls:number; overs:string; currentRunRate:number; target:number|null; remainingBalls:number; requiredRuns:number|null; requiredRunRate:number; striker:{name:string;runs:number;balls:number;fours:number;sixes:number}|null; nonStriker:{name:string;runs:number;balls:number;fours:number;sixes:number}|null; bowler:{name:string;runs:number;balls:number;wickets:number}; extras:{wides:number;noBalls:number;byes:number;legByes:number}; result:{winner:string;margin:string}|null }
type Match = { id:string; format:string; status:string; sequence:number; teams:{home:{code:string;name:string;players:string[]};away:{code:string;name:string;players:string[]}}; score:Score }
type Ball = { type:'ball'; seq:number; matchId:string; innings:number; cycle:number; over:string; delivery:{kind:string;batter?:string;bowler?:string;batterRuns:number;runs:number;legal:boolean;extras:{wides:number;noBalls:number;byes:number;legByes:number};wicket:{kind:string}|null}; score:Score; createdAt:string; commentary?:string|null; commentarySource?:string }
type InningsCard = { cycle:number; innings:number; battingTeam:string; runs:number; wickets:number; overs:string; extras:{wides:number;noBalls:number;byes:number;legByes:number}; batters:Array<{name:string;runs:number;balls:number;fours:number;sixes:number;out:boolean}>; bowlers:Array<{name:string;runs:number;balls:number;wickets:number}> }
type SocketStatus = 'connecting'|'live'|'reconnecting'|'offline'
type PredictionEvent = {type:'prediction_locked'|'prediction_window_open'|'leaderboard';matchId:string;cycle?:number;innings?:number;over?:number;leaderboard?:Array<{rank:number;name:string;totalPoints:number;totalSettledPredictions:number;correctPredictions:number}>}
type LiveEvent = PredictionEvent | {type:'commentary_update';ballSeq:number;commentary:string;source:string} | {type:'chat_message';message:{id:string;name:string;text:string;createdAt:string}} | {type:'innings_summary';cycle:number;innings:number;summary:string;highlights:string[]} | {type:'reconnected'}

function deliveryText(ball: Ball) {
  const d=ball.delivery
  if(d.wicket) return `W · ${d.wicket.kind}`
  if(d.kind==='wide') return d.runs>1?`Wd ${d.runs}`:'Wd'
  if(d.kind==='noBall') return `Nb ${d.runs}`
  if(d.kind==='bye') return `B ${d.runs}`
  if(d.kind==='legBye') return `Lb ${d.runs}`
  return String(d.batterRuns)
}

export default function MatchCentre({matchId='demo',user,logout}:{matchId?:string;user:User;logout:()=>void}) {
  const [match,setMatch]=useState<Match|null>(null)
  const [balls,setBalls]=useState<Ball[]>([])
  const [scorecards,setScorecards]=useState<InningsCard[]>([])
  const [offlineCard,setOfflineCard]=useState<{scorecards:InningsCard[];savedAt:string}|null>(null)
  const [status,setStatus]=useState<SocketStatus>('connecting')
  const [loading,setLoading]=useState(true)
  const [cardLoading,setCardLoading]=useState(false)
  const [cardOpen,setCardOpen]=useState(false)
  const [error,setError]=useState('')
  const [predictionEvent,setPredictionEvent]=useState<PredictionEvent|null>(null)
  const [aiEvent,setAiEvent]=useState<LiveEvent|null>(null)
  const lastSeq=useRef(0)
  const [reload,setReload]=useState(0)

  useEffect(()=>{
    let cancelled=false
    async function load(){
      setLoading(true);setError('')
      try{
        const data=await api.get<{match:Match}>(`/matches/${matchId}`)
        if(cancelled)return
        setMatch(data.match);lastSeq.current=data.match.sequence
        const [recent,card]=await Promise.all([
          api.get<{balls:Ball[]}>(`/matches/${matchId}/balls?since=${Math.max(0,data.match.sequence-12)}`),
          api.get<{scorecards:InningsCard[]}>(`/matches/${matchId}/scorecard`),
        ])
        if(cancelled)return
        setBalls(recent.balls);setScorecards(card.scorecards);setOfflineCard(null)
        try{localStorage.setItem(`krikbuzz-public-scorecard-${matchId}`,JSON.stringify({scorecards:card.scorecards,savedAt:new Date().toISOString()}))}catch{/* Offline cache is optional when storage is unavailable. */}
        const last=recent.balls.at(-1)
        if(last&&last.seq>lastSeq.current){lastSeq.current=last.seq;setMatch({...data.match,sequence:last.seq,score:last.score})}
        setLoading(false)
      }catch(e){if(!cancelled){setError(e instanceof Error?e.message:'Could not load the match');try{const cached=localStorage.getItem(`krikbuzz-public-scorecard-${matchId}`);if(cached)setOfflineCard(JSON.parse(cached) as {scorecards:InningsCard[];savedAt:string})}catch{/* Ignore invalid or unavailable browser storage. */}setLoading(false);setStatus('offline')}}
    }
    void load();return()=>{cancelled=true}
  },[reload,matchId])

  useEffect(()=>{
    if(loading||error)return
    let disposed=false
    let retry:ReturnType<typeof setTimeout>|undefined
    let socket:WebSocket|undefined
    let attempt=0
    const connect=()=>{
      if(disposed)return
      setStatus(attempt===0?'connecting':'reconnecting')
      const scheme=window.location.protocol==='https:'?'wss':'ws'
      const apiOrigin=import.meta.env.VITE_API_BASE_URL?.trim()||window.location.origin
      const socketUrl=new URL('/ws',apiOrigin);socketUrl.protocol=scheme==='wss'?'wss:':'ws:';socketUrl.searchParams.set('matchId',matchId);socketUrl.searchParams.set('since',String(lastSeq.current))
      socket=new WebSocket(socketUrl)
      socket.onopen=()=>{const resumed=attempt>0;attempt=0;setStatus('live');if(resumed)setAiEvent({type:'reconnected'})}
      socket.onmessage=(event)=>{
        try{
          const message=JSON.parse(String(event.data)) as Ball|LiveEvent|{type:'error';error:string}
          if(message.type==='error'){setError(message.error);setStatus('offline');socket?.close();return}
          if(message.type==='leaderboard'||message.type==='prediction_locked'||message.type==='prediction_window_open'){setPredictionEvent(message);setAiEvent(message);return}
          if(message.type==='commentary_update'){setBalls(current=>current.map(ball=>ball.seq===message.ballSeq?{...ball,commentary:message.commentary,commentarySource:message.source}:ball));setAiEvent(message);return}
          if(message.type==='chat_message'||message.type==='innings_summary'){setAiEvent(message);return}
          if(message.type!=='ball')return
          if(message.seq<=lastSeq.current)return
          lastSeq.current=message.seq
          setMatch(current=>current?{...current,sequence:message.seq,score:message.score}:current)
          setBalls(current=>[...current,message].slice(-36))
        }catch{setError('Received an invalid live update');setStatus('offline')}
      }
      socket.onclose=()=>{
        if(disposed)return
        attempt+=1;setStatus('reconnecting')
        retry=setTimeout(connect,Math.min(1_000*2**Math.min(attempt-1,3),8_000))
      }
      socket.onerror=()=>socket?.close()
    }
    connect()
    return()=>{disposed=true;if(retry)clearTimeout(retry);socket?.close()}
  },[loading,error,reload,matchId])

  async function showScorecard(){
    setCardOpen(value=>!value)
    if(scorecards.length)return
    setCardLoading(true)
    try{const data=await api.get<{scorecards:InningsCard[]}>(`/matches/${matchId}/scorecard`);setScorecards(data.scorecards)}
    catch(e){setError(e instanceof Error?e.message:'Could not load scorecard')}
    finally{setCardLoading(false)}
  }

  const score=match?.score
  const statusLabel=status==='live'?'LIVE':status==='connecting'?'CONNECTING':status==='reconnecting'?'RECONNECTING':'OFFLINE'
  return <main className="match-page">
    <header className="match-nav"><Link className="brand" to="/"><span className="brand-mark"><CircleDot size={21}/></span> krik<span>buzz</span></Link><div className="nav-user">{user?<><span>{user.name}</span><button className="text-button" onClick={logout}>Sign out</button></>:<><Link to="/login">Sign in</Link><Link className="nav-cta" to="/signup">Join free</Link></>}</div></header>
    <div className="match-shell">
      <div className="match-kicker"><span>INTERNATIONAL · T20</span><div className={`socket-state ${status}`} role="status" aria-label="WebSocket status">{status==='live'?<Wifi size={15}/>:status==='offline'?<WifiOff size={15}/>:<Activity size={15}/>} {statusLabel}</div><span className="simulated-tag">SIMULATED MATCH</span></div>
      {loading?<div className="match-loading" role="status" aria-label="Loading match"><span className="skeleton skeleton-title"/><span className="skeleton skeleton-score"/><span className="skeleton skeleton-panel"/><span className="visually-hidden">Loading live match</span></div>:error&&offlineCard?<section className="match-panel offline-scorecard"><p className="offline-banner">Offline scorecard · Last updated {new Date(offlineCard.savedAt).toLocaleString()}</p><h1>Saved public scorecard</h1>{offlineCard.scorecards.length?offlineCard.scorecards.map(card=><article className="innings-card" key={card.cycle+'-'+card.innings}><h2>Cycle {card.cycle} · Innings {card.innings} · {card.battingTeam} {card.runs}/{card.wickets} <small>{card.overs} ov</small></h2>{card.batters.map(b=><p className="offline-player" key={b.name}><span>{b.name}{b.out?' · out':' · not out'}</span><b>{b.runs} ({b.balls})</b></p>)}</article>):<p>No completed innings were cached yet.</p>}<button className="primary" onClick={()=>{setError('');setLoading(true);setReload(v=>v+1)}}>Try connection again</button></section>:error?<div className="match-error" role="alert"><b>Match centre unavailable</b><span>{error}</span><button onClick={()=>{setError('');setLoading(true);setReload(v=>v+1)}}>Try again</button></div>:match&&score&&<>
        <section className="match-heading"><div className="match-teams"><div><span className="team-code">IND</span><div><strong>{match.teams.home.name}</strong><small>IND</small></div></div><span className="match-vs">vs</span><div><span className="team-code">AUS</span><div><strong>{match.teams.away.name}</strong><small>AUS</small></div></div></div><div className="live-meta"><span className={`live-mark ${match.status==='LIVE'?'active':''}`}/>{match.status==='LIVE'?'Ball-by-ball live':'Waiting for first delivery'}<span>Match cycle {score.cycle}</span></div></section>
        <section className="live-score-card"><div className="innings-label">{score.battingTeam==='IND'?match.teams.home.name:match.teams.away.name} batting <span>INNINGS {score.innings}</span></div><div className="score-main"><strong>{score.runs}<i>/</i>{score.wickets}</strong><span>{score.overs} <small>OVERS</small></span></div><div className="score-card-foot"><span>CRR <b>{score.currentRunRate.toFixed(2)}</b></span>{score.target!==null&&<span>TARGET <b>{score.target}</b></span>}{score.requiredRunRate>0&&<span>RRR <b>{score.requiredRunRate.toFixed(2)}</b></span>}<span>{score.remainingBalls} BALLS LEFT</span></div>{score.result&&<div className="result-banner">{score.result.winner==='TIE'?'Match tied':`${score.result.winner==='IND'?'India':'Australia'} win by ${score.result.margin}`}</div>}</section>
        {scorecards.length>0&&score.innings===2&&<div className="first-innings">First innings <b>{scorecards.find(c=>c.cycle===score.cycle&&c.innings===1)?.runs??0}/{scorecards.find(c=>c.cycle===score.cycle&&c.innings===1)?.wickets??0}</b></div>}
        <nav className="match-tabs" aria-label="Match centre sections">{[["live","Live"],["scorecard","Scorecard"],["commentary","Commentary"],["predictions","Predictions"],["leaderboard","Leaderboard"],["chat","Fan chat"],["ask","Ask the match"]].map(([id,label])=><a key={id} href={"#"+id} onClick={()=>{if(id==="scorecard")setCardOpen(true)}}>{label}</a>)}</nav>
        <div className="centre-grid" id="live"><section className="match-panel"><div className="panel-title"><div><span className="panel-overline">AT THE CREASE</span><h2>Batters & bowler</h2></div><span className="panel-live"><i/> live</span></div><div className="stats-table"><div className="table-head"><span>BATTER</span><span>R</span><span>B</span><span>4s</span><span>6s</span></div>{[score.striker,score.nonStriker].filter(Boolean).map((b,i)=><div className={`table-row ${i===0?'on-strike':''}`} key={b!.name}><span>{i===0&&<b className="strike-mark">●</b>}{b!.name}</span><b>{b!.runs}</b><span>{b!.balls}</span><span>{b!.fours}</span><span>{b!.sixes}</span></div>)}{!score.striker&&!score.nonStriker&&<div className="empty-inline">No batters at the crease</div>}</div><div className="bowler-line"><div><span className="panel-overline">BOWLING</span><b>{score.bowler.name}</b></div><span>{score.bowler.wickets}/{score.bowler.runs}</span><small>{Math.floor(score.bowler.balls/6)}.{score.bowler.balls%6} ov</small></div><div className="extras-line">EXTRAS <b>{score.extras.wides+score.extras.noBalls+score.extras.byes+score.extras.legByes}</b><span>Wd {score.extras.wides} · Nb {score.extras.noBalls} · B {score.extras.byes} · Lb {score.extras.legByes}</span></div></section>
          <section className="match-panel delivery-panel" id="commentary"><div className="panel-title"><div><span className="panel-overline">LIVE COMMENTARY</span><h2>Ball by ball</h2></div><span className="seq-label" aria-live="polite">SEQ {match.sequence}</span></div>{balls.length===0?<div className="empty-feed">Waiting for the first simulated delivery.</div>:<><div className="recent-strip" aria-label="Recent deliveries">{balls.slice(-12).map(b=><span key={b.seq} className={`ball-chip ${b.delivery.wicket?'wicket':''} ${b.delivery.runs===4||b.delivery.runs===6?'boundary':''}`} title={`Sequence ${b.seq}`}>{deliveryText(b)}</span>)}</div><ol className="ball-feed" aria-label="Ball by ball commentary">{[...balls].reverse().map(ball=><li key={ball.seq}><span className="feed-over">{ball.over}</span><span className={`feed-outcome ${ball.delivery.wicket?'wicket':''}`}>{deliveryText(ball)}</span><span className="feed-text">{ball.commentary??(ball.delivery.wicket?`${ball.delivery.batter??'Batter'} out (${ball.delivery.wicket.kind})`:ball.delivery.kind==='ball'?`${ball.delivery.batter??'Batter'} · ${ball.delivery.batterRuns} run${ball.delivery.batterRuns===1?'':'s'}`:`${ball.delivery.kind} · ${ball.delivery.runs} run${ball.delivery.runs===1?'':'s'}`)}{ball.commentarySource==='fallback'?' · fallback':!ball.commentary?' · commentary pending':''}</span><small>#{ball.seq}</small></li>)}</ol></>}</section></div>
        <PredictionsPanel user={user} event={predictionEvent} matchId={matchId}/>
        <AiMatchPanel user={user} event={aiEvent} matchId={matchId}/>
        <section className="scorecard-section" id="scorecard"><button className="scorecard-toggle" onClick={()=>void showScorecard()} aria-expanded={cardOpen}>Detailed scorecard <ChevronDown size={18} className={cardOpen?'rotated':''}/></button>{cardOpen&&<div className="scorecard-content">{cardLoading?<div className="empty-inline">Loading scorecard…</div>:scorecards.length===0?<div className="empty-inline">No completed innings yet.</div>:scorecards.map(card=><article className="innings-card" key={`${card.cycle}-${card.innings}`}><h3>Cycle {card.cycle} · Innings {card.innings} · {card.battingTeam==='IND'?'India':'Australia'} {card.runs}/{card.wickets} <small>{card.overs} ov</small></h3><div className="scorecard-columns"><div><div className="table-head scorecard-head"><span>BATTER</span><span>R</span><span>B</span><span>4s</span><span>6s</span></div>{card.batters.length?card.batters.map(b=><div className="table-row" key={b.name}><span>{b.name}{b.out?' · out':' · not out'}</span><b>{b.runs}</b><span>{b.balls}</span><span>{b.fours}</span><span>{b.sixes}</span></div>):<div className="empty-inline">No deliveries recorded.</div>}</div><div><div className="table-head bowl-head"><span>BOWLER</span><span>O</span><span>R</span><span>W</span></div>{card.bowlers.map(b=><div className="table-row bowl-row" key={b.name}><span>{b.name}</span><span>{Math.floor(b.balls/6)}.{b.balls%6}</span><span>{b.runs}</span><b>{b.wickets}</b></div>)}</div></div></article>)}</div>}</section>
        <footer className="match-footer">KRIKBUZZ LIVE <span>Seq {match.sequence} · scores from the match server</span></footer>
      </>}
    </div>
  </main>
}
