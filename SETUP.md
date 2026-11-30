# MultiX 07 — Setup Guide

Cross-platform instructions to run the MultiX 07 monorepo on **Linux, macOS, and Windows**.

## Stack

- **Monorepo**: npm workspaces — `client` and `server` are installed from the repo root.
- **Client**: React 18 + Vite 6 (dev server on `:5173`).
- **Server**: Express + Mongoose (API on `:5000`).
- **Database**: MongoDB 7.
- Plain JavaScript ESM (no TypeScript).

During development Vite proxies `/api` to the API server, so you only need to open the web app at
`http://localhost:5173`.

## Prerequisites

| Tool | Version | Notes |
| --- | --- | --- |
| Node.js | 20 LTS or 22 LTS | `node -v` should print `v20.x` or `v22.x` |
| npm | 10+ | Ships with Node 20/22 |
| Git | Any recent version | |
| MongoDB | 7.x | Local install, Docker, or MongoDB Atlas |

Optional: Docker (for MongoDB), an SMTP account (to actually deliver OTP emails), MySQL (only for the
legacy import script).

## 1. Clone and install

Run these from the repository root (where the top-level `package.json` lives):

```bash
git clone <your-repo-url>
cd multix-mern
npm install
```

`npm install` must be run **once at the root**. It installs both workspaces via npm workspaces; you do
not need to run it inside `client/` or `server/`.

## 2. Create environment files

Copy the example files (never commit the real `.env` files):

**macOS / Linux / Git Bash / WSL**

```bash
cp server/.env.example server/.env
cp client/.env.example client/.env
```

**Windows PowerShell**

```powershell
Copy-Item server/.env.example server/.env
Copy-Item client/.env.example client/.env
```

**Windows CMD**

```bat
copy server\.env.example server\.env
copy client\.env.example client\.env
```

### Generate JWT secrets

`JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET` should be long random strings. Run the command twice and
paste one result into each variable.

**macOS / Linux / Git Bash / WSL**

```bash
openssl rand -hex 48
```

**Windows PowerShell (or any OS with Node installed)**

```powershell
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

### Important environment rules

- `ADMIN_API_PREFIX` in `server/.env` **must equal** `VITE_ADMIN_API_PREFIX` in `client/.env`
  (default `/api/v1/_ops`). If they differ, admin pages will fail to load data.
- The admin UI lives at the obscured `VITE_ADMIN_PATH` (default `/portal`). Routes under `/admin`
  intentionally return 404.
- The server validates environment variables with zod on boot and **exits** if a value is invalid.
- Client env changes require restarting the Vite dev server.

## 3. Start MongoDB

The default connection string is `mongodb://127.0.0.1:27017/multix`. Pick one of the options below.

### Option A — Local MongoDB install

Install MongoDB Community Server 7 from the official download page:
<https://www.mongodb.com/try/download/community>

- **Linux (systemd)**

  ```bash
  sudo systemctl start mongod
  sudo systemctl status mongod
  ```

- **macOS (Homebrew)**

  ```bash
  brew tap mongodb/brew
  brew install mongodb-community@7.0
  brew services start mongodb-community@7.0
  ```

- **Windows**

  Install as a Windows Service, then start it from an **Administrator** PowerShell/CMD:

  ```powershell
  net start MongoDB
  ```

Verify it is listening on `127.0.0.1:27017`.

### Option B — Docker

```bash
docker run -d --name multix-mongo -p 27017:27017 -v multix-mongo-data:/data/db mongo:7
```

Stop/start later with `docker stop multix-mongo` / `docker start multix-mongo`.

### Option C — MongoDB Atlas

Create a free cluster, then set `MONGODB_URI` in `server/.env` to the provided SRV string, e.g.:

```env
MONGODB_URI=mongodb+srv://<user>:<password>@<cluster>/multix?retryWrites=true&w=majority
```

### Bundled MongoDB (Linux x86_64 only)

