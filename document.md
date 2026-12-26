# Krikbuzz Live: End-to-End Project Guide

## 1. What the project does

Krikbuzz Live is a single-instance cricket match centre for a continuously simulated India vs Australia T20 match. The application has two user experiences:

- **Fans** discover matches, follow the live score and scorecard, read commentary, predict an over total, view standings, chat and ask questions about the match.
- **Administrators** monitor service health, create non-demo matches, enter manual deliveries for those matches, find users, change roles and review or remove approved chat messages.

The exact demo match ID is `demo`. Its match sequence is stored in PostgreSQL and continues increasing across innings and match cycles.

## 2. Main technologies and repository map

- `frontend/`: React, Vite, TypeScript, Tailwind CSS, React Router and Lucide React.
- `backend/`: Node.js, Express, TypeScript, Prisma, PostgreSQL, `ws`, JWT, Argon2id and Zod.
- `backend/prisma/schema.prisma`: persistent data model.
- `backend/prisma/migrations/`: additive database migrations.
- `backend/prisma/seed.ts`: idempotent demo-match and optional administrator provisioning.
- `backend/src/scoring.ts`: deterministic cricket rules and score calculations.
- `backend/src/simulator.ts`: demo simulation, delivery persistence and state recovery.
- `backend/src/predictions.ts`: prediction windows, settlement and leaderboard data.
- `backend/src/websocket.ts`: live event delivery, reconnect replay and heartbeat cleanup.
- `backend/src/ai.ts`, `commentary.ts`, `ai-features.ts`: shared Gemini boundary and AI-related workers/features.
- `backend/src/app.ts`, `matches.ts`, `admin.ts`, `auth.ts`: HTTP application, match APIs, admin APIs and authentication.
- `frontend/src/App.tsx`, `MatchCentre.tsx`, `AdminDashboard.tsx`: routes and primary user screens.

The backend runs as one Node process. It owns HTTP, WebSocket connections and background workers. PostgreSQL is the shared persistent source for match data. The in-memory chat limiter and WebSocket hub assume one backend instance.

## 3. Application startup

When the backend starts, it loads environment values from `backend/.env`, opens the Prisma PostgreSQL connection and reports whether the database responds to `SELECT 1`. In development, the backend environment file takes precedence over inherited shell values. In test and production, explicitly provided process environment values take precedence. The startup log reports the Gemini model and configuration source, never the key.

The server then starts:

1. The HTTP API and WebSocket upgrade handler.
2. The demo simulator, which ensures match `demo` exists and ticks approximately every two seconds.
3. The commentary worker, which finds pending deliveries and batches commentary work.
4. The innings-summary worker, which processes completed-innings summaries.

Each worker is independent from live scoring. A Gemini outage does not stop the simulator from committing a delivery.

## 4. Database model

Prisma stores these main records:

| Model | Purpose |
| --- | --- |
| `User` | Email, Argon2id password hash, display name and `FAN` or `ADMIN` role. Email is unique. |
| `Match` | Match ID, format, status, JSON team/player configuration, current JSON score state and persistent sequence counter. |
| `Innings` | Match, cycle, innings number and batting side. Match/cycle/innings is unique. |
| `Ball` | One delivery, its match sequence, innings, over position, legality, runs, extras, wicket, score snapshot and commentary status. Match ID plus sequence is unique. |
| `Prediction` | Fan choice for a specific innings and over, settlement state, actual over runs, correctness and points. User/innings/over is unique. |
| `ChatMessage` | Approved plain-text message, user, match and timestamp. Rejected messages are never saved. |
| `InningsSummary` | Verified innings facts, summary text, exactly three highlights and processing state. One row per innings. |

Team and player configuration is JSON on `Match`. Match state is also stored as JSON so the simulator can resume after a restart. Each `Ball` stores a score snapshot, allowing history and replay to use committed data.

Use migrations to evolve the schema. Never reset or drop production data. Run the seed as an upsert; it does not reset match history.

## 5. Delivery scoring and persistence flow

