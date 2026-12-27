import { useEffect, useRef, useState, type FormEvent } from 'react'
import { MessageSquare, Mic, Send, Sparkles } from 'lucide-react'
import { api } from './api'
import { Alert, Badge, Button, Card, CardHeader } from './components/ui'
import type { ChatMessage, InningsSummary, MinimalUser, SnapshotUpdate } from './types'

type PanelEvent = {
  type: string
  message?: ChatMessage
  summary?: string
  highlights?: string[]
  cycle?: number
  innings?: number
  update?: SnapshotUpdate
}

type SpeechRecognitionLike = {
  lang: string
  continuous: boolean
  interimResults: boolean
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null
  onerror: (() => void) | null
  onend: (() => void) | null
  start: () => void
  stop: () => void
}

type SpeechWindow = Window & {
  SpeechRecognition?: new () => SpeechRecognitionLike
  webkitSpeechRecognition?: new () => SpeechRecognitionLike
}

const SUGGESTED_QUESTIONS = [
  'Who is the top scorer?',
  'What is the current score?',
  'How many fours and sixes?',
]

export default function AiMatchPanel({
  user,
  event,
  matchId = 'demo',
}: {
  user: MinimalUser
  event: PanelEvent | null
  matchId?: string
}) {
  const [question, setQuestion] = useState('')
  const [answer, setAnswer] = useState('')
  const [answers, setAnswers] = useState<Array<{ q: string; a: string }>>([])
  const [asking, setAsking] = useState(false)
  const [askError, setAskError] = useState('')

  const [text, setText] = useState('')
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [chatError, setChatError] = useState('')

  const [summaries, setSummaries] = useState<InningsSummary[]>([])
  const [snapshotUpdate, setSnapshotUpdate] = useState<SnapshotUpdate | null>(null)
  const [listening, setListening] = useState(false)
  const [activeTool, setActiveTool] = useState<'chat' | 'ask'>(() =>
    typeof window !== 'undefined' && window.location.hash === '#ask' ? 'ask' : 'chat',
  )
  const recognition = useRef<SpeechRecognitionLike | null>(null)

  const refreshHistory = () => {
    void api
      .get<{ messages: ChatMessage[] }>(`/matches/${matchId}/chat?limit=50`)
      .then((data) =>
        setMessages((current) => {
          const seen = new Set(current.map((item) => item.id))
          return [...current, ...data.messages.filter((item) => !seen.has(item.id))].slice(-100)
        }),
      )
      .catch((error: unknown) =>
        setChatError(error instanceof Error ? error.message : 'Chat unavailable'),
      )

    void api
      .get<{ summaries: InningsSummary[]; snapshotUpdate?: SnapshotUpdate | null }>(
        `/matches/${matchId}/summaries`,
      )
      .then((data) => {
        setSummaries(data.summaries)
        setSnapshotUpdate(data.snapshotUpdate ?? null)
      })
      .catch(() => undefined)
  }

  useEffect(() => {
    refreshHistory()
  }, [matchId])

  useEffect(() => {
    const syncHash = () => setActiveTool(window.location.hash === '#ask' ? 'ask' : 'chat')
    window.addEventListener('hashchange', syncHash)
    return () => window.removeEventListener('hashchange', syncHash)
  }, [])

  useEffect(() => {
    if (event?.type === 'reconnected' || event?.type === 'score_update') {
      refreshHistory()
    }
    if (event?.type === 'chat_message' && event.message) {
      setMessages((current) =>
        current.some((m) => m.id === event.message!.id)
          ? current
          : [...current, event.message!].slice(-100),
      )
    }
    if (event?.type === 'innings_summary' && event.summary) {
      setSummaries((current) => [
        {
          cycle: event.cycle ?? 1,
          innings: event.innings ?? 1,
          summary: event.summary!,
          highlights: event.highlights ?? [],
          status: 'ai',
        },
        ...current.filter((item) => item.cycle !== event.cycle || item.innings !== event.innings),
      ])
    }
    if (event?.type === 'snapshot_ai_update' && event.update) {
      setSnapshotUpdate(event.update)
    }
  }, [event])

  async function handleAsk(e: FormEvent) {
    e.preventDefault()
    setAsking(true)
    setAskError('')
    try {
      const q = question.trim()
      const result = await api.post<{ answer: string }>(`/matches/${matchId}/ask`, { question: q })
      setAnswer(result.answer)
      setAnswers((current) => [...current, { q, a: result.answer }])
      setQuestion('')
    } catch (error) {
      setAskError(error instanceof Error ? error.message : 'Could not answer')
    } finally {
      setAsking(false)
    }
  }

  async function handleSend(e: FormEvent) {
    e.preventDefault()
    setChatError('')
    if (!user) {
      setChatError('Sign in to join fan chat.')
      return
    }
    try {
      const result = await api.post<{ message: ChatMessage }>(`/matches/${matchId}/chat`, { text })
      setMessages((current) =>
        current.some((m) => m.id === result.message.id) ? current : [...current, result.message],
      )
      setText('')
    } catch (error) {
      setChatError(error instanceof Error ? error.message : 'Could not send message')
    }
  }

  function startVoice() {
    const browser = window as SpeechWindow
    const Constructor = browser.SpeechRecognition ?? browser.webkitSpeechRecognition
    if (!Constructor) {
      setAskError('Voice input is not supported in this browser. You can type your question.')
      return
    }
    try {
      const current = new Constructor()
      recognition.current = current
      current.lang = navigator.language
      current.continuous = false
      current.interimResults = false
      current.onresult = (ev) => {
        const transcript = Array.from(ev.results)
          .map((result) => result[0]?.transcript ?? '')
          .join(' ')
          .trim()
        if (transcript) setQuestion((value) => (value ? `${value} ${transcript}` : transcript))
      }
      current.onerror = () => setAskError('Microphone access was unavailable. Type your question instead.')
      current.onend = () => setListening(false)
      current.start()
      setAskError('')
      setListening(true)
    } catch {
      setListening(false)
      setAskError('Microphone access was unavailable. Type your question instead.')
    }
  }

  return (
    <div className="grid gap-4">
      {snapshotUpdate && (
        <Card className="bg-[var(--kb-surface)]">
          <CardHeader
            overline="AI Match Update · Scorecard Snapshot"
            title="Verified match update"
            action={
              <span className="text-xs text-[var(--kb-text-muted)]">
                {new Date(snapshotUpdate.generatedAt).toLocaleTimeString()}
              </span>
            }
          />
          <p className="text-sm leading-relaxed text-[var(--kb-text-secondary)]">
            {snapshotUpdate.summary}
          </p>
          {snapshotUpdate.highlights.length > 0 && (
            <ul className="mt-3 list-disc space-y-1 pl-5 text-xs leading-relaxed text-[var(--kb-text-secondary)]">
              {snapshotUpdate.highlights.map((highlight, index) => (
                <li key={index}>{highlight}</li>
              ))}
            </ul>
          )}
          {snapshotUpdate.inningsSummaries?.map((item) => (
            <div
              key={item.innings}
              className="mt-4 border-t border-[var(--kb-border-subtle)] pt-3"
            >
              <h3 className="text-xs font-bold uppercase tracking-wide text-[var(--kb-text)]">
                Innings {item.innings} summary
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-[var(--kb-text-secondary)]">
                {item.summary}
              </p>
              <ul className="mt-1.5 list-disc space-y-0.5 pl-4 text-xs text-[var(--kb-text-muted)]">
                {item.highlights.map((highlight, index) => (
                  <li key={index}>{highlight}</li>
                ))}
              </ul>
            </div>
          ))}
          <p className="mt-3 text-[11px] text-[var(--kb-text-muted)]">
            Generated from provider score snapshots; not ball-by-ball commentary.
          </p>
        </Card>
      )}

      <Card className="overflow-hidden p-0 sm:p-0">
        <div
          role="tablist"
          aria-label="Match conversation tools"
          className="grid grid-cols-2 border-b border-[var(--kb-border)] bg-[var(--kb-surface-muted)]"
        >
          <button
            id="chat-tab"
            type="button"
            role="tab"
            aria-selected={activeTool === 'chat'}
            aria-controls="chat"
            onClick={() => {
              setActiveTool('chat')
              history.replaceState(null, '', '#chat')
            }}
            className={`inline-flex h-11 cursor-pointer items-center justify-center gap-1.5 border-b-2 text-xs font-bold transition ${
              activeTool === 'chat'
                ? 'border-[var(--kb-brand-700)] bg-[var(--kb-surface)] text-[var(--kb-brand-700)]'
                : 'border-transparent text-[var(--kb-text-muted)] hover:text-[var(--kb-text)]'
            }`}
          >
            <MessageSquare size={14} />
            Fan chat
          </button>
          <button
            id="ask-tab"
            type="button"
            role="tab"
            aria-selected={activeTool === 'ask'}
            aria-controls="ask"
            onClick={() => {
              setActiveTool('ask')
              history.replaceState(null, '', '#ask')
            }}
            className={`inline-flex h-11 cursor-pointer items-center justify-center gap-1.5 border-b-2 text-xs font-bold transition ${
              activeTool === 'ask'
                ? 'border-[var(--kb-brand-700)] bg-[var(--kb-surface)] text-[var(--kb-brand-700)]'
                : 'border-transparent text-[var(--kb-text-muted)] hover:text-[var(--kb-text)]'
            }`}
          >
            <Sparkles size={14} />
            Ask the match
          </button>
        </div>

        <section
          id="ask"
          role="tabpanel"
          aria-labelledby="ask-tab"
          hidden={activeTool !== 'ask'}
          className="p-4"
        >
          <CardHeader overline="Ask the Match" title="Match answers" className="mb-3" />
          <div className="mb-3 flex flex-wrap gap-1.5">
            {SUGGESTED_QUESTIONS.map((value) => (
              <button
                key={value}
                type="button"
                onClick={() => setQuestion(value)}
                className="cursor-pointer rounded-full border border-[var(--kb-border)] bg-[var(--kb-surface-muted)] px-2.5 py-1 text-xs font-medium text-[var(--kb-text-secondary)] transition hover:border-[var(--kb-brand-500)]/50 hover:text-[var(--kb-brand-700)]"
              >
                {value}
              </button>
            ))}
          </div>

          <form onSubmit={handleAsk} className="flex gap-1.5">
            <label className="visually-hidden" htmlFor="match-question">
              Question about the match
            </label>
            <input
              id="match-question"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              maxLength={400}
              placeholder="Ask about this match"
              className="h-10 min-w-0 flex-1 rounded-xl border border-[var(--kb-border)] bg-[var(--kb-surface-muted)] px-3 text-sm text-[var(--kb-text)] placeholder:text-[var(--kb-text-muted)] focus:border-[var(--kb-brand-500)]"
            />
            <button
              type="button"
              onClick={startVoice}
              aria-label={listening ? 'Listening for your question' : 'Ask by voice'}
              aria-pressed={listening}
              className={`grid h-10 w-10 shrink-0 cursor-pointer place-items-center rounded-xl border transition ${
                listening
                  ? 'border-[var(--kb-brand-500)] bg-[var(--kb-brand-100)] text-[var(--kb-brand-700)]'
                  : 'border-[var(--kb-border)] bg-[var(--kb-surface)] text-[var(--kb-brand-700)] hover:bg-[var(--kb-surface-subtle)]'
              }`}
            >
              <Mic size={16} />
            </button>
            <Button type="submit" size="md" disabled={asking || !question.trim()}>
              {asking ? '…' : 'Ask'}
            </Button>
          </form>

          {askError && <Alert className="mt-3 text-xs">{askError}</Alert>}

          <div
            aria-live="polite"
            className="mt-3 rounded-xl border border-[var(--kb-border-subtle)] bg-[var(--kb-surface-muted)] p-3 text-sm leading-relaxed text-[var(--kb-text-secondary)]"
          >
            {answer || 'Answers use verified match data.'}
          </div>

          {answers.length > 1 && (
            <details className="mt-3 text-xs text-[var(--kb-text-muted)]">
              <summary className="cursor-pointer font-semibold text-[var(--kb-text-secondary)]">
                Earlier questions ({answers.length - 1})
              </summary>
              <div className="mt-2 space-y-2">
                {answers.slice(0, -1).map((item, i) => (
                  <p key={i} className="rounded-lg bg-[var(--kb-surface-muted)] p-2">
                    <strong className="block text-[var(--kb-text)]">{item.q}</strong>
                    {item.a}
                  </p>
                ))}
              </div>
            </details>
          )}
        </section>

        <section
          id="chat"
          role="tabpanel"
          aria-labelledby="chat-tab"
          hidden={activeTool !== 'chat'}
          className="p-4"
        >
          <CardHeader overline="Fan Chat" title="Match conversation" className="mb-3" />
          <div
            aria-live="polite"
            className="mb-3 flex max-h-[300px] min-h-[160px] flex-col gap-2 overflow-y-auto pr-1"
          >
            {messages.length ? (
              messages.map((message) => (
                <p
                  key={message.id}
                  className="m-0 rounded-xl bg-[var(--kb-surface-muted)] px-3 py-2 text-xs leading-relaxed text-[var(--kb-text-secondary)]"
                >
                  <strong className="mr-1.5 font-bold text-[var(--kb-brand-700)]">
                    {message.name}
                  </strong>
                  <span className="break-words">{message.text}</span>
                </p>
              ))
            ) : (
              <div className="grid flex-1 place-items-center rounded-xl border border-dashed border-[var(--kb-border)] py-8 text-xs text-[var(--kb-text-muted)]">
                No messages yet.
              </div>
            )}
          </div>

          <form onSubmit={handleSend} className="flex gap-1.5">
            <label className="visually-hidden" htmlFor="fan-message">
              Fan chat message
            </label>
            <input
              id="fan-message"
              value={text}
              onChange={(e) => setText(e.target.value)}
              maxLength={500}
              placeholder={user ? 'Keep it friendly…' : 'Sign in to chat'}
              disabled={!user}
              className="h-10 min-w-0 flex-1 rounded-xl border border-[var(--kb-border)] bg-[var(--kb-surface-muted)] px-3 text-sm text-[var(--kb-text)] placeholder:text-[var(--kb-text-muted)] focus:border-[var(--kb-brand-500)] disabled:opacity-60"
            />
            <Button type="submit" size="md" disabled={!user || !text.trim()} aria-label="Send message">
              <Send size={14} />
              <span className="hidden sm:inline">Send</span>
            </Button>
          </form>

          {chatError && <Alert className="mt-3 text-xs">{chatError}</Alert>}
        </section>
      </Card>

      {summaries.map((item) => (
        <Card key={`${item.cycle}-${item.innings}`}>
          <CardHeader
            overline={`Cycle ${item.cycle} · Innings ${item.innings}`}
            title="Innings summary"
            action={
              <Badge tone="info">{item.status === 'pending' ? 'Preparing' : item.status}</Badge>
            }
          />
          <p className="text-sm leading-relaxed text-[var(--kb-text-secondary)]">
            {item.summary || 'Summary is being prepared.'}
          </p>
          {item.highlights.length > 0 && (
            <ul className="mt-2.5 list-disc space-y-1 pl-5 text-xs text-[var(--kb-text-muted)]">
              {item.highlights.map((highlight, i) => (
                <li key={i}>{highlight}</li>
              ))}
            </ul>
          )}
        </Card>
      ))}
    </div>
  )
}
