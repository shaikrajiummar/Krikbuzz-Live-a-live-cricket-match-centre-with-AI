// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { api } from './api'
import PredictionsPanel from './PredictionsPanel'

vi.mock('./api', () => ({ api: { get: vi.fn(), post: vi.fn() } }))

const get = vi.mocked(api.get)
const post = vi.mocked(api.post)
let container: HTMLDivElement
let root: Root

beforeEach(() => {
  container = document.createElement('div'); document.body.append(container); root = createRoot(container)
  get.mockImplementation(async (path) => (path.includes('leaderboard')
    ? { cycle: 1, leaderboard: [] }
    : { window: { cycle: 1, innings: 1, over: 1, open: true }, prediction: null, history: [], currentUserRank: null }) as never)
  post.mockResolvedValue({} as never)
})
afterEach(() => { act(() => root.unmount()); container.remove(); vi.clearAllMocks() })

describe('fan prediction interaction', () => {
  it('selects a run bucket and submits the backend window', async () => {
    await act(async () => { root.render(<PredictionsPanel user={{ name: 'Fan' }} event={null} />) })
    expect(container.textContent).toContain('Cycle 1 · Innings 1 · Over 1')
    const selected = [...container.querySelectorAll('button')].find(button => button.textContent?.includes('6-10'))!
    await act(async () => { selected.click() })
    expect(selected.getAttribute('aria-pressed')).toBe('true')
    const submit = [...container.querySelectorAll('button')].find(button => button.textContent?.includes('Submit prediction'))!
    await act(async () => { submit.click() })
    expect(post).toHaveBeenCalledWith('/matches/demo/predictions', { innings: 1, over: 1, bucket: '6-10' })
  })

  it('refreshes the public board after a leaderboard event', async () => {
    await act(async () => { root.render(<PredictionsPanel user={null} event={null} />) })
    const before = get.mock.calls.length
    await act(async () => { root.render(<PredictionsPanel user={null} event={{ type: 'leaderboard', leaderboard: [{ rank: 1, name: 'Asha', totalPoints: 10, totalSettledPredictions: 1, correctPredictions: 1 }] }} />) })
    expect(get.mock.calls.length).toBeGreaterThan(before)
  })
})