1. The simulator selects a legal or illegal delivery outcome. Manual admin deliveries use the same scoring path.
2. `scoring.ts` validates the delivery kind, batter runs, extras and wicket combination. Wides and no-balls do not count as legal balls. Byes and leg-byes add team extras without adding batter runs.
3. The simulator opens a Prisma transaction and locks the match row. This prevents overlapping simulation/manual operations from calculating from the same old score.
4. The scoring engine updates runs, wickets, legal balls, batter/bowler lines, extras, strike and innings state. Six legal balls complete an over. Innings completion, target chase and match-cycle transitions use the same deterministic state machine.
5. The transaction inserts the delivery with the next integer match sequence, saves the updated match state and applies prediction lock/settlement updates.
6. Only after commit does the backend broadcast the ball. AI commentary work is scheduled separately and cannot delay the score commit or ball broadcast.

The score API and scorecard derive from stored state and deliveries. They do not use hardcoded live scores.

## 6. Live updates and reconnect replay

The browser connects to `/ws` with a match ID and the last ball sequence it has applied. The backend:

1. Validates the match and sequence cursor.
2. Reads every stored ball after that cursor in ascending sequence order.
3. Buffers new committed balls while replay is running.
4. Sends replayed balls first, then drains buffered live balls, suppressing duplicate or old sequences and detecting gaps.
5. Sends non-ball events such as chat, commentary, prediction updates and summaries without changing the ball replay cursor.

Heartbeat pings detect dead sockets; close/error paths remove client subscriptions. The client reconnects with its last accepted ball sequence, so missed deliveries are recovered from PostgreSQL rather than guessed locally.

## 7. Authentication and access control

Signup validates name/email/password, hashes the password with Argon2id and always creates a `FAN`. Login verifies the hash and returns a signed Bearer JWT plus the user record. The JWT secret is backend-only and must be at least 32 characters.

The frontend stores the token and user in browser local storage and attaches the token to authenticated API requests. The backend verifies the token on every protected operation. Role guards also reload the current database role, so an outdated JWT role cannot preserve access after a role change.

- Fans can submit predictions, view their prediction history/status and send chat messages.
- Only administrators can access `/api/admin/*`, the manual simulation API and admin management operations.
- An administrator cannot change their own role through the management control, and the last administrator cannot be demoted.

To provision an administrator, set `ADMIN_EMAIL` and `ADMIN_PASSWORD` in `backend/.env` and run the idempotent seed. There is no built-in default password.

## 8. Fan application flow

### Match discovery and live match centre

`/` loads match summaries from the backend. `/matches/:id` loads the match, recent deliveries and scorecard, then opens the WebSocket. The score, current/required run rate, batters, bowler, extras and delivery feed update from backend messages. If network access fails, the client may show its last locally cached public scorecard with a stale/offline label; authentication responses are not cached.

### Predictions and leaderboard

Prediction over numbers are one-based (overs 1 through 20); delivery notation is zero-based (for example `4.2` means the second delivery of over 5). A fan can predict only the eligible upcoming over. The prediction window locks when its first delivery starts, including a wide or no-ball. A completed six-legal-ball over settles predictions with total runs including extras: exact bucket earns 10 points, adjacent bucket earns 3 and other buckets earn 0. Incomplete predictions at innings end are voided. The leaderboard is derived from persisted points for the current match cycle, with deterministic tie ordering.

### Chat

Chat requires a fan JWT. A rolling in-memory limit allows five requests per user in ten seconds. Gemini moderation runs before persistence. Approved plain text is saved and broadcast; abusive/threatening/hateful/harassing messages return 422. If moderation cannot be confirmed, the API returns a service-unavailable response and does not save or broadcast the message. Rendering uses normal text nodes, not HTML.

### Ask the Match

Gemini classifies a question to an approved cricket-stat intent. The backend then reads the requested match/cycle data from PostgreSQL and formats numerical facts with deterministic templates. Unsupported questions and prompt-injection attempts are refused. The model is not permitted to produce executable SQL or invent a score.

## 9. Administrator application flow

