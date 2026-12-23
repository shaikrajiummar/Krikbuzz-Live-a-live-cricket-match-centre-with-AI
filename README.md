# Krikbuzz Live

Phase 1 starter for a cricket match centre. The React client runs on port 5173 and the Express API on port 3000. PostgreSQL is provided by the linked Neon project.

## Run locally

1. Copy `.env.example` to `.env` and set `DATABASE_URL`, `DATABASE_URL_UNPOOLED` (for migrations), and a private `JWT_SECRET` (at least 32 random characters). Neon CLI can populate database settings with `neon env pull`.
2. Install dependencies with `npm install`.
3. Run `npm run db:generate`, `npm run db:migrate`, and `npm run db:seed`.
4. Start both apps with `npm run dev`.

Useful scripts: `npm run build`, `npm test`, `npm run typecheck`, and `npm run lint`.

## Continuous integration

GitHub Actions runs independent Frontend CI and Backend CI jobs on pushes to branches, pull requests targeting `main`, and manual dispatch. Both use Node 22, the root npm workspace lockfile, cached npm dependencies, lint, typecheck, tests, and production builds. Backend CI provisions a fresh PostgreSQL 16 service for each run, applies migrations, seeds it, and runs Prisma validation and database-backed tests. CI does not use Neon credentials. The backend test suite includes deterministic scoring, replay, and the 50-client WebSocket latency check.

For equivalent local checks, use Node 22 and run `npm ci`, `npm run db:generate --workspace backend`, `npm exec --workspace backend -- prisma validate`, `npm run db:migrate --workspace backend`, `npm run db:seed --workspace backend`, then `npm run lint`, `npm run typecheck`, `npm test`, and `npm run build`. Set `DATABASE_URL` and `DATABASE_URL_UNPOOLED` to an isolated local PostgreSQL database before the database steps; never point these verification commands at a production database.

Backend tests require an explicit `TEST_DATABASE_URL` pointing to an isolated local database whose name includes `test` or `_ci`; Neon URLs are rejected before tests load application environment files. Set it in the process environment, then set `DATABASE_URL` and `DATABASE_URL_UNPOOLED` to the same local database before running `npm run db:migrate --workspace backend`, `npm run db:seed --workspace backend`, and `npm test`. On PowerShell, use `$env:TEST_DATABASE_URL='postgresql://test:test@localhost:5432/krikbuzz_test'; $env:DATABASE_URL=$env:TEST_DATABASE_URL; $env:DATABASE_URL_UNPOOLED=$env:TEST_DATABASE_URL` first.

To require CI before merging, protect `main` in GitHub repository Settings → Branches (or Rulesets), require pull requests, and require the `Frontend CI` and `Backend CI` checks. Restrict direct pushes as appropriate for the repository.

## API

- `GET /api/health`
- `POST /api/auth/signup` with `{ "email", "password", "name" }`
- `POST /api/auth/login` with `{ "email", "password" }`
- `POST /api/matches/:id/predictions` with `{ "innings": 1, "over": 5, "bucket": "6-10" }` (fan bearer token required)
- `GET /api/matches/:id/predictions` for the authenticated fan's current window and history
- `GET /api/matches/:id/leaderboard` for the current match cycle
- `POST /api/matches/:id/ask` with `{ "question": "..." }`; Gemini classifies the question and answers from stored match facts
- `POST /api/matches/:id/chat` with `{ "text": "..." }` (bearer token required); messages are moderated before storage
- `GET /api/matches/:id/chat?limit=50` for recent chat history
- `GET /api/matches/:id/summaries` for persisted innings summaries

Prediction over numbers are one-based (`1`–`20`); ball notation remains zero-based (`0.1`–`19.6`). A window closes on the first delivery, including a wide or no-ball. Completed overs settle to 10, 3, or 0 points; incomplete innings overs are voided.

Set `ADMIN_EMAIL` and `ADMIN_PASSWORD` before seeding to provision or promote the configured admin account. Public signup always creates a fan.

The demo T20 simulator starts with the API, persists each delivery and score snapshot, and streams committed deliveries over `/ws?matchId=demo&since=0`. Commentary and innings summaries process asynchronously; delayed AI commentary displays the deterministic delivery description. Set `GEMINI_API_KEY` and optionally `GEMINI_MODEL` in the backend environment to enable Gemini. Tests use mocked providers and do not make paid requests. AI events (`commentary_update`, `chat_message`, `innings_summary`) do not advance the ball replay sequence.
