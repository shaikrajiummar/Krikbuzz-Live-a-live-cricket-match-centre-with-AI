import type { ButtonHTMLAttributes, HTMLAttributes, ReactNode } from 'react'

export function cn(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ')
}

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger'
type ButtonSize = 'sm' | 'md' | 'lg'

export function Button({
  variant = 'primary',
  size = 'md',
  className,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant
  size?: ButtonSize
}) {
  const variants: Record<ButtonVariant, string> = {
    primary:
      'bg-[var(--kb-brand-700)] text-white hover:bg-[var(--kb-brand-800)] dark:text-[#052014]',
    secondary:
      'border border-[var(--kb-border)] bg-[var(--kb-surface)] text-[var(--kb-text)] hover:bg-[var(--kb-surface-subtle)]',
    ghost:
      'bg-transparent text-[var(--kb-text-secondary)] hover:bg-[var(--kb-surface-subtle)] hover:text-[var(--kb-text)]',
    danger:
      'border border-[var(--kb-danger)]/30 bg-[var(--kb-danger-bg)] text-[var(--kb-danger)] hover:opacity-90',
  }

  const sizes: Record<ButtonSize, string> = {
    sm: 'h-8 px-3 text-xs rounded-lg gap-1.5',
    md: 'h-10 px-4 text-sm rounded-xl gap-2',
    lg: 'h-12 px-5 text-sm rounded-xl gap-2',
  }

  return (
    <button
      className={cn(
        'inline-flex cursor-pointer items-center justify-center font-semibold transition-all disabled:cursor-not-allowed disabled:opacity-50',
        variants[variant],
        sizes[size],
        className,
      )}
      {...props}
    />
  )
}

export function Card({
  className,
  ...props
}: HTMLAttributes<HTMLElement>) {
  return (
    <section
      className={cn(
        'min-w-0 rounded-2xl border border-[var(--kb-border)] bg-[var(--kb-surface)] p-4 shadow-[var(--kb-shadow-xs)] sm:p-5',
        className,
      )}
      {...props}
    />
  )
}

export function CardHeader({
  overline,
  title,
  action,
  className,
}: {
  overline?: string
  title: ReactNode
  action?: ReactNode
  className?: string
}) {
  return (
    <div className={cn('mb-4 flex items-start justify-between gap-3', className)}>
      <div className="min-w-0">
        {overline && (
          <p className="mb-1 text-[11px] font-bold uppercase tracking-[0.09em] text-[var(--kb-text-muted)]">
            {overline}
          </p>
        )}
        <h2 className="m-0 text-base font-bold leading-snug tracking-tight text-[var(--kb-text)]">
          {title}
        </h2>
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  )
}

type BadgeTone = 'neutral' | 'live' | 'warn' | 'danger' | 'info'

export function Badge({
  tone = 'neutral',
  className,
  children,
}: {
  tone?: BadgeTone
  className?: string
  children: ReactNode
}) {
  const tones: Record<BadgeTone, string> = {
    neutral: 'border border-[var(--kb-border)] bg-[var(--kb-surface-muted)] text-[var(--kb-text-secondary)]',
    live: 'bg-[var(--kb-live-bg)] text-[var(--kb-live)]',
    warn: 'bg-[var(--kb-warn-bg)] text-[var(--kb-warn)]',
    danger: 'bg-[var(--kb-danger-bg)] text-[var(--kb-danger)]',
    info: 'bg-[var(--kb-info-bg)] text-[var(--kb-info)]',
  }

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide whitespace-nowrap',
        tones[tone],
        className,
      )}
    >
      {children}
    </span>
  )
}

export function Skeleton({ className }: { className?: string }) {
  return <span className={cn('kb-skeleton', className)} aria-hidden="true" />
}

export function Alert({
  tone = 'danger',
  className,
  role = 'alert',
  children,
}: {
  tone?: 'danger' | 'warn' | 'info'
  className?: string
  role?: 'alert' | 'status'
  children: ReactNode
}) {
  const tones = {
    danger: 'border-[var(--kb-danger)]/25 bg-[var(--kb-danger-bg)] text-[var(--kb-danger)]',
    warn: 'border-[var(--kb-warn)]/25 bg-[var(--kb-warn-bg)] text-[var(--kb-warn)]',
    info: 'border-[var(--kb-info)]/25 bg-[var(--kb-info-bg)] text-[var(--kb-info)]',
  }

  return (
    <div
      role={role}
      className={cn(
        'rounded-xl border px-3.5 py-2.5 text-sm leading-relaxed',
        tones[tone],
        className,
      )}
    >
      {children}
    </div>
  )
}