Admin routes have a separate layout and navigation from fan pages:

- `/admin`: dashboard counts and service health.
- `/admin/matches`: current matches and match creation.
- `/admin/matches/:id`: match state and delivery controls/history.
- `/admin/users`: user search/filter and role management.
- `/admin/moderation`: approved chat review and removal.
- `/admin/system`: database, simulator, WebSocket and AI status plus recent sanitized service errors.

Creating a match reuses the configured India/Australia rosters and T20 scoring rules. Manual delivery controls are available for non-demo matches only. They call the shared transactional scorer and WebSocket broadcaster. The continuously running demo is protected from manual delivery changes.

All controls call server-side admin routes; hiding a page in React is not the authorization boundary.

## 10. Gemini tasks and quota behavior

`ai.ts` is the single Gemini API boundary. `GEMINI_API_KEY` and `GEMINI_MODEL` are read by the backend only. Current configured default is `gemini-3.1-flash-lite`.

- SDK request timeout is 15 seconds.
- Provider 5xx, temporary rate limiting and timeouts receive a small bounded exponential retry.
- Authentication, missing-model, invalid-request, malformed-response, network and quota failures are distinguished in sanitized logs.
- A project quota response opens an exponential cooldown: it starts at 15 minutes and caps at 6 hours. The key/model identity changing clears that cooldown.
- Interactive tasks have reserved concurrency; commentary and summaries each have one background slot.
- Commentary batches up to eight deliveries and begins no more than once every ten seconds, limiting background traffic during simulator backlog.

Commentary and summaries store a fallback state when generation cannot be completed. Chat does not use fallback approval: uncertain moderation fails closed. No AI failure can roll back a committed ball.

If you edit `backend/.env`, restart the backend process so it reloads the key/model and creates a fresh SDK client. Never put the key in a `VITE_` variable, commit it, or include it in logs.

## 11. HTTP and WebSocket surface

The detailed API implementation is in `backend/src/app.ts`, `matches.ts` and `admin.ts`.

### Public and fan API

| Method and path | Use |
| --- | --- |
| `GET /api/health` | Process health check. |
| `POST /api/auth/signup`, `POST /api/auth/login` | Create a fan account or authenticate. |
| `GET /api/matches`, `GET /api/matches/:id` | Discover matches and read current match/score state. |
| `GET /api/matches/:id/balls?since=<seq>` | Ordered committed delivery history after a sequence. |
| `GET /api/matches/:id/scorecard` | Batting/bowling figures for persisted innings. |
| `POST /api/matches/:id/simulate` | Admin-only manual simulator step through the shared scoring path. |
| `POST /api/matches/:id/predictions` | Authenticated fan prediction for an eligible over. |
| `GET /api/matches/:id/predictions` | Fan’s current prediction status and history. |
| `GET /api/matches/:id/leaderboard` | Current-cycle standings from persisted points. |
| `POST /api/matches/:id/chat`, `GET /api/matches/:id/chat` | Moderate/store a message or read paginated approved history. |
| `POST /api/matches/:id/ask` | Classify a question and return a database-grounded answer. |
| `GET /api/matches/:id/summaries` | Read persisted innings summaries. |

### Admin API

Admin routes require a Bearer JWT whose current database role is `ADMIN`:

| Method and path | Use |
| --- | --- |
| `GET /api/admin/overview` | Dashboard statistics and service state. |
| `GET /api/admin/matches`, `POST /api/admin/matches` | List/create supported simulated matches. |
| `POST /api/admin/matches/:id/deliveries` | Commit a manual delivery for a non-demo match. |
| `GET /api/admin/users` | Search users and filter by role. |
| `PATCH /api/admin/users/:id/role` | Change a user role while protecting the last admin. |
| `GET /api/admin/moderation` | Review approved chat records. |
| `DELETE /api/admin/moderation/:id` | Remove an approved message. |

### WebSocket

