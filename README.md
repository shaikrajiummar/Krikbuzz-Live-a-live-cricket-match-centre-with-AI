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

To require CI before merging, protect `main` in GitHub repository Settings → Branches (or Rulesets), require pull requests, and require the `Frontend CI` and `Backend CI` checks. Restrict direct pushes as appropriate for the repository.

## API

- `GET /api/health`
- `POST /api/auth/signup` with `{ "email", "password", "name" }`
- `POST /api/auth/login` with `{ "email", "password" }`

Set `ADMIN_EMAIL` and `ADMIN_PASSWORD` before seeding to provision or promote the configured admin account. Public signup always creates a fan.

The demo T20 simulator starts with the API, persists each delivery and score snapshot, and streams committed deliveries over `/ws?matchId=demo&since=0`. Admin simulation uses the same scorer. Predictions, chat, and AI are not active.
