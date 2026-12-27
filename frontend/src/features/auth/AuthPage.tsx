import { useState, type FormEvent } from 'react'
import { ArrowRight, CircleDot, ShieldCheck } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../../auth'
import { ThemeToggle } from '../../components/layout/Navbar'
import { Alert, Button } from '../../components/ui'

export default function AuthPage({ mode }: { mode: 'login' | 'signup' }) {
  const signup = mode === 'signup'
  const { user, login, signup: register, logout } = useAuth()
  const navigate = useNavigate()
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [showPassword, setShowPassword] = useState(false)

  if (user) {
    const destination = user.role === 'ADMIN' ? '/admin' : '/'
    return (
      <main className="relative grid min-h-screen place-items-center bg-[var(--kb-bg)] px-4 py-10">
        <div className="absolute right-4 top-4">
          <ThemeToggle onDarkHeader={false} />
        </div>
        <section className="w-full max-w-[440px] rounded-2xl border border-[var(--kb-border)] bg-[var(--kb-surface)] p-7 shadow-[var(--kb-shadow-md)] sm:p-9">
          <Link to="/" className="inline-flex items-center gap-2 text-lg font-extrabold tracking-tight text-[var(--kb-text)]">
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-[var(--kb-brand-700)] text-[var(--kb-accent)]">
              <CircleDot size={20} />
            </span>
            <span>
              krik<span className="text-[var(--kb-brand-700)]">buzz</span>
            </span>
          </Link>
          <p className="mt-7 text-[11px] font-bold uppercase tracking-[0.12em] text-[var(--kb-brand-700)]">
            Active account
          </p>
          <h1 className="mt-2 text-2xl font-extrabold tracking-tight text-[var(--kb-text)] sm:text-3xl">
            Signed in as {user.name}.
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-[var(--kb-text-muted)]">
            This browser uses one active Krikbuzz account across its tabs.
          </p>
          <Link
            to={destination}
            className="mt-6 flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[var(--kb-brand-700)] px-5 text-sm font-semibold text-white transition hover:bg-[var(--kb-brand-800)] dark:text-[#052014]"
          >
            Continue to {user.role === 'ADMIN' ? 'admin dashboard' : 'live matches'}
            <ArrowRight size={17} />
          </Link>
          <Button variant="secondary" size="lg" onClick={logout} className="mt-3 w-full">
            Sign out and switch account
          </Button>
        </section>
      </main>
    )
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    setLoading(true)
    const form = new FormData(event.currentTarget)
    try {
      const result = signup
        ? await register({
            name: String(form.get('name')).trim(),
            email: String(form.get('email')).trim(),
            password: String(form.get('password')),
          })
        : await login({
            email: String(form.get('email')).trim(),
            password: String(form.get('password')),
          })
      if ('error' in result) {
        setError(result.error)
      } else {
        navigate(result.user.role === 'ADMIN' ? '/admin' : '/')
      }
    } catch {
      setError('Could not reach Krikbuzz. Please try again.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <main className="relative grid min-h-screen place-items-center bg-[var(--kb-bg)] px-4 py-10">
      <div className="pointer-events-none absolute inset-x-0 top-0 h-72 bg-[radial-gradient(ellipse_at_top,var(--kb-brand-100),transparent_70%)] opacity-60 dark:opacity-25" />
      <div className="absolute right-4 top-4 z-10">
        <ThemeToggle onDarkHeader={false} />
      </div>

      <section className="relative w-full max-w-[440px] rounded-2xl border border-[var(--kb-border)] bg-[var(--kb-surface)] p-7 shadow-[var(--kb-shadow-md)] sm:p-9">
        <Link to="/" className="inline-flex items-center gap-2 text-lg font-extrabold tracking-tight text-[var(--kb-text)]">
          <span className="grid h-9 w-9 place-items-center rounded-xl bg-[var(--kb-brand-700)] text-[var(--kb-accent)]">
            <CircleDot size={20} />
          </span>
          <span>
            krik<span className="text-[var(--kb-brand-700)]">buzz</span>
          </span>
        </Link>

        <p className="mt-7 text-[11px] font-bold uppercase tracking-[0.12em] text-[var(--kb-brand-700)]">
          Your matchday, live
        </p>
        <h1 className="mt-2 text-3xl font-extrabold tracking-tight text-[var(--kb-text)]">
          {signup ? 'Join the conversation.' : 'Welcome back.'}
        </h1>
        <p className="mt-2 text-sm text-[var(--kb-text-muted)]">
          {signup
            ? 'Create your fan account and follow every moment.'
            : 'Sign in to get back to the action.'}
        </p>

        <form onSubmit={handleSubmit} className="mt-7 grid gap-4">
          {signup && (
            <label htmlFor="auth-name" className="grid gap-1.5 text-sm font-semibold text-[var(--kb-text-secondary)]">
              Your name
              <input
                id="auth-name"
                name="name"
                autoComplete="name"
                required
                maxLength={80}
                placeholder="Your name"
                className="h-11 w-full rounded-xl border border-[var(--kb-border)] bg-[var(--kb-surface-muted)] px-3.5 text-sm font-normal text-[var(--kb-text)] placeholder:text-[var(--kb-text-muted)] focus:border-[var(--kb-brand-500)]"
              />
            </label>
          )}

          <label htmlFor="auth-email" className="grid gap-1.5 text-sm font-semibold text-[var(--kb-text-secondary)]">
            Email address
            <input
              id="auth-email"
              name="email"
              type="email"
              autoComplete="email"
              required
              placeholder="you@example.com"
              className="h-11 w-full rounded-xl border border-[var(--kb-border)] bg-[var(--kb-surface-muted)] px-3.5 text-sm font-normal text-[var(--kb-text)] placeholder:text-[var(--kb-text-muted)] focus:border-[var(--kb-brand-500)]"
            />
          </label>

          <label htmlFor="auth-password" className="grid gap-1.5 text-sm font-semibold text-[var(--kb-text-secondary)]">
            Password
            <div className="relative">
              <input
                id="auth-password"
                name="password"
                type={showPassword ? 'text' : 'password'}
                autoComplete={signup ? 'new-password' : 'current-password'}
                minLength={signup ? 8 : 1}
                required
                placeholder={signup ? 'At least 8 characters' : 'Your password'}
                className="h-11 w-full rounded-xl border border-[var(--kb-border)] bg-[var(--kb-surface-muted)] pl-3.5 pr-16 text-sm font-normal text-[var(--kb-text)] placeholder:text-[var(--kb-text-muted)] focus:border-[var(--kb-brand-500)]"
              />
              <button
                type="button"
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                aria-pressed={showPassword}
                onClick={() => setShowPassword((value) => !value)}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 cursor-pointer rounded-lg px-2.5 py-1 text-xs font-bold text-[var(--kb-brand-700)] transition hover:bg-[var(--kb-brand-50)]"
              >
                {showPassword ? 'Hide' : 'Show'}
              </button>
            </div>
          </label>

          {error && <Alert>{error}</Alert>}

          <Button type="submit" size="lg" disabled={loading} className="mt-1 w-full">
            {loading ? 'Please wait…' : signup ? 'Create account' : 'Sign in'}
            <ArrowRight size={17} />
          </Button>
        </form>

        <p className="mt-6 text-center text-sm text-[var(--kb-text-muted)]">
          {signup ? 'Already a member?' : 'New to Krikbuzz?'}{' '}
          <Link
            to={signup ? '/login' : '/signup'}
            className="font-bold text-[var(--kb-brand-700)] hover:underline"
          >
            {signup ? 'Sign in' : 'Create an account'}
          </Link>
        </p>

        <div className="mt-5 flex items-center justify-center gap-2 border-t border-[var(--kb-border-subtle)] pt-4 text-xs text-[var(--kb-text-muted)]">
          <ShieldCheck size={15} />
          Your account is protected
        </div>
      </section>
    </main>
  )
}

