# Krikbuzz Live

Krikbuzz Live is a React and Express cricket match centre. The customer match list shows real matches imported centrally from SportScore. Scores and available scorecards are provider snapshots; the app does not invent deliveries. SportScore does not supply a validated delivery stream for the fixtures currently imported, so real-match over predictions and ball-by-ball commentary are shown as unavailable. Snapshot-based AI match updates are separate from delivery commentary.

The backend also retains the `demo` T20 simulator for assignment contracts and tests. It is not included in the customer match list. Fans can use match chat and Ask the Match. Admins have separate management and provider-monitoring pages.

## Run locally

Requirements: Node.js 22, npm, and PostgreSQL.

1. Install from the repository root:

   ```sh
   npm ci
   ```

2. Copy `backend/.env.example` to `backend/.env`. Set `DATABASE_URL`, `DATABASE_URL_UNPOOLED`, and a private `JWT_SECRET` (at least 32 characters). Optional Gemini and Groq keys enable AI tasks. Set `ADMIN_EMAIL` and `ADMIN_PASSWORD` if you want the seed to provision an administrator. Do not commit `backend/.env`.

3. Generate the Prisma client, apply migrations, seed, and start both apps:

   ```sh
   npm run db:generate
   npm run db:migrate
   npm run db:seed
   npm run dev
   ```

4. Open <http://localhost:5173>. The API runs on port 3000. Sign up as a fan at `/signup`; sign in at `/login`. An admin account is created only when the admin environment variables are set before seeding.

## Checks

```sh
npm run lint
npm run typecheck
npm test
npm run build
```

Backend integration tests require a separate PostgreSQL database set with `TEST_DATABASE_URL` and `PRISMA_USE_TEST_DATABASE=true`. Tests must never use the application or Neon database. GitHub Actions provides isolated PostgreSQL for CI.

See [document.md](document.md) for the architecture, data flows, routes, configuration, and current limitations.
