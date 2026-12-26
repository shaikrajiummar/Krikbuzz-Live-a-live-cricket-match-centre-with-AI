# Krikbuzz Live — Project Guide

## Purpose

Krikbuzz Live is a mobile-first cricket match centre with a React frontend, Express API, PostgreSQL storage, WebSocket updates, authentication, chat, Ask the Match, predictions for matches with validated deliveries, and AI services.

The customer match list contains provider-backed real matches only. The backend also keeps the `demo` India–Australia simulator for assignment contracts and automated tests; it is not returned by `GET /api/matches`. The direct `/matches/demo` route still exists for compatibility.

### Current real-data limit

SportScore’s documented API provides live and scheduled match snapshots, innings totals, results and some scorecards. Its docs say ball-by-ball data is available only for some matches; the current integration and sampled live match details do not expose a validated delivery stream. It has no push feed. The backend polls centrally and sends changed snapshots as `score_update` WebSocket events.

Without validated real deliveries, the app does not generate real-match ball commentary or settle real-match over predictions from guessed totals. Those sections remain visible with an explanation. AI snapshot updates and per-innings summaries are separate from delivery commentary and use provider scorecard facts. SportScore attribution links appear wherever its data is displayed.

## Stack and layout

- `frontend/`: React, Vite, TypeScript, Tailwind CSS, React Router and Lucide React.
- `backend/`: Node.js, Express, TypeScript, Prisma 7, PostgreSQL, `ws`, JWT, Argon2id, Zod and the Gemini/Groq SDKs.
- `backend/prisma/`: schema, additive migrations and idempotent seed.
- `backend/src/scoring.ts`: cricket scoring and innings state transitions.
- `backend/src/simulator.ts`: persistent demo deliveries and restart recovery.
- `backend/src/predictions.ts`: eligible over windows, locking, settlement and leaderboard.
- `backend/src/sportscore.ts`: shared provider polling, caching window, request budget and external snapshot persistence.
- `backend/src/ai.ts` and `ai-features.ts`: provider selection/failover, grounded Ask, moderation and AI summaries.
- `backend/src/websocket.ts`: delivery replay, live fanout and non-ball events.
- `frontend/src/App.tsx`, `MatchCentre.tsx`, `AdminDashboard.tsx`: fan routes, match centre and independent admin dashboard.

The application is a single backend process. It owns the simulator, provider polling and WebSocket hub. Chat rate limiting and fanout are in memory and are single-instance features.

## Data and behavior

### Main database records

| Model | Stored data |
| --- | --- |
| `User` | Unique email, Argon2id password hash, name and `FAN`/`ADMIN` role. |
| `Match` | Match source/status, JSON teams and players, simulator state or external score snapshot, provider ID and sync time. |
| `Innings` | Match, cycle, innings number and batting team. |
| `Ball` | Delivery data, legal-ball position, unique increasing match sequence, score snapshot and commentary state. |
| `Prediction` | User choice, innings/over, lifecycle status, actual over runs and points. Unique per user/innings/over. |
| `ChatMessage` | Approved plain-text message, author, match and timestamp. Rejected chat is not persisted. |
| `InningsSummary` | Simulator innings facts, summary, three highlights and processing status. |

Team/player setup and provider snapshots use JSON. External score snapshots do not create `Ball` rows. Snapshot AI updates are stored inside the external `Match` JSON and are not part of the ball replay sequence.

### Simulated scoring flow

The demo simulator and admin manual-delivery operation share the scoring engine. A transaction locks the match, validates a delivery, updates batter/bowler/team totals and innings state, assigns the next sequence, saves the score, and locks/settles eligible predictions. A ball is broadcast only after commit. Wides and no-balls are illegal; byes and leg-byes add team extras; only legal deliveries advance the over. Six legal deliveries complete an over. Match sequence numbers continue across demo cycles.

### Real provider flow

The backend calls SportScore centrally rather than per fan. It imports `/api/v1/cricket/live/`, date-based fixtures and selected live match details, then upserts by provider match ID. Request usage, last sync and provider errors are visible to admins. The public frontend only displays matches with source `EXTERNAL` from the list endpoint.

Real data currently supports scores, status, innings scorecards, team/player figures, match chat and grounded Ask answers where the requested statistic exists. Provider changes are broadcast as `score_update`. The integration does not normalize occasional/unstructured ball snippets into deliveries. As a result, real prediction submission returns HTTP 409, personal prediction status says unavailable, and leaderboards explain why they cannot settle. No runs are estimated from two score snapshots.

When an imported snapshot changes, background AI can create a separate update and three highlights, plus a summary with three highlights for each supplied scorecard innings. Numeric facts are checked against that snapshot. The result is persisted and broadcast as `snapshot_ai_update`. It is explicitly labelled snapshot-based, not ball commentary. Normal simulator delivery commentary continues to attach to its persisted delivery.

## Authentication and roles

`POST /api/auth/signup` validates input, hashes the password with Argon2id and always creates a fan. `POST /api/auth/login` verifies credentials and returns `{token,user}`. Protected requests use `Authorization: Bearer <token>`. Server role checks read the current account role; frontend route protection is only a navigation aid.

To provision an admin, set `ADMIN_EMAIL` and `ADMIN_PASSWORD` in `backend/.env` and run the seed. There is no default admin password. The admin interface is under `/admin`; the last administrator cannot be demoted.

## Fan and admin features

Fan routes: `/`, `/matches/:id`, `/login`, `/signup`, `/profile`.

The match centre has Overview, Scorecard, Commentary, Predictions, Leaderboard, Fan Chat and Ask the Match navigation. Provider scorecards show player runs, balls, boundaries and bowling figures when supplied. Snapshot-only matches clearly explain that delivery features are unavailable. Chat uses moderation before save and broadcast; if providers cannot decide, chat fails closed. Ask classifies a question and formats numerical answers from stored match data rather than allowing AI-generated SQL.

