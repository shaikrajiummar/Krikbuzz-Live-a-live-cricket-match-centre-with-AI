import type { User } from '../types'

export const SESSION_KEY = 'krikbuzz-session'
export const LEGACY_TOKEN_KEY = 'krikbuzz-token'
export const LEGACY_USER_KEY = 'krikbuzz-user'

function isValidUser(value: unknown): value is User {
  if (!value || typeof value !== 'object') return false
  const candidate = value as Partial<User>
  return (
    typeof candidate.id === 'string' &&
    typeof candidate.email === 'string' &&
    typeof candidate.name === 'string' &&
    (candidate.role === 'FAN' || candidate.role === 'ADMIN')
  )
}

export function readSessionToken(): string | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as { token?: unknown } | null
      if (typeof parsed?.token === 'string' && parsed.token) {
        return parsed.token
      }
    }
  } catch {
    // Fall through to legacy token key.
  }
  try {
    return localStorage.getItem(LEGACY_TOKEN_KEY)
  } catch {
    return null
  }
}

export function readSessionUser(): User | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as { token?: unknown; user?: unknown } | null
      if (
        parsed &&
        typeof parsed.token === 'string' &&
        parsed.token &&
        isValidUser(parsed.user)
      ) {
        return parsed.user
      }
    }
    const token = localStorage.getItem(LEGACY_TOKEN_KEY)
    const legacy = JSON.parse(localStorage.getItem(LEGACY_USER_KEY) ?? 'null') as unknown
    return token && isValidUser(legacy) ? legacy : null
  } catch {
    return null
  }
}

export function writeSession(token: string, user: User): void {
  localStorage.setItem(SESSION_KEY, JSON.stringify({ token, user }))
  localStorage.removeItem(LEGACY_TOKEN_KEY)
  localStorage.removeItem(LEGACY_USER_KEY)
}

export function clearSession(): void {
  localStorage.removeItem(SESSION_KEY)
  localStorage.removeItem(LEGACY_TOKEN_KEY)
  localStorage.removeItem(LEGACY_USER_KEY)
}

