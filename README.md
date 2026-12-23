# Krikbuzz Live

Phase 1 starter for a cricket match centre. The React client runs on port 5173 and the Express API on port 3000. PostgreSQL is provided by the linked Neon project.

## Run locally

1. Copy `.env.example` to `.env` and set `DATABASE_URL` and a private `JWT_SECRET` (at least 32 random characters). Neon CLI can populate database settings with `neon env pull`.
2. Install dependencies with `npm install`.
3. Run `npm run db:generate`, `npm run db:migrate`, and `npm run db:seed`.
4. Start both apps with `npm run dev`.

Useful scripts: `npm run build`, `npm test`, `npm run typecheck`, and `npm run lint`.

## API

- `GET /api/health`
- `POST /api/auth/signup` with `{ "email", "password", "name" }`
- `POST /api/auth/login` with `{ "email", "password" }`

Set `ADMIN_EMAIL` and `ADMIN_PASSWORD` before seeding to provision or promote the configured admin account. Public signup always creates a fan.

The schema reserves delivery sequence, innings and over prediction uniqueness, and match configuration fields for the later live scoring, WebSocket, chat and AI phases. Those features are not active in Phase 1.
