import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { api } from './api'
import {
  LEGACY_TOKEN_KEY,
  LEGACY_USER_KEY,
  SESSION_KEY,
  clearSession,
  readSessionUser,
  writeSession,
} from './services/session'
import type { User } from './types'

type AuthResult = { ok: true; user: User } | { ok: false; error: string }

type AuthValue = {
  user: User | null
  login: (body: { email: string; password: string }) => Promise<AuthResult>
  signup: (body: { name: string; email: string; password: string }) => Promise<AuthResult>
  logout: () => void
}

const AuthContext = createContext<AuthValue | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(readSessionUser)

  useEffect(() => {
    const sync = (event: StorageEvent) => {
      if (
        event.key === null ||
        event.key === SESSION_KEY ||
        event.key === LEGACY_TOKEN_KEY ||
        event.key === LEGACY_USER_KEY
      ) {
        setUser(readSessionUser())
      }
    }
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  }, [])

  const authenticate = useCallback(
    async (path: 'login' | 'signup', body: object): Promise<AuthResult> => {
      try {
        const data = await api.post<{ token: string; user: User }>(`/auth/${path}`, body)
        writeSession(data.token, data.user)
        setUser(data.user)
        return { ok: true, user: data.user }
      } catch (error) {
        return {
          ok: false,
          error: error instanceof Error ? error.message : 'Unable to sign in.',
        }
      }
    },
    [],
  )

  const logout = useCallback(() => {
    clearSession()
    setUser(null)
  }, [])

  return (
    <AuthContext.Provider
      value={{
        user,
        login: (body) => authenticate('login', body),
        signup: (body) => authenticate('signup', body),
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth(): AuthValue {
  const value = useContext(AuthContext)
  if (!value) throw new Error('useAuth must be used within AuthProvider')
  return value
}
