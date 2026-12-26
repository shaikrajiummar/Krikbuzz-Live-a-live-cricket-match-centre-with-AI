# Krikbuzz Live

Krikbuzz Live is a cricket match centre with a continuously simulated India vs Australia demo and centrally synchronized SportScore live, upcoming and completed matches. Fans can follow scores and available scorecards, make predictions on supported simulated deliveries, chat and ask questions about match data. Administrators use a separate dashboard to manage users, simulated matches and provider synchronization.

The backend stores match state and deliveries in PostgreSQL. A simulator updates the demo match, and the browser receives committed deliveries through WebSocket. AI features add commentary and moderate chat; they do not control scoring. Gemini and Groq can fail over between each other; if both are unavailable, chat fails closed and scoring continues.

SportScore data is polled centrally by the backend and stored as external score snapshots. Imported snapshots do not create delivery records; predictions and ball commentary stay unavailable unless validated delivery data is present. SportScore requires visible attribution wherever its data is displayed; the match list and imported match pages include a link to the provider.

## Requirements

- Node.js 22 and npm
- PostgreSQL database
- Optional: Gemini and Groq API keys for AI features

## Configure and run

1. Install dependencies from the repository root:

   ```sh
   npm ci
   ```

2. Copy `backend/.env.example` to `backend/.env`. Set `DATABASE_URL`, `DATABASE_URL_UNPOOLED`, and a private `JWT_SECRET` with at least 32 characters. Keep this file out of Git.

3. To create an administrator, set `ADMIN_EMAIL` and `ADMIN_PASSWORD` in `backend/.env`. The seed creates or updates that account. Public signup always creates fan accounts. Set `GEMINI_API_KEY` and/or `GROQ_API_KEY`; `AI_PRIMARY_PROVIDER` chooses the first provider and `AI_FALLBACK_PROVIDER` is used when enabled by `AI_FALLBACK_ENABLED`. Keys stay server-side. Chat moderation fails closed if both providers are unavailable. Background Groq traffic is capped to preserve capacity for chat and Ask the Match.

4. SportScore is enabled by default. The supplied values poll once per minute and cap the process at 9,000 requests per UTC day. Change `SPORTSCORE_ENABLED`, `SPORTSCORE_BASE_URL`, `SPORTSCORE_POLL_INTERVAL_SECONDS`, or `SPORTSCORE_DAILY_REQUEST_LIMIT` in `backend/.env` if needed. Admins can inspect usage and request a quota-counted refresh from the dashboard.

5. Prepare the database and start both applications:

   ```sh
   npm run db:generate
   npm run db:migrate
   npm run db:seed
   npm run dev
   ```

6. Open <http://localhost:5173>. Vite serves the frontend on port 5173 and proxies requests to the backend on port 3000.

Fans can create an account at `/signup`, sign in at `/login`, and open the live demo at `/matches/demo`. Administrators sign in through `/login` and are redirected to `/admin`.

## Project folders

- `frontend/` — React match centre, fan pages and admin dashboard.
- `backend/` — Express API, scoring engine, simulator, WebSocket hub and workers.
- `backend/prisma/` — PostgreSQL schema, migrations and seed.
- `document.md` — end-to-end explanation of the application and its data flows.

## Checks

```sh
npm run lint
npm run typecheck
npm test
npm run build
```

Backend integration tests require a separate PostgreSQL test database configured with `TEST_DATABASE_URL`. Never point it at the application or Neon database.
