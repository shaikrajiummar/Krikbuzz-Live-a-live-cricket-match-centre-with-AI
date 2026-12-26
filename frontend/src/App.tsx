import { useEffect, useState } from 'react'
import { ArrowRight, CircleDot, ShieldCheck } from 'lucide-react'
import { BrowserRouter, Link, Navigate, Route, Routes, useNavigate, useParams } from 'react-router-dom'
import { AuthProvider, useAuth } from './auth'
import { api } from './api'
import MatchCentre from './MatchCentre'
import AdminDashboard from './AdminDashboard'
import './App.css'
import './phase5.css'
import './admin.css'

function AuthPage({ mode }: { mode: 'login' | 'signup' }) {
  const signup = mode === 'signup'; const { user, login, signup: register } = useAuth(); const navigate = useNavigate()
  const [error, setError] = useState(''); const [loading, setLoading] = useState(false); const [showPassword, setShowPassword] = useState(false)
  if (user) return <Navigate to={user.role === 'ADMIN' ? '/admin' : '/'} replace />
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError(''); setLoading(true); const form = new FormData(event.currentTarget)
    try {
      const result = signup ? await register({ name: String(form.get('name')).trim(), email: String(form.get('email')).trim(), password: String(form.get('password')) }) : await login({ email: String(form.get('email')).trim(), password: String(form.get('password')) })
      if ('error' in result) setError(result.error); else navigate(result.user.role === 'ADMIN' ? '/admin' : '/')
    } catch { setError('Could not reach Krikbuzz. Please try again.') } finally { setLoading(false) }
  }
  return <main className="auth-wrap"><section className="auth-card"><Link className="brand" to="/"><span className="brand-mark"><CircleDot size={21}/></span> krik<span>buzz</span></Link><p className="eyebrow">YOUR MATCHDAY, LIVE</p><h1>{signup ? 'Join the conversation.' : 'Welcome back.'}</h1><p className="muted">{signup ? 'Create your fan account and follow every moment.' : 'Sign in to get back to the action.'}</p>
    <form onSubmit={submit}>{signup && <label htmlFor="auth-name">Your name<input id="auth-name" name="name" autoComplete="name" required maxLength={80} placeholder="Your name"/></label>}<label htmlFor="auth-email">Email address<input id="auth-email" name="email" type="email" autoComplete="email" required placeholder="you@example.com"/></label><label htmlFor="auth-password">Password<span className="password-field"><input id="auth-password" name="password" type={showPassword ? 'text' : 'password'} autoComplete={signup ? 'new-password' : 'current-password'} minLength={signup ? 8 : 1} required placeholder={signup ? 'At least 8 characters' : 'Your password'}/><button type="button" className="password-toggle" aria-label={showPassword ? 'Hide password' : 'Show password'} aria-pressed={showPassword} onClick={() => setShowPassword(value => !value)}>{showPassword ? 'Hide' : 'Show'}</button></span></label>{error && <p role="alert" className="error">{error}</p>}<button className="primary" disabled={loading}>{loading ? 'Please wait…' : signup ? 'Create account' : 'Sign in'} <ArrowRight size={17}/></button></form>
    <p className="switch">{signup ? 'Already a member?' : 'New to Krikbuzz?'} <Link to={signup ? '/login' : '/signup'}>{signup ? 'Sign in' : 'Create an account'}</Link></p><div className="secure"><ShieldCheck size={16}/> Your account is protected</div></section></main>
}

type MatchSummary = { id:string; format:string; status:string; sequence:number; teams:{home:{name:string};away:{name:string}}; score:{cycle:number;innings:number;runs:number;wickets:number;overs:string;battingTeam:string} }
function Home() {
  const { user, logout } = useAuth(); const [matches,setMatches]=useState<MatchSummary[]>([]); const [error,setError]=useState(''); const [loading,setLoading]=useState(true)
  useEffect(()=>{let active=true; void api.get<{matches:MatchSummary[]}>('/matches').then(data=>{if(active)setMatches(data.matches)}).catch(e=>{if(active)setError(e instanceof Error?e.message:'Matches could not be loaded')}).finally(()=>{if(active)setLoading(false)});return()=>{active=false}},[])
  return <main className="match-page"><header className="match-nav"><Link className="brand" to="/"><span className="brand-mark"><CircleDot size={21}/></span> krik<span>buzz</span></Link><div className="nav-user">{user?<><Link to="/profile">{user.name}</Link><button className="text-button" onClick={logout}>Sign out</button></>:<><Link to="/login">Sign in</Link><Link className="nav-cta" to="/signup">Join free</Link></>}</div></header><div className="home-shell"><div className="home-intro"><p className="eyebrow">KRICKBUZZ LIVE · MATCH CENTRE</p><h1>Every ball, in focus.</h1><p>Live scores and match detail, straight from the scorer.</p></div><div className="home-section-title"><h2>Matches</h2><span>{matches.length} listed</span></div>{loading?<div className="match-loading" role="status">Loading matches…</div>:error?<p className="error" role="alert">{error}</p>:matches.length===0?<p className="empty-inline">No matches are available yet.</p>:<div className="match-discovery">{matches.map(match=><Link className="discovery-match" to={`/matches/${match.id}`} key={match.id}><div className="discovery-meta"><span>{match.format}</span><span className={match.status==='LIVE'?'home-live':''}>{match.status==='LIVE'?'LIVE':match.status}</span></div><div className="discovery-teams"><span>{match.teams.home.name}</span><b>{match.score.battingTeam==='IND'?`${match.score.runs}/${match.score.wickets}`:'—'}</b></div><div className="discovery-teams"><span>{match.teams.away.name}</span><b>{match.score.battingTeam==='AUS'?`${match.score.runs}/${match.score.wickets}`:'—'}</b></div><div className="discovery-footer">{match.score.overs} overs · cycle {match.score.cycle}<ArrowRight size={16}/></div></Link>)}</div>}</div></main>
}

function MatchRoute() { const { id }=useParams(); const {user,logout}=useAuth(); return id ? <MatchCentre matchId={id} user={user} logout={logout}/> : <Navigate to="/" replace/> }
function Profile() { const {user,logout}=useAuth(); if(!user)return <Navigate to="/login" replace/>; return <main className="match-page"><header className="match-nav"><Link className="brand" to="/">krik<span>buzz</span></Link><button onClick={logout}>Sign out</button></header><section className="home-shell"><p className="eyebrow">ACCOUNT</p><h1>{user.name}</h1><p>{user.email}</p><p>Role: {user.role === 'ADMIN' ? 'Administrator' : 'Fan'}</p><Link to={user.role==='ADMIN'?'/admin':'/matches/demo'}>Open {user.role==='ADMIN'?'admin dashboard':'live match'}</Link></section></main> }
function AdminGate() { const {user,logout}=useAuth(); return user?.role==='ADMIN'?<AdminDashboard currentUserId={user.id} currentUserName={user.name} onLogout={logout}/>:<Navigate to={user?'/':'/login'} replace/> }
export default function App() { return <AuthProvider><BrowserRouter><Routes><Route path="/" element={<Home/>}/><Route path="/matches/:id" element={<MatchRoute/>}/><Route path="/login" element={<AuthPage mode="login"/>}/><Route path="/signup" element={<AuthPage mode="signup"/>}/><Route path="/profile" element={<Profile/>}/><Route path="/admin" element={<AdminGate/>}/><Route path="/admin/*" element={<AdminGate/>}/><Route path="*" element={<Navigate to="/" replace/>}/></Routes></BrowserRouter></AuthProvider> }
