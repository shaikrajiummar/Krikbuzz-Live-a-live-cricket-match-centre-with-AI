import { CircleDot, LogOut, Moon, Sun, User as UserIcon } from 'lucide-react'
import { Link, useLocation } from 'react-router-dom'
import { useTheme } from '../../hooks/useTheme'
import type { MinimalUser } from '../../types'

export function Brand({ to = '/' }: { to?: string }) {
  return (
    <Link
      to={to}
      className="inline-flex shrink-0 items-center gap-2 text-lg font-extrabold tracking-tight text-white"
    >
      <span className="grid h-8 w-8 place-items-center rounded-xl bg-white/15 text-[var(--kb-accent)] ring-1 ring-white/20">
        <CircleDot size={19} strokeWidth={2.25} />
      </span>
      <span>
        krik<span className="text-[var(--kb-accent)]">buzz</span>
      </span>
    </Link>
  )
}

export function ThemeToggle({ onDarkHeader = true }: { onDarkHeader?: boolean }) {
  const { isDark, toggleTheme } = useTheme()

  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
      title={isDark ? 'Light mode' : 'Dark mode'}
      className={
        onDarkHeader
          ? 'grid h-9 w-9 cursor-pointer place-items-center rounded-xl border border-white/15 bg-white/10 text-white transition hover:bg-white/20'
          : 'grid h-9 w-9 cursor-pointer place-items-center rounded-xl border border-[var(--kb-border)] bg-[var(--kb-surface)] text-[var(--kb-text)] transition hover:bg-[var(--kb-surface-subtle)]'
      }
    >
      {isDark ? <Sun size={16} /> : <Moon size={16} />}
    </button>
  )
}

export function Navbar({
  user,
  onLogout,
  showMatchesLink = false,
}: {
  user: MinimalUser
  onLogout: () => void
  showMatchesLink?: boolean
}) {
  const { pathname } = useLocation()

  return (
    <header className="sticky top-0 z-30 border-b border-white/10 bg-[var(--kb-header-bg)] text-[var(--kb-header-fg)] shadow-sm">
      <div className="mx-auto flex h-14 max-w-[1440px] items-center justify-between gap-3 px-4 sm:h-16 sm:px-6">
        <div className="flex items-center gap-5">
          <Brand />
          {showMatchesLink && (
            <nav aria-label="Primary navigation" className="hidden items-center gap-1 sm:flex">
              <Link
                to="/"
                className={`rounded-lg px-3 py-1.5 text-sm font-semibold transition ${
                  pathname === '/'
                    ? 'bg-white/15 text-white'
                    : 'text-white/80 hover:bg-white/10 hover:text-white'
                }`}
              >
                Matches
              </Link>
              {user?.role === 'ADMIN' && (
                <Link
                  to="/admin"
                  className="rounded-lg px-3 py-1.5 text-sm font-semibold text-white/80 transition hover:bg-white/10 hover:text-white"
                >
                  Admin
                </Link>
              )}
            </nav>
          )}
        </div>

        <div className="flex items-center gap-2 sm:gap-3">
          <ThemeToggle />
          {user ? (
            <>
              <Link
                to="/profile"
                className="inline-flex h-9 items-center gap-1.5 rounded-xl px-2.5 text-sm font-medium text-white/90 transition hover:bg-white/10 hover:text-white"
              >
                <UserIcon size={15} className="shrink-0 opacity-80" />
                <span className="max-w-[100px] truncate sm:max-w-[150px]">{user.name}</span>
              </Link>
              <button
                type="button"
                onClick={onLogout}
                className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl border border-white/15 bg-white/10 px-3 text-xs font-semibold text-white transition hover:bg-white/20 sm:text-sm"
              >
                <LogOut size={14} />
                <span className="hidden sm:inline">Sign out</span>
              </button>
            </>
          ) : (
            <>
              <Link
                to="/login"
                className="inline-flex h-9 items-center rounded-xl px-3 text-xs font-semibold text-white/90 transition hover:bg-white/10 hover:text-white sm:text-sm"
              >
                Sign in
              </Link>
              <Link
                to="/signup"
                className="inline-flex h-9 items-center rounded-xl bg-[var(--kb-accent)] px-3.5 text-xs font-bold text-[#082c1d] transition hover:brightness-95 sm:text-sm"
              >
                Join free
              </Link>
            </>
          )}
        </div>
      </div>
    </header>
  )
}

