import { useEffect, useState, type MutableRefObject } from 'react'
import type { BallEvent, LiveEvent, SocketStatus } from '../types'

type SocketHandlers = {
  matchId: string
  enabled: boolean
  lastSeq: MutableRefObject<number>
  onBall: (ball: BallEvent) => void
  onEvent: (event: LiveEvent) => void
  onError: (message: string) => void
}

export function useMatchSocket({
  matchId,
  enabled,
  lastSeq,
  onBall,
  onEvent,
  onError,
}: SocketHandlers) {
  const [status, setStatus] = useState<SocketStatus>('connecting')

  useEffect(() => {
    if (!enabled) return
    let disposed = false
    let retry: ReturnType<typeof setTimeout> | undefined
    let socket: WebSocket | undefined
    let attempt = 0

    const connect = () => {
      if (disposed) return
      setStatus(attempt === 0 ? 'connecting' : 'reconnecting')
      const scheme = window.location.protocol === 'https:' ? 'wss' : 'ws'
      const apiOrigin = import.meta.env.VITE_API_BASE_URL?.trim() || window.location.origin
      const socketUrl = new URL('/ws', apiOrigin)
      socketUrl.protocol = scheme === 'wss' ? 'wss:' : 'ws:'
      socketUrl.searchParams.set('matchId', matchId)
      socketUrl.searchParams.set('since', String(lastSeq.current))

      socket = new WebSocket(socketUrl)

      socket.onopen = () => {
        const resumed = attempt > 0
        attempt = 0
        setStatus('live')
        if (resumed) onEvent({ type: 'reconnected' })
      }

      socket.onmessage = (event) => {
        try {
          const message = JSON.parse(String(event.data)) as
            | BallEvent
            | LiveEvent
            | { type: 'error'; status: number; error: string }

          if (message.type === 'error') {
            if (message.status >= 500) {
              setStatus('reconnecting')
              socket?.close()
              return
            }
            onError(message.error)
            setStatus('offline')
            socket?.close()
            return
          }

          if (message.type === 'ball') {
            onBall(message)
            return
          }

          onEvent(message)
        } catch {
          onError('Received an invalid live update')
          setStatus('offline')
        }
      }

      socket.onclose = () => {
        if (disposed) return
        attempt += 1
        setStatus('reconnecting')
        retry = setTimeout(connect, Math.min(1_000 * 2 ** Math.min(attempt - 1, 3), 8_000))
      }

      socket.onerror = () => socket?.close()
    }

    connect()
    return () => {
      disposed = true
      if (retry) clearTimeout(retry)
      socket?.close()
    }
  }, [enabled, matchId, lastSeq, onBall, onEvent, onError])

  return { status, setStatus }
}

