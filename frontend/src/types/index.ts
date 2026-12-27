export type Role = 'FAN' | 'ADMIN'

export type User = {
  id: string
  email: string
  name: string
  role: Role
}

export type MinimalUser = {
  name: string
  role: Role
} | null

export type TeamInfo = {
  code?: string
  name: string
  players?: string[]
}

export type ImportedScore = {
  home: string
  away: string
  statusText: string
  competition: string
}

export type ScoreExtras = {
  wides: number
  noBalls: number
  byes: number
  legByes: number
}

export type BatterAtCrease = {
  name: string
  runs: number
  balls: number
  fours: number
  sixes: number
}

export type BowlerAtCrease = {
  name: string
  runs: number
  balls: number
  wickets: number
}

export type Score = {
  cycle: number
  innings: number
  battingTeam: string
  runs: number
  wickets: number
  legalBalls: number
  overs: string
  currentRunRate: number
  target: number | null
  remainingBalls: number
  requiredRuns: number | null
  requiredRunRate: number
  striker: BatterAtCrease | null
  nonStriker: BatterAtCrease | null
  bowler: BowlerAtCrease
  extras: ScoreExtras
  result: { winner: string; margin: string } | null
  imported?: ImportedScore
}

export type MatchSource = 'SIMULATED' | 'EXTERNAL'

export type MatchSummary = {
  id: string
  format: string
  status: string
  sequence: number
  source?: MatchSource
  teams: { home: TeamInfo; away: TeamInfo }
  score: {
    cycle: number
    innings: number
    runs: number
    wickets: number
    overs: string
    battingTeam: string
    imported?: ImportedScore
  }
  externalScore?: unknown
  scheduledAt?: string | null
  lastSyncedAt?: string | null
  stale?: boolean
}

export type MatchDetail = {
  id: string
  format: string
  status: string
  sequence: number
  source?: MatchSource
  externalScore?: Record<string, unknown>
  scheduledAt?: string | null
  lastSyncedAt?: string | null
  stale?: boolean
  deliveryCoverage?: boolean
  externalInnings?: unknown[]
  teams: { home: TeamInfo; away: TeamInfo }
  score: Score
}

export type BallEvent = {
  type: 'ball'
  seq: number
  matchId: string
  innings: number
  cycle: number
  over: string
  delivery: {
    kind: string
    batter?: string
    bowler?: string
    batterRuns: number
    runs: number
    legal: boolean
    extras: ScoreExtras
    wicket: { kind: string } | null
  }
  score: Score
  createdAt: string
  commentary?: string | null
  commentarySource?: string
}

export type InningsCard = {
  cycle: number
  innings: number
  battingTeam: string
  runs: number
  wickets: number
  overs: string
  extras: ScoreExtras
  batters: Array<{
    name: string
    runs: number
    balls: number
    fours: number
    sixes: number
    strikeRate?: string | null
    dismissal?: string | null
    out: boolean
  }>
  bowlers: Array<{
    name: string
    runs: number
    balls: number
    wickets: number
    economy?: string | null
  }>
}

export type SocketStatus = 'connecting' | 'live' | 'reconnecting' | 'offline'

export type Standing = {
  rank: number
  name: string
  totalPoints: number
  totalSettledPredictions: number
  correctPredictions: number
}

export type ChatMessage = {
  id: string
  name: string
  text: string
  createdAt: string
}

export type InningsSummary = {
  cycle: number
  innings: number
  summary: string
  highlights: string[]
  status: string
}

export type SnapshotUpdate = {
  summary: string
  highlights: string[]
  inningsSummaries?: Array<{
    innings: number
    summary: string
    highlights: string[]
  }>
  generatedAt: string
  source: 'ai'
}

export type PredictionEvent = {
  type: 'prediction_locked' | 'prediction_window_open' | 'prediction_settled' | 'leaderboard'
  matchId: string
  cycle?: number
  innings?: number
  over?: number
  leaderboard?: Standing[]
}

export type LiveEvent =
  | PredictionEvent
  | { type: 'commentary_update'; ballSeq: number; commentary: string; source: string }
  | {
      type: 'score_update'
      matchId: string
      sequence: number
      status: string
      teams: MatchDetail['teams']
      score: Record<string, unknown>
      lastSyncedAt: string
      stale: boolean
    }
  | { type: 'chat_message'; message: ChatMessage }
  | { type: 'innings_summary'; cycle: number; innings: number; summary: string; highlights: string[] }
  | { type: 'snapshot_ai_update'; update: SnapshotUpdate & { inningsSummaries: Array<{ innings: number; summary: string; highlights: string[] }> } }
  | { type: 'reconnected' }

