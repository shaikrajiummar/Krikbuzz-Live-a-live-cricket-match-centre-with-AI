import { ArrowRight, Mail, Shield, User as UserIcon } from 'lucide-react'
import { Link, Navigate } from 'react-router-dom'
import { useAuth } from '../../auth'
import { Navbar } from '../../components/layout/Navbar'
import { Badge, Card } from '../../components/ui'

export default function ProfilePage() {
  const { user, logout } = useAuth()
  if (!user) return <Navigate to="/login" replace />

  return (
    <div className="min-h-screen bg-[var(--kb-bg)]">
      <Navbar user={user} onLogout={logout} showMatchesLink />
      <main className="mx-auto max-w-2xl px-4 py-8 sm:px-6 sm:py-12">
        <Card className="p-6 sm:p-8">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-center gap-4">
              <div className="grid h-14 w-14 shrink-0 place-items-center rounded-2xl bg-[var(--kb-brand-100)] text-[var(--kb-brand-700)]">
                <UserIcon size={26} />
              </div>
              <div>
                <p className="text-[11px] font-bold uppercase tracking-[0.1em] text-[var(--kb-text-muted)]">
                  Account
                </p>
                <h1 className="text-2xl font-extrabold tracking-tight text-[var(--kb-text)]">
                  {user.name}
                </h1>
              </div>
            </div>
            <Badge tone={user.role === 'ADMIN' ? 'info' : 'live'}>
              <Shield size={12} />
              {user.role === 'ADMIN' ? 'Administrator' : 'Fan'}
            </Badge>
          </div>

          <div className="mt-6 grid gap-3 border-t border-[var(--kb-border-subtle)] pt-6">
            <div className="flex items-center gap-3 text-sm text-[var(--kb-text-secondary)]">
              <Mail size={16} className="text-[var(--kb-text-muted)]" />
              <span>{user.email}</span>
            </div>
          </div>

          <div className="mt-7 flex flex-wrap gap-3">
            <Link
              to={user.role === 'ADMIN' ? '/admin' : '/'}
              className="inline-flex h-10 items-center gap-2 rounded-xl bg-[var(--kb-brand-700)] px-4 text-sm font-semibold text-white transition hover:bg-[var(--kb-brand-800)] dark:text-[#052014]"
            >
              Open {user.role === 'ADMIN' ? 'admin dashboard' : 'live matches'}
              <ArrowRight size={16} />
            </Link>
          </div>
        </Card>
      </main>
    </div>
  )
}

