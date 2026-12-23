import { useState } from 'react'
import { ArrowRight, CircleDot, ShieldCheck, Trophy } from 'lucide-react'
import { BrowserRouter, Link, Navigate, Route, Routes, useNavigate } from 'react-router-dom'
import { AuthProvider, useAuth } from './auth'
import './App.css'

function AuthPage({ mode }: { mode: 'login' | 'signup' }) {
  const signup = mode === 'signup'; const { user, login, signup: register } = useAuth(); const navigate = useNavigate()
  const [error, setError] = useState(''); const [loading, setLoading] = useState(false)
  if (user) return <Navigate to="/" replace />
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError(''); setLoading(true); const form = new FormData(event.currentTarget)
    try {
      const result = signup ? await register({ name:String(form.get('name')), email:String(form.get('email')), password:String(form.get('password')) }) : await login({ email:String(form.get('email')), password:String(form.get('password')) })
      if ('error' in result) setError(result.error); else navigate('/')
    } catch { setError('Could not reach Krikbuzz. Please try again.') } finally { setLoading(false) }
  }
  return <main className="auth-wrap"><section className="auth-card"><Link className="brand" to="/"><span className="brand-mark"><CircleDot size={22}/></span> krik<span>buzz</span></Link><p className="eyebrow">YOUR MATCHDAY, LIVE</p><h1>{signup?'Join the conversation.':'Welcome back.'}</h1><p className="muted">{signup?'Create your fan account and follow every moment.':'Sign in to get back to the action.'}</p>
    <form onSubmit={submit}>{signup&&<label>Your name<input name="name" autoComplete="name" required maxLength={80} placeholder="Your name"/></label>}<label>Email address<input name="email" type="email" autoComplete="email" required placeholder="you@example.com"/></label><label>Password<input name="password" type="password" autoComplete={signup?'new-password':'current-password'} minLength={signup?8:1} required placeholder={signup?'At least 8 characters':'Your password'}/></label>{error&&<p role="alert" className="error">{error}</p>}<button className="primary" disabled={loading}>{loading?'Please wait…':signup?'Create account':'Sign in'} <ArrowRight size={17}/></button></form>
    <p className="switch">{signup?'Already a member?':'New to Krikbuzz?'} <Link to={signup?'/login':'/signup'}>{signup?'Sign in':'Create an account'}</Link></p><div className="secure"><ShieldCheck size={16}/> Your account is protected</div></section></main>
}

function Home() {
  const { user, logout } = useAuth()
  return <main className="home"><nav><Link className="brand" to="/"><span className="brand-mark"><CircleDot size={22}/></span> krik<span>buzz</span></Link><div className="nav-user">{user?<><span>{user.name}</span><button className="text-button" onClick={logout}>Sign out</button></>:<><Link to="/login">Sign in</Link><Link className="nav-cta" to="/signup">Join free</Link></>}</div></nav>
    <section className="hero"><div className="hero-copy"><p className="eyebrow"><span className="live-dot"/> THE GAME, AS IT HAPPENS</p><h1>Every ball.<br/><em>Every moment.</em></h1><p className="hero-lede">The home of live cricket. Follow the action, find your people, and feel every turn of the game.</p><Link className="primary explore" to={user?'#match':'/signup'}>{user?'Explore match centre':'Get started'} <ArrowRight size={18}/></Link></div><div className="hero-score"><div className="score-top"><span>INTERNATIONAL T20</span><span className="live-pill"><i/> COMING SOON</span></div><div className="teams"><div><span className="flag">🇮🇳</span><b>IND</b><small>India</small></div><span className="vs">v</span><div><span className="flag">🇦🇺</span><b>AUS</b><small>Australia</small></div></div><div className="score-note"><Trophy size={17}/> Your match centre is warming up</div></div></section>
    <section id="match" className="features"><article><span className="feature-icon"><CircleDot/></span><h2>Live, ball by ball</h2><p>Stay close to every delivery with real-time score updates and commentary.</p></article><article><span className="feature-icon"><Trophy/></span><h2>Make your call</h2><p>Predict the over, back your cricket instincts, and climb the leaderboard.</p></article><article><span className="feature-icon"><ShieldCheck/></span><h2>Fans in the stands</h2><p>Share the match with fellow fans in a lively, welcoming chat.</p></article></section><footer>KRIKBUZZ LIVE <span>Built for the love of cricket.</span></footer></main>
}
export default function App(){return <AuthProvider><BrowserRouter><Routes><Route path="/" element={<Home/>}/><Route path="/login" element={<AuthPage mode="login"/>}/><Route path="/signup" element={<AuthPage mode="signup"/>}/></Routes></BrowserRouter></AuthProvider>}