The repo includes helper scripts that use a bundled Linux binary and `--fork`:

```bash
npm run mongo:start   # start bundled MongoDB
npm run mongo:stop    # stop it
npm run dev:local     # start bundled MongoDB + run the app
```

> These scripts are **Linux-only**. They rely on `.mongo-bin/` (Linux x86_64), which is gitignored and
> will not exist after cloning. On macOS/Windows use Option A or B instead.

## 4. Seed the database

With MongoDB running:

```bash
npm run seed
```

This creates plans, releases, landing content, and the seed admin. The admin credentials come from
`SEED_ADMIN_USERNAME`, `SEED_ADMIN_EMAIL`, and `SEED_ADMIN_PASSWORD` in `server/.env`.

> Change the seed credentials before any real deployment. Set `SEED_DEMO_USER=true` to also create a
> demo user (`demo@multix07.local` / `Demo1234!`).

## 5. Run in development

```bash
npm run dev
```

This starts both processes:

| Service | URL |
| --- | --- |
| Web app | <http://localhost:5173> |
| API | <http://localhost:5000> |
| Health check | <http://localhost:5000/api/v1/health> |
| Admin login | <http://localhost:5173/portal/login> |
| Admin dashboard | <http://localhost:5173/portal> |

## 6. Production build and run

```bash
npm run build
npm start
```

`npm run build` builds only the client into `client/dist`. `npm start` runs the server, which serves
`client/dist` when present. Open <http://localhost:5000>.

For production also set `NODE_ENV=production`, use strong JWT secrets, and configure SMTP (see below).

## Environment reference

### `server/.env`

| Variable | Default | Purpose |
| --- | --- | --- |
| `NODE_ENV` | `development` | `development`, `production`, or `test` |
| `PORT` | `5000` | API port |
| `MONGODB_URI` | `mongodb://127.0.0.1:27017/multix` | Database connection |
| `CLIENT_ORIGIN` | `http://localhost:5173` | Allowed CORS origin |
| `JWT_ACCESS_SECRET` | dev fallback | Access token signing secret |
| `JWT_REFRESH_SECRET` | dev fallback | Refresh token signing secret |
| `ACCESS_TOKEN_TTL` | `15m` | Access token lifetime |
| `REFRESH_TOKEN_TTL` | `7d` | Refresh token lifetime |
| `COOKIE_SECURE` | `false` (dev) | Set `true` when serving over HTTPS |
| `ADMIN_API_PREFIX` | `/api/v1/_ops` | Must match client `VITE_ADMIN_API_PREFIX` |
| `SMTP_HOST` | empty | SMTP server; empty in dev logs OTPs to the console |
| `SMTP_PORT` | `587` | SMTP port |
| `SMTP_SECURE` | `false` | Use TLS |
| `SMTP_USER` / `SMTP_PASS` | empty | SMTP credentials |
| `MAIL_FROM` | `MultiX 07 <no-reply@multix07.com>` | Sender address |
| `OTP_TTL_MINUTES` | `10` | OTP validity |
| `OTP_MAX_ATTEMPTS` | `5` | Wrong-code attempts before requiring a new OTP |
| `TELEGRAM_USERNAME` | `multix07support` | Contact handle |
| `SEED_ADMIN_USERNAME` / `SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD` | see example | Seed admin credentials |
| `SEED_DEMO_USER` | `false` | Create a demo user during seed |
| `LEGACY_MYSQL_*` | see example | Optional legacy MySQL import |
| `RELEASE_STORAGE_DIR` | `./storage/releases` | Installer upload directory |
| `RELEASE_MAX_FILE_MB` | `500` | Max installer upload size |

### `client/.env`

| Variable | Default | Purpose |
| --- | --- | --- |
| `VITE_API_URL` | `/api/v1` | API base path |
| `VITE_APP_NAME` | `MultiX 07` | Display name |
| `VITE_ADMIN_PATH` | `/portal` | Admin UI route |
| `VITE_ADMIN_API_PREFIX` | `/api/v1/_ops` | Must match server `ADMIN_API_PREFIX` |

