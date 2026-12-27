import { Component, type ErrorInfo, type ReactNode } from 'react'

interface Props {
  children: ReactNode
  fallback?: ReactNode
}

interface State {
  hasError: boolean
  message: string
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, message: '' }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error.message || 'An unexpected error occurred.' }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('UI ErrorBoundary caught an error:', error, info)
  }

  render() {
    if (this.state.hasError) {
      if (this.props.fallback) return this.props.fallback
      return (
        <div
          role="alert"
          className="mx-auto my-12 max-w-lg rounded-2xl border border-[var(--kb-border)] bg-[var(--kb-surface)] p-6 text-center shadow-[var(--kb-shadow-sm)]"
        >
          <p className="text-xs font-bold uppercase tracking-widest text-[var(--kb-danger)]">
            Something went wrong
          </p>
          <h2 className="mt-2 text-lg font-bold text-[var(--kb-text)]">
            Unable to render this view
          </h2>
          <p className="mt-2 text-sm text-[var(--kb-text-muted)]">{this.state.message}</p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-5 inline-flex h-10 cursor-pointer items-center justify-center rounded-xl bg-[var(--kb-brand-700)] px-5 text-sm font-semibold text-white transition hover:bg-[var(--kb-brand-800)]"
          >
            Reload page
          </button>
        </div>
      )
    }

    return this.props.children
  }
}

