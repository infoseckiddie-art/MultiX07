# AGENTS.md

## Stack
- npm workspaces: `client` (React + Vite) and `server` (Express + Mongoose). Root orchestrates both.
- Plain JavaScript ESM (`"type": "module"`); imports need `.js` extensions. No TypeScript.

## Commands
- Install: `npm install` (root)
- Dev (both): `npm run dev` (API :5000 via nodemon, web :5173 via Vite; Vite proxies `/api` to :5000)
- Build client: `npm run build` (only client builds; output `client/dist`)
- Start server: `npm run start` (serves `client/dist` if present)
- Seed DB: `npm run seed` (requires MongoDB running)
- Legacy MySQL import: `npm run import:legacy`
- Lint: `npm run lint` (server then client). Format: `npm run format`
- Test: `npm run test` (server then client). Single package: `npm run test -w server` / `-w client`. Single file: run `npx vitest run <path>` inside that package.
- Vitest server env is `node` with `mongodb-memory-server` available; client env is `jsdom` with setup `src/test/setup.js`.

## Environment
- Copy `client/.env.example` -> `client/.env` and `server/.env.example` -> `server/.env`.
- Server validates env with zod on boot and exits on invalid config; in `test` NODE_ENV, pino-http is disabled.
- MongoDB required for dev/server. SMTP optional in dev (OTPs logged to console).

## Architecture
- Server entrypoint `server/src/server.js` connects DB then starts. App factory `server/src/app.js`.
- API base `/api/v1` (v1 router) plus obscured admin prefix `ADMIN_API_PREFIX` (default `/api/v1/_ops`) mounted separately.
- Server serves built client from `client/dist` (resolved relative to `src/`) in prod; build client before `npm start`.
- Client admin UI path (`VITE_ADMIN_PATH`, default `/portal`) and admin API prefix (`VITE_ADMIN_API_PREFIX`) are separate concerns.

## Critical gotchas
- `ADMIN_API_PREFIX` (server `.env`) MUST equal `VITE_ADMIN_API_PREFIX` (client `.env`); client routing/refresh depends on prefix matching.
- Do not expose/rename admin routes under `/admin` — server returns 404 there by design; admin UI lives at the obscured `VITE_ADMIN_PATH`.
- `SEED_ADMIN_PASSWORD` etc. seed defaults are insecure; change for real deployments.
- ESLint server ignores `src/scripts/import-legacy.js`; unused vars must be prefixed with `_`.
- Lint exits 0 with 3 react-refresh warnings in client contexts (expected).
- Prettier config lives only at root (singleQuote, printWidth 100, trailingComma es5, semi).
- No tests currently exist; `--passWithNoTests` keeps CI green.