## OTP and SMTP behavior

- If `SMTP_HOST` is **empty** and `NODE_ENV` is not `production`, OTP codes are printed to the server
  console (`Development OTP (SMTP not configured)`).
- If `SMTP_HOST` is set, OTPs are emailed to the requested address.
- In production, missing SMTP means OTP emails cannot be delivered.
- The database stores only a bcrypt hash of each OTP; you cannot recover an existing code from it.

## Commands

| Command | Description |
| --- | --- |
| `npm run dev` | Run API + web concurrently |
| `npm run dev:local` | Start bundled MongoDB then run both (Linux only) |
| `npm run build` | Build the client to `client/dist` |
| `npm start` | Start the server (serves `client/dist` if built) |
| `npm run seed` | Seed MongoDB (requires MongoDB) |
| `npm run import:legacy` | Import from a legacy MySQL database |
| `npm run lint` | Lint server then client |
| `npm run format` | Format server then client with Prettier |
| `npm run test` | Run server then client tests |
| `npm run test -w server` | Server tests only |
| `npm run test -w client` | Client tests only |

## Optional: legacy MySQL import

Fill in `LEGACY_MYSQL_*` in `server/.env`, then run `npm run import:legacy`. This is only needed if you
are migrating data from the old MySQL system; it is not required for a fresh setup.

## Troubleshooting

**`npm install` fails with `EBADPLATFORM` / `@rollup/rollup-linux-x64-gnu`**
The repo previously pinned a Linux-only Rollup binary as a root devDependency. It has been removed so
npm resolves the correct per-platform binary. If you still hit this on macOS/Windows, delete
`node_modules` and the lockfile entry, then reinstall:

```bash
# macOS / Linux / Git Bash
rm -rf node_modules package-lock.json && npm install
```

```powershell
# Windows PowerShell
Remove-Item -Recurse -Force node_modules, package-lock.json
npm install
```

**`MongooseServerSelectionError` / connection refused**
MongoDB is not running or `MONGODB_URI` is wrong. Start MongoDB (Section 3) and confirm it listens on
`127.0.0.1:27017` (or use your Atlas URI).

**Server exits immediately with `Invalid environment configuration`**
A value in `server/.env` failed validation. Check the printed field errors, especially
`NODE_ENV`, `PORT`, and `ADMIN_API_PREFIX` (must start with `/api/`).

**`EADDRINUSE` on port 5000 or 5173**
Another process is using the port. Stop it, or change `PORT` in `server/.env`. If you change the API
port, also update the proxy target in `client/vite.config.js` (`http://localhost:5000`), because the
Vite proxy target is hardcoded.

**Admin pages return 404**
Use the obscured admin path (`/portal` by default), not `/admin`. `/admin` is intentionally disabled.
Also confirm `ADMIN_API_PREFIX` (server) equals `VITE_ADMIN_API_PREFIX` (client).

**OTP never arrives**
In development, leave `SMTP_HOST` empty to see OTPs in the server console. In production, configure
SMTP. Also confirm the email belongs to an existing user for password reset, or request a registration
OTP for a new address.

**Windows-specific notes**
- Use PowerShell for the commands above; `--fork` and the bundled MongoDB scripts are not supported on
  Windows.
- Run MongoDB as a Windows Service (Option A) or via Docker (Option B).
- Paths in `server/.env` may use forward slashes (e.g. `./storage/releases`) on all platforms.

## Project structure

```
multix-mern/
├─ client/                 # React + Vite web app
│  ├─ src/
│  └─ .env.example
├─ server/                 # Express + Mongoose API
│  ├─ src/
│  └─ .env.example
├─ package.json            # npm workspaces + root scripts
├─ SETUP.md                # this file
└─ AGENTS.md               # contributor/agent notes
```
