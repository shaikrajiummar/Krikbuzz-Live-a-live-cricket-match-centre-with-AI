import { useEffect, useRef, useState } from 'react'
import { Activity, CircleDot, ChevronDown, Wifi, WifiOff } from 'lucide-react'
import { Link } from 'react-router-dom'
import { api } from './api'
import PredictionsPanel from './PredictionsPanel'
import AiMatchPanel from './AiMatchPanel'

type User = { name: string; role: 'FAN' | 'ADMIN' } | null
type Score = { cycle:number; innings:number; battingTeam:string; runs:number; wickets:number; legalBalls:number; overs:string; currentRunRate:number; target:number|null; remainingBalls:number; requiredRuns:number|null; requiredRunRate:number; striker:{name:string;runs:number;balls:number;fours:number;sixes:number}|null; nonStriker:{name:string;runs:number;balls:number;fours:number;sixes:number}|null; bowler:{name:string;runs:number;balls:number;wickets:number}; extras:{wides:number;noBalls:number;byes:number;legByes:number}; result:{winner:string;margin:string}|null; imported?:{home:string;away:string;statusText:string;competition:string} }
type Match = { id:string; format:string; status:string; sequence:number; source?:'SIMULATED'|'EXTERNAL'; externalScore?:Record<string,unknown>; scheduledAt?:string|null; lastSyncedAt?:string|null; stale?:boolean; deliveryCoverage?:boolean; externalInnings?:unknown[]; teams:{home:{code?:string;name:string;players?:string[]};away:{code?:string;name:string;players?:string[]}}; score:Score }
type Ball = { type:'ball'; seq:number; matchId:string; innings:number; cycle:number; over:string; delivery:{kind:string;batter?:string;bowler?:string;batterRuns:number;runs:number;legal:boolean;extras:{wides:number;noBalls:number;byes:number;legByes:number};wicket:{kind:string}|null}; score:Score; createdAt:string; commentary?:string|null; commentarySource?:string }
type InningsCard = { cycle:number; innings:number; battingTeam:string; runs:number; wickets:number; overs:string; extras:{wides:number;noBalls:number;byes:number;legByes:number}; batters:Array<{name:string;runs:number;balls:number;fours:number;sixes:number;strikeRate?:string|null;dismissal?:string|null;out:boolean}>; bowlers:Array<{name:string;runs:number;balls:number;wickets:number;economy?:string|null}> }
type SocketStatus = 'connecting'|'live'|'reconnecting'|'offline'
type PredictionEvent = {type:'prediction_locked'|'prediction_window_open'|'prediction_settled'|'leaderboard';matchId:string;cycle?:number;innings?:number;over?:number;leaderboard?:Array<{rank:number;name:string;totalPoints:number;totalSettledPredictions:number;correctPredictions:number}>}
type LiveEvent = PredictionEvent | {type:'commentary_update';ballSeq:number;commentary:string;source:string} | {type:'score_update';matchId:string;sequence:number;status:string;teams:Match['teams'];score:Record<string,unknown>;lastSyncedAt:string;stale:boolean} | {type:'chat_message';message:{id:string;name:string;text:string;createdAt:string}} | {type:'innings_summary';cycle:number;innings:number;summary:string;highlights:string[]} | {type:'snapshot_ai_update';update:{summary:string;highlights:string[];inningsSummaries:Array<{innings:number;summary:string;highlights:string[]}>;generatedAt:string;source:'ai'}} | {type:'reconnected'}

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
  const [cardOpen,setCardOpen]=useState(true)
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
        const data=await api.get<{match:Omit<Match,'score'>;score:Score}>(`/matches/${matchId}`)
        if(cancelled)return
        const loadedMatch:Match={...data.match,score:data.score}
        setMatch(loadedMatch);lastSeq.current=data.match.sequence
        const [recent,card]=await Promise.all([
          api.get<{balls:Ball[]}>(`/matches/${matchId}/balls?since=${Math.max(0,data.match.sequence-12)}`),
          api.get<{scorecards:InningsCard[]}>(`/matches/${matchId}/scorecard`),
        ])
        if(cancelled)return
        setBalls(recent.balls);setScorecards(card.scorecards);setOfflineCard(null)
        try{localStorage.setItem(`krikbuzz-public-scorecard-${matchId}`,JSON.stringify({scorecards:card.scorecards,savedAt:new Date().toISOString()}))}catch{/* Offline cache is optional when storage is unavailable. */}
        const last=recent.balls.at(-1)
        if(last&&last.seq>lastSeq.current){lastSeq.current=last.seq;setMatch({...loadedMatch,sequence:last.seq,score:last.score})}
        setLoading(false)
      }catch(e){if(!cancelled){setError(e instanceof Error?e.message:'Could not load the match');try{const cached=localStorage.getItem(`krikbuzz-public-scorecard-${matchId}`);if(cached)setOfflineCard(JSON.parse(cached) as {scorecards:InningsCard[];savedAt:string})}catch{/* Ignore invalid or unavailable browser storage. */}setLoading(false);setStatus('offline')}}
    }
    void load();return()=>{cancelled=true}
  },[reload,matchId])

  useEffect(()=>{
    if(!match||match.source==='EXTERNAL')return
    let disposed=false
    const timer=setInterval(()=>{void api.get<{scorecards:InningsCard[]}>(`/matches/${matchId}/scorecard`).then(data=>{if(disposed)return;setScorecards(data.scorecards);try{localStorage.setItem(`krikbuzz-public-scorecard-${matchId}`,JSON.stringify({scorecards:data.scorecards,savedAt:new Date().toISOString()}))}catch{/* Offline cache is optional when storage is unavailable. */}}).catch(()=>{})},15_000)
    return()=>{disposed=true;clearInterval(timer)}
  },[match?.source,matchId])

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
          const message=JSON.parse(String(event.data)) as Ball|LiveEvent|{type:'error';status:number;error:string}
          if(message.type==='error'){if(message.status>=500){setStatus('reconnecting');socket?.close();return}setError(message.error);setStatus('offline');socket?.close();return}
          if(message.type==='score_update'){setAiEvent(message);setMatch(current=>current?{...current,status:message.status,teams:message.teams,externalScore:message.score,lastSyncedAt:message.lastSyncedAt,stale:message.stale}:current);setReload(v=>v+1);return}
          if(message.type==='leaderboard'||message.type==='prediction_locked'||message.type==='prediction_window_open'||message.type==='prediction_settled'){setPredictionEvent(message);setAiEvent(message);return}
          if(message.type==='commentary_update'){setBalls(current=>current.map(ball=>ball.seq===message.ballSeq?{...ball,commentary:message.commentary,commentarySource:message.source}:ball));setAiEvent(message);return}
          if(message.type==='chat_message'||message.type==='innings_summary'||message.type==='snapshot_ai_update'){setAiEvent(message);return}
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
  const teamScore=(code:string, imported:string|undefined)=>{
    if(match?.source==='EXTERNAL')return imported||'Score unavailable'
    if(!score)return '—'
    if(code===score.battingTeam)return `${score.runs}/${score.wickets} (${score.overs} ov)`
    const previous=scorecards.find(card=>card.cycle===score.cycle&&card.battingTeam===code)
    return previous?`${previous.runs}/${previous.wickets} (${previous.overs} ov)`:'—'
  }
  const displayedCards=scorecards.filter(card=>match?.source==='EXTERNAL'||card.cycle===score?.cycle)
  const statusLabel=status==='live'?(match?.source==='EXTERNAL'?(match.stale?'STALE':'CONNECTED'):'LIVE'):status==='connecting'?'CONNECTING':status==='reconnecting'?'RECONNECTING':'OFFLINE'
  return <main className="match-page match-centre-page">
    <header className="match-nav"><Link className="brand" to="/"><span className="brand-mark"><CircleDot size={21}/></span> krik<span>buzz</span></Link><div className="nav-user">{user?<><span>{user.name}</span><button className="text-button" onClick={logout}>Sign out</button></>:<><Link to="/login">Sign in</Link><Link className="nav-cta" to="/signup">Join free</Link></>}</div></header>
    <div className="match-shell">
      <div className="match-kicker"><span>{match?.source==='EXTERNAL'?`CRICKET · ${match.format}`:'INTERNATIONAL · T20'}</span><div className={`socket-state ${status}`} role="status" aria-label="WebSocket status">{status==='live'?<Wifi size={15}/>:status==='offline'?<WifiOff size={15}/>:<Activity size={15}/>} {statusLabel}</div>{match?.source!=='EXTERNAL'&&<span className="simulated-tag">SIMULATED MATCH</span>}</div>
      {loading?<div className="match-loading" role="status" aria-label="Loading match"><span className="skeleton skeleton-title"/><span className="skeleton skeleton-score"/><span className="skeleton skeleton-panel"/><span className="visually-hidden">Loading live match</span></div>:error&&offlineCard?<section className="match-panel offline-scorecard"><p className="offline-banner">Offline scorecard · Last updated {new Date(offlineCard.savedAt).toLocaleString()}</p><h1>Saved public scorecard</h1>{offlineCard.scorecards.length?offlineCard.scorecards.map(card=><article className="innings-card" key={card.cycle+'-'+card.innings}><h2>Cycle {card.cycle} · Innings {card.innings} · {card.battingTeam} {card.runs}/{card.wickets} <small>{card.overs} ov</small></h2>{card.batters.map(b=><p className="offline-player" key={b.name}><span>{b.name}{b.out?' · out':' · not out'}</span><b>{b.runs} ({b.balls})</b></p>)}</article>):<p>No completed innings were cached yet.</p>}<button className="primary" onClick={()=>{setError('');setLoading(true);setReload(v=>v+1)}}>Try connection again</button></section>:error?<div className="match-error" role="alert"><b>Match centre unavailable</b><span>{error}</span><button onClick={()=>{setError('');setLoading(true);setReload(v=>v+1)}}>Try again</button></div>:match&&score&&<>
        <section className="match-score-strip" aria-label="Current match score"><div className="match-strip-meta"><span>{match.format} · {score.imported?.competition??(match.source==='EXTERNAL'?'Cricket':`Cycle ${score.cycle}`)}</span><b>{match.teams.home.name} vs {match.teams.away.name}</b><small>{match.scheduledAt?new Date(match.scheduledAt).toLocaleString():match.lastSyncedAt?`Updated ${new Date(match.lastSyncedAt).toLocaleString()}`:match.status==='LIVE'?`Innings ${score.innings} · ${score.overs} overs`:'Awaiting first delivery'}</small></div><div className="compact-team-scores"><div><span>{match.teams.home.name}</span><b>{teamScore(match.teams.home.code??'IND',score.imported?.home)}</b></div><span className="compact-vs">vs</span><div><span>{match.teams.away.name}</span><b>{teamScore(match.teams.away.code??'AUS',score.imported?.away)}</b></div></div><div className="match-strip-status"><span className={`live-mark ${match.status==='LIVE'?'active':''}`}/><b>{score.imported?.statusText??statusLabel}</b>{match.stale&&<small>Stale score snapshot</small>}{match.source==='EXTERNAL'&&<a href="https://sportscore.com/developers/cricket-api/" target="_blank" rel="noreferrer">Powered by SportScore</a>}</div></section>
        <nav className="match-tabs" aria-label="Match centre sections">{[['live','Overview'],['scorecard','Scorecard'],['commentary','Commentary'],['predictions','Predictions'],['leaderboard','Leaderboard'],['chat','Fan Chat'],['ask','Ask the Match']].map(([id,label])=><a key={id} href={'#'+id} onClick={()=>{if(id==='scorecard')setCardOpen(true)}}>{label}</a>)}</nav>
        <div className="match-dashboard" id="live">
          <aside className="match-dashboard-left"><section className="match-panel overview-panel" id="overview"><div className="panel-title"><div><span className="panel-overline">MATCH CENTRE</span><h2>{score.imported?.competition??`${match.teams.home.name} vs ${match.teams.away.name}`}</h2></div></div><dl className="overview-facts"><div><dt>Match</dt><dd>{match.teams.home.name} vs {match.teams.away.name}</dd></div><div><dt>Format</dt><dd>{match.format}</dd></div><div><dt>Status</dt><dd>{score.imported?.statusText??match.status}</dd></div>{match.scheduledAt&&<div><dt>Date</dt><dd>{new Date(match.scheduledAt).toLocaleString()}</dd></div>}{match.lastSyncedAt&&<div><dt>Updated</dt><dd>{new Date(match.lastSyncedAt).toLocaleTimeString()}</dd></div>}</dl><div className="overview-key-figures"><h3>Key figures</h3><div><span>{match.teams.home.name}</span><b>{teamScore(match.teams.home.code??'IND',score.imported?.home)}</b></div><div><span>{match.teams.away.name}</span><b>{teamScore(match.teams.away.code??'AUS',score.imported?.away)}</b></div></div>{match.source!=='EXTERNAL'&&<div className="overview-metrics"><div><span>Innings</span><b>{score.innings} · {score.overs} ov</b></div><div><span>Current run rate</span><b>{score.currentRunRate.toFixed(2)}</b></div>{score.target!==null&&<div><span>Target</span><b>{score.target}</b></div>}{score.target!==null&&<div><span>To win</span><b>{score.requiredRuns} runs · {score.remainingBalls} balls</b></div>}{score.requiredRunRate>0&&<div><span>Required run rate</span><b>{score.requiredRunRate.toFixed(2)}</b></div>}</div>}{match.source==='EXTERNAL'&&<p className="coverage-note">Validated delivery-by-delivery data is unavailable for this fixture. Team totals and player figures refresh from provider scorecards.</p>}</section>{match.source!=='EXTERNAL'&&<section className="match-panel compact-crease-panel"><div className="panel-title"><div><span className="panel-overline">AT THE CREASE</span><h2>Batting and bowling</h2></div></div><div className="compact-batter-list">{[score.striker,score.nonStriker].filter(Boolean).map((b,i)=><div className={i===0?'striker':''} key={b!.name}><span>{b!.name}{i===0?' · on strike':''}</span><b>{b!.runs} <small>({b!.balls})</small></b></div>)}{!score.striker&&!score.nonStriker&&<p className="empty-inline">No batters at the crease</p>}</div><div className="compact-bowler"><span>Bowler</span><b>{score.bowler.name}</b><strong>{score.bowler.wickets}/{score.bowler.runs}</strong><small>{Math.floor(score.bowler.balls/6)}.{score.bowler.balls%6} ov</small></div><div className="compact-extras"><span>Extras <b>{score.extras.wides+score.extras.noBalls+score.extras.byes+score.extras.legByes}</b></span><small>Wd {score.extras.wides} · Nb {score.extras.noBalls} · B {score.extras.byes} · Lb {score.extras.legByes}</small></div></section>}</aside>
          <section className="match-dashboard-centre">{match.source==='EXTERNAL'?<><section className="match-panel external-player-panel" id="scorecard"><div className="panel-title"><div><span className="panel-overline">SCORECARD</span><h2>Batting and bowling</h2></div><span className="panel-live"><i/> provider synced</span></div>{displayedCards.length?displayedCards.map(card=><article className="external-innings" key={`${card.cycle}-${card.innings}`}><h3>{card.battingTeam} <b>{card.runs}/{card.wickets}</b><small>{card.overs} ov</small></h3><div className="external-scorecard-columns"><div><h4>Batting</h4><div className="external-stat-head"><span>PLAYER</span><span>R</span><span>B</span><span>4s</span><span>6s</span><span>SR</span></div>{card.batters.map(player=><div className="external-stat-row" key={player.name}><span title={player.dismissal??undefined}>{player.name}<small>{player.out?(player.dismissal??'out'):'not out'}</small></span><b>{player.runs}</b><span>{player.balls}</span><span>{player.fours}</span><span>{player.sixes}</span><span>{player.strikeRate??(player.balls?(player.runs*100/player.balls).toFixed(1):'0.0')}</span></div>)}</div><div><h4>Bowling</h4><div className="external-bowl-head"><span>PLAYER</span><span>O</span><span>R</span><span>W</span><span>ECON</span></div>{card.bowlers.map(player=><div className="external-bowl-row" key={player.name}><span>{player.name}</span><span>{Math.floor(player.balls/6)}.{player.balls%6}</span><span>{player.runs}</span><b>{player.wickets}</b><span>{player.economy??(player.balls?(player.runs/(player.balls/6)).toFixed(1):'0.0')}</span></div>)}</div></div></article>):<div className="empty-inline">Player scorecard detail is not available yet.</div>}{match.stale&&<p className="offline-banner">Provider data is stale · last update {match.lastSyncedAt?new Date(match.lastSyncedAt).toLocaleString():'unknown'}</p>}</section><section className="match-panel unavailable-delivery" id="commentary"><div className="panel-title"><div><span className="panel-overline">PROVIDER SCORE SNAPSHOT</span><h2>AI match updates</h2></div><span className="external-updated">Snapshot data</span></div><p>SportScore provides score and innings snapshots for this fixture, not a validated delivery sequence. Ball-by-ball commentary is unavailable. AI match updates and per-innings summaries are generated from these verified snapshots when provider and AI services are available; they are not delivery commentary.</p></section></>:<><section className="scorecard-section match-panel" id="scorecard"><button className="scorecard-toggle" onClick={()=>void showScorecard()} aria-expanded={cardOpen}><span><small className="panel-overline">SCORECARD</small>Current innings and player figures</span><ChevronDown size={18} className={cardOpen?'rotated':''}/></button>{cardOpen&&<div className="scorecard-content">{cardLoading?<div className="empty-inline" role="status">Loading scorecard…</div>:displayedCards.length===0?<div className="empty-inline">No scorecard detail is available yet.</div>:displayedCards.map(card=><article className="innings-card" key={`${card.cycle}-${card.innings}`}><h3>{`Innings ${card.innings} · ${card.battingTeam==='IND'?'India':'Australia'}`} <b>{card.runs}/{card.wickets}</b> <small>{card.overs} ov</small></h3><div className="scorecard-columns"><div><div className="table-head scorecard-head"><span>BATTER</span><span>R</span><span>B</span><span>4s</span><span>6s</span></div>{card.batters.length?card.batters.map(b=><div className="table-row" key={b.name}><span>{b.name}{b.out?' · out':' · not out'}</span><b>{b.runs}</b><span>{b.balls}</span><span>{b.fours}</span><span>{b.sixes}</span></div>):<div className="empty-inline">No batting detail available.</div>}</div><div><div className="table-head bowl-head"><span>BOWLER</span><span>O</span><span>R</span><span>W</span></div>{card.bowlers.map(b=><div className="table-row bowl-row" key={b.name}><span>{b.name}</span><span>{Math.floor(b.balls/6)}.{b.balls%6}</span><span>{b.runs}</span><b>{b.wickets}</b></div>)}</div></div></article>)}</div>}</section><section className="match-panel delivery-panel" id="commentary"><div className="panel-title"><div><span className="panel-overline">LIVE COMMENTARY</span><h2>Ball by ball</h2></div><span className="seq-label" aria-live="polite">SEQ {match.sequence}</span></div>{balls.length===0?<div className="empty-feed">Waiting for the first delivery.</div>:<><div className="recent-strip" aria-label="Recent deliveries">{balls.slice(-12).map(b=><span key={b.seq} className={`ball-chip ${b.delivery.wicket?'wicket':''} ${b.delivery.runs===4||b.delivery.runs===6?'boundary':''}`} title={`Sequence ${b.seq}`}>{deliveryText(b)}</span>)}</div><ol className="ball-feed" aria-label="Ball by ball commentary">{[...balls].reverse().map(ball=><li key={ball.seq}><span className="feed-over">{ball.over}</span><span className={`feed-outcome ${ball.delivery.wicket?'wicket':''}`}>{deliveryText(ball)}</span><span className="feed-text">{ball.commentary??(ball.delivery.wicket?`${ball.delivery.batter??'Batter'} out (${ball.delivery.wicket.kind})`:ball.delivery.kind==='ball'?`${ball.delivery.batter??'Batter'} · ${ball.delivery.batterRuns} run${ball.delivery.batterRuns===1?'':'s'}`:`${ball.delivery.kind} · ${ball.delivery.runs} run${ball.delivery.runs===1?'':'s'}`)}{ball.commentarySource==='fallback'?' · fallback':!ball.commentary?' · commentary pending':''}</span><small>#{ball.seq}</small></li>)}</ol></>}</section></>}</section>
          <aside className="match-dashboard-right"><AiMatchPanel user={user} event={aiEvent} matchId={matchId}/></aside>
        </div>
        <div className="match-prediction-area"><PredictionsPanel user={user} event={predictionEvent} matchId={matchId} available={match.source!=='EXTERNAL'} unavailableReason="SportScore has no validated delivery sequence for this fixture, so over totals cannot be settled safely." externalMatch={match.source==='EXTERNAL'?{format:match.format,scheduledAt:match.scheduledAt??null,homeName:match.teams.home.name,awayName:match.teams.away.name}:null}/></div>
        <footer className="match-footer">KRIKBUZZ LIVE <span>Seq {match.sequence} · scores from the match server</span></footer>
      </>}
    </div>
  </main>
}