Connect with `ws://localhost:3000/ws?matchId=demo&since=0` locally (use `wss://` behind HTTPS in production). `ball` events contain committed sequence, innings, delivery and score data. Prediction, leaderboard, chat, commentary and summary messages are separate event types and do not advance the ball cursor.

## 12. Environment setup

Copy `backend/.env.example` to `backend/.env`. Main variables:

- `DATABASE_URL`, `DATABASE_URL_UNPOOLED`: application PostgreSQL connections.
- `TEST_DATABASE_URL`, `PRISMA_USE_TEST_DATABASE`: explicit isolated backend test storage. Tests reject Neon URLs and do not fall back to app credentials.
- `JWT_SECRET`, optional `JWT_EXPIRES_IN`: signing secret and token lifetime.
- `PORT`, `NODE_ENV`, `FRONTEND_URL`, `CORS_ORIGINS`: server/runtime and allowed browser origins.
- `GEMINI_API_KEY`, `GEMINI_MODEL`: private AI configuration.
- `ADMIN_EMAIL`, `ADMIN_PASSWORD`: optional seed-time admin provisioning.

`frontend/.env` may contain public Vite settings such as `VITE_API_BASE_URL`; do not put database, JWT or Gemini secrets in frontend variables.

## 13. Local development and verification

From the repository root:

```sh
npm ci
npm run db:generate
npm run db:migrate
npm run db:seed
npm run dev
```

Backend tests need PostgreSQL that is separate from application storage. Set all three variables to the isolated test database before running integration tests:

```sh
export TEST_DATABASE_URL='postgresql://test:test@127.0.0.1:5432/krikbuzz_test'
export DATABASE_URL="$TEST_DATABASE_URL"
export DATABASE_URL_UNPOOLED="$TEST_DATABASE_URL"
export PRISMA_USE_TEST_DATABASE=true
npm run db:generate --workspace backend
npm exec --workspace backend -- prisma validate
npm run db:migrate --workspace backend
npm run db:seed --workspace backend
npm test --workspace backend
npm test --workspace frontend
npm run lint --workspace backend
npm run lint --workspace frontend
npm run typecheck --workspace backend
npm run typecheck --workspace frontend
npm run build --workspace backend
npm run build --workspace frontend
```

GitHub Actions uses an isolated PostgreSQL service for backend tests and does not set real Gemini credentials. AI tests use deterministic mocks; a real key is for manual smoke checks only.

## 14. Deployment notes and limitations

- Build the frontend from the workspace root and host `frontend/dist` on a static host such as Vercel. Set the public frontend API origin with `VITE_API_BASE_URL` when it is not same-origin.
- Host the backend on one always-on Node service that supports persistent WebSocket connections. The simulator needs a continuously running process; scale-to-zero hosting will pause it.
- Configure production database/JWT/Gemini/CORS values as private backend environment variables. Use HTTPS and WSS, and allow only the deployed frontend origin.
- Apply `prisma migrate deploy` before new backend code serves traffic. Seed only when intentionally provisioning the demo or admin against the target database.
- The in-memory chat rate limiter and WebSocket fanout are single-instance only. At very high connection counts, process memory, outbound bandwidth and single-process fanout are likely first bottlenecks. Multi-instance fanout/shared limiter would be needed before horizontal scaling.
- Gemini provider quotas can make commentary, Ask, summaries or moderation unavailable. Scoring continues, fallback commentary/summary is marked, and chat fails closed.
- Voice input and PWA installation depend on browser support and secure context. Background push notifications are not included.

## 15. Suggested walkthrough

1. Open the home page and enter `/matches/demo`; watch the score and delivery sequence advance.
2. Disconnect/reconnect and confirm ordered missed-ball replay.
3. Create a fan account, submit a prediction for the eligible over, and follow settlement/leaderboard changes.
4. Send an approved chat message; then send a clearly abusive test message and confirm it is rejected without being saved.
5. Ask a supported score question and compare the answer to the scorecard.
6. Sign in with the seeded admin account to inspect system health and manage a non-demo match.
7. Check an innings summary after an innings completes; if Gemini quota is unavailable, confirm the fallback state is clearly marked.
