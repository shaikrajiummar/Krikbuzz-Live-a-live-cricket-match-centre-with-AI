# Krikbuzz Live

Krikbuzz Live is a real-time T20 match centre built around a simulated India vs Australia match. Fans can follow the score, scorecard and commentary, make over predictions, chat and ask questions about match data. Administrators use a separate dashboard to manage users and non-demo matches.

The backend stores match state and deliveries in PostgreSQL. A simulator updates the demo match, and the browser receives committed deliveries through WebSocket. AI features add commentary and moderate chat; they do not control scoring. When Gemini is unavailable, chat fails closed and scoring continues.

## Requirements

- Node.js 22 and npm
- PostgreSQL database
- Optional: a Gemini API key for AI features

## Configure and run

1. Install dependencies from the repository root:

   ```sh
   npm ci
   ```

2. Copy `backend/.env.example` to `backend/.env`. Set `DATABASE_URL`, `DATABASE_URL_UNPOOLED`, and a private `JWT_SECRET` with at least 32 characters. Keep this file out of Git.

3. To create an administrator, set `ADMIN_EMAIL` and `ADMIN_PASSWORD` in `backend/.env`. The seed creates or updates that account. Public signup always creates fan accounts. `GEMINI_API_KEY` is optional; without a working key and quota, AI features report unavailable.

4. Prepare the database and start both applications:

   ```sh
   npm run db:generate
   npm run db:migrate
   npm run db:seed
   npm run dev
   ```

5. Open <http://localhost:5173>. Vite serves the frontend on port 5173 and proxies requests to the backend on port 3000.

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