Admin routes: `/admin`, `/admin/matches`, `/admin/matches/:id`, `/admin/users`, `/admin/moderation`, `/admin/system`. Admins can inspect database, AI and provider health, create simulated matches, submit manual deliveries through the shared scoring pipeline, search users, manage roles, and remove approved chat records. External matches are provider-managed and read-only. Manual deliveries cannot change the protected `demo` match.

## HTTP API

| Method and path | Behavior |
| --- | --- |
| `GET /api/health` | API health. |
| `POST /api/auth/signup`, `POST /api/auth/login` | Fan signup and login. |
| `GET /api/matches` | Provider-backed customer match list; excludes simulated matches. |
| `GET /api/matches/:id` | Match state, score and source. The demo is addressable by ID. |
| `GET /api/matches/:id/balls?since=<seq>` | Ordered stored deliveries after sequence; external snapshots return no synthetic deliveries. |
| `GET /api/matches/:id/scorecard` | Available simulated or imported player scorecards. |
| `POST /api/matches/:id/simulate` | Admin-only manual simulator step; simulated match only. |
| `POST /api/matches/:id/predictions` | Fan prediction for validated, eligible over; provider snapshot matches currently return 409. |
| `GET /api/matches/:id/predictions`, `GET /api/matches/:id/leaderboard` | Personal status/history and persisted current-cycle standings; external prediction availability is explicit. |
| `POST /api/matches/:id/chat`, `GET /api/matches/:id/chat` | Moderated fan chat and paginated approved history. |
| `POST /api/matches/:id/ask` | AI intent classification followed by a deterministic answer from available stored facts. |
| `GET /api/matches/:id/summaries` | Simulator innings summaries or external snapshot AI update when available. |

Admin APIs are mounted under `/api/admin/*` and require a current admin role. They cover overview, matches/deliveries, provider refresh, users/roles, and approved chat moderation.

## WebSocket events

Connect with `/ws?matchId=<id>&since=<last-seq>` using `ws://` locally and `wss://` behind HTTPS. Ball messages carry increasing `seq` values. During reconnect, the hub replays stored balls in order, buffers live balls, deduplicates and detects gaps. Non-ball events do not move the replay cursor. Event types include `score_update`, `commentary_update`, prediction/leaderboard events, `chat_message`, `innings_summary` and `snapshot_ai_update`.

External score snapshots do not increment the delivery sequence. Reconnect consumers should reload external match/scorecard state after connection or a `score_update` event.

## Environment and startup

Create `backend/.env` by copying `backend/.env.example`. Keep the real file private and out of Git.

Important backend values:

- `DATABASE_URL`, `DATABASE_URL_UNPOOLED`: application PostgreSQL.
- `TEST_DATABASE_URL`, `PRISMA_USE_TEST_DATABASE`: explicit isolated integration-test database; tests must not fall back to application or Neon URLs.
- `JWT_SECRET`, `JWT_EXPIRES_IN`: token signing and expiry.
- `PORT`, `NODE_ENV`, `FRONTEND_URL`, `CORS_ORIGINS`: server and browser origins.
- `GEMINI_API_KEY`, `GEMINI_MODEL`, `GROQ_API_KEY`, `GROQ_MODEL`: backend-only AI provider credentials and models.
- `AI_PRIMARY_PROVIDER`, `AI_FALLBACK_PROVIDER`, `AI_FALLBACK_ENABLED`: provider routing.
- `ADMIN_EMAIL`, `ADMIN_PASSWORD`: optional seed-time admin provisioning.
- `SPORTSCORE_ENABLED`, `SPORTSCORE_BASE_URL`, `SPORTSCORE_POLL_INTERVAL_SECONDS`, `SPORTSCORE_DAILY_REQUEST_LIMIT`: provider sync and request budget.

From the repository root:

```sh
npm ci
npm run db:generate
npm run db:migrate
npm run db:seed
npm run dev
```

The frontend listens on 5173 and the backend on 3000. Root commands also include `npm test`, `npm run lint`, `npm run typecheck` and `npm run build`.

For integration testing, configure `TEST_DATABASE_URL` to a dedicated local/CI PostgreSQL database and set `PRISMA_USE_TEST_DATABASE=true`. Never use the Neon application database as test storage. CI starts its own PostgreSQL service and uses mocked AI providers.

## Walkthrough topics

1. **Missed-ball replay:** client sends its last applied integer sequence; PostgreSQL supplies later balls in order, and the hub buffers concurrent live deliveries before resuming live fanout.
2. **Grounded AI:** the model classifies an approved intent; application code reads match data and formats numeric facts. AI output does not write SQL or control scores. Snapshot summaries are checked against snapshot facts and are labelled separately from ball commentary.
3. **100,000 fans:** single-process WebSocket fanout, memory and outbound bandwidth become bottlenecks first. Multiple instances need shared pub/sub and rate-limit storage; Redis scaling is not implemented.

## Known limits

- Real delivery-level data is not available in the current SportScore integration. This prevents genuine real-match ball commentary and prediction settlement. No paid provider or undocumented endpoint is configured.
- SportScore has no push feed and its free data has no uptime guarantee. Scores can be delayed or stale; attribution must remain visible on data pages.
- Gemini/Groq quota and network failures may pause AI tasks. Score persistence and broadcasts continue; chat moderation fails closed.
- The test suite needs a reachable isolated PostgreSQL instance for database-backed tests.
- Chat rate limits and WebSocket fanout are single-instance. Background push notifications are not implemented. PWA and browser voice support depend on browser capabilities and secure context.
