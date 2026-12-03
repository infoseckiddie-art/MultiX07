# MultiX MERN Setup Guide

This is the backend, public website, and admin panel for MultiX. The desktop client lives in the separate `../chat-app` repository/folder.

The project is an npm-workspaces monorepo:

- `server/` - Express + Mongoose API, desktop licensing, translation proxy, releases.
- `client/` - React + Vite public site, user dashboard, and obscured admin panel.
- MongoDB - primary database.

## 1. Architecture at a glance

- API base: `/api/v1`
- Admin API base: `ADMIN_API_PREFIX`, default `/api/v1/_ops`
- Admin UI path: `VITE_ADMIN_PATH`, default `/portal`
- Public site: `/`
- Server port: `5000`
- Vite dev port: `5173`
- The server serves `client/dist` when it exists. `/admin` and `/admin/login` intentionally return 404.
- The desktop app activates against `/api/v1/desktop/activate`, then uses desktop JWT endpoints for account, license, and translation access.
- The public landing page reads its release data from the API. The API merges the latest published release for each platform (`windows`, `linux`, `macos`) into the landing response.

Important: the server admin prefix and client admin API prefix must match:

```dotenv
# server/.env
ADMIN_API_PREFIX=/api/v1/_ops

# client/.env
VITE_ADMIN_API_PREFIX=/api/v1/_ops
```

If these differ, the admin panel will load but every admin request will fail.

## 2. Prerequisites

- Node.js 20 LTS or 22 LTS (Node 22 is used in this workspace)
- npm 9 or newer (npm 10 recommended)
- MongoDB 7.x
- Git
- Linux, macOS, or Windows for development

The root `mongo:start` and `mongo:stop` scripts are Linux x86_64 only. They expect a bundled MongoDB binary at:

```text
.mongo-bin/mongodb-linux-x86_64-ubuntu2204-7.0.24/bin/mongod
```

`.mongo-bin/` and `.mongo-data/` are gitignored, so a fresh clone will not have them. Use one of these options instead:

- Install MongoDB locally and run it as a service.
- Run MongoDB with Docker:

  ```bash
  docker run -d --name multix-mongo \
    -p 127.0.0.1:27017:27017 \
    -v multix-mongo-data:/data/db \
    mongo:7
  ```

- Use MongoDB Atlas and put the connection string in `MONGODB_URI`.

## 3. Installation

From the repository root:

```bash
cd multix-mern
npm install
```

Because this is an npm-workspaces project, install once at the root. If you need to install a single workspace explicitly:

```bash
npm install -w server
npm install -w client
```

Do not commit `node_modules`, `client/dist`, `.env`, `server/storage/releases`, `.mongo-data`, or `.mongo-bin`.

## 4. Environment files

Create both files from the examples:

```bash
cp server/.env.example server/.env
cp client/.env.example client/.env
```

Never commit real `.env` values. `server/.env.tmp`, if present locally, is also private and must not be copied into source or documentation.

`server/src/config/env.js` calls `dotenv.config()` without an explicit path, so it loads `.env` from the current working directory. Run the API through the provided npm scripts (`npm run start`, `npm run dev`, `npm run seed`) or from inside `server/`. Running `node server/src/server.js` directly from the repository root will not load `server/.env`.

### 4.1 Server environment

The server validates these values with Zod at boot and exits if validation fails.

| Variable | Required | Default | Notes |
| --- | --- | --- | --- |
| `NODE_ENV` | No | `development` | `development`, `production`, or `test`. |
| `PORT` | No | `5000` | API port. |
| `MONGODB_URI` | Yes in practice | `mongodb://127.0.0.1:27017/multix` | MongoDB connection string. |
| `CLIENT_ORIGIN` | No | `http://localhost:5173` | Comma-separated allowed origins, no trailing slashes required. Include every web origin used in production. |
| `JWT_ACCESS_SECRET` | Yes in production | Dev-only default | Must be at least 32 characters in production and must not contain placeholder text. |
| `JWT_REFRESH_SECRET` | Yes in production | Dev-only default | Must be at least 32 characters in production. |
| `ACCESS_TOKEN_TTL` | No | `15m` | Web access token lifetime. |
| `REFRESH_TOKEN_TTL` | No | `7d` | Web refresh token lifetime. |
| `DESKTOP_TOKEN_TTL` | No | `30d` | Desktop session lifetime. |
| `DESKTOP_MAX_DEVICES` | No | `1` | Simultaneous desktop device slots per invite code. |
| `COOKIE_SECURE` | No | `true` in production, otherwise `false` | Must be `true` when `COOKIE_SAME_SITE=none`. |
| `COOKIE_DOMAIN` | No | empty | Set to the registrable domain (for example `.example.com`) to share auth across subdomains. |
| `COOKIE_SAME_SITE` | No | `strict` | `strict`, `lax`, or `none`. |
| `ADMIN_API_PREFIX` | No | `/api/v1/_ops` | Must start with `/api/`. Change to an unguessable path in production and mirror it in `VITE_ADMIN_API_PREFIX`. |
| `SMTP_HOST` | No | empty | Required for real OTP email delivery. If empty in development, OTPs are logged to the console. |
| `SMTP_PORT` | No | `587` | SMTP port. |
| `SMTP_SECURE` | No | `false` | `true` for implicit TLS, usually port 465. |
| `SMTP_USER` | No | empty | SMTP username. |
| `SMTP_PASS` | No | empty | SMTP password or app password. |
| `MAIL_FROM` | No | `MultiX 07 <no-reply@multix07.com>` | From address. Quote it in `.env` because of the spaces and angle brackets. |
| `OTP_TTL_MINUTES` | No | `10` | OTP validity window. |
| `OTP_MAX_ATTEMPTS` | No | `5` | OTP verification attempts before rejection. |
| `TELEGRAM_USERNAME` | No | `multix07support` | Used on public/contact surfaces. |
| `SEED_ADMIN_USERNAME` | No | `admin` | Seeded admin username. |
| `SEED_ADMIN_EMAIL` | No | `admin@multix07.local` | Seeded admin email. |
| `SEED_ADMIN_PASSWORD` | No | Insecure example default | Change immediately. Used only by the seed script. |
| `SEED_DEMO_USER` | No | `false` | When `true`, creates `demo@multix07.local` with password `Demo1234!`. |
| `LEGACY_MYSQL_HOST` | No | `127.0.0.1` | Optional legacy import only. |
| `LEGACY_MYSQL_PORT` | No | `3306` | Optional legacy import only. |
| `LEGACY_MYSQL_USER` | No | `root` | Optional legacy import only. |
| `LEGACY_MYSQL_PASSWORD` | No | empty | Optional legacy import only. |
| `LEGACY_MYSQL_DATABASE` | No | `multix_db` | Optional legacy import only. |
| `RELEASE_STORAGE_DIR` | No | `./storage/releases` | Resolved relative to the server process working directory. Set an absolute path in production. |
| `RELEASE_MAX_FILE_MB` | No | `500` | Maximum installer upload size in MB. |
| `TRANSLATE_PROVIDER` | No | `google` | `google` or `ai`. |
| `AI_TRANSLATE_BASE_URL` | No | `https://generativelanguage.googleapis.com/v1beta/openai` | OpenAI-compatible AI endpoint. |
| `AI_TRANSLATE_MODEL` | No | `gemini-3.5-flash-lite` | Model name for AI translation. |
| `AI_TRANSLATE_API_KEY` | No | empty | Server-side only. Never expose to the browser or commit it. |
| `AI_TRANSLATE_TIMEOUT_MS` | No | `8000` | AI request timeout. |
| `TRANSLATE_FALLBACK_GOOGLE` | No | `true` | Fall back to Google when AI fails or its quota is exhausted. |
| `TRANSLATE_REQUIRE_PRO` | No | `false` | When `true`, Free plans use Google and only active Pro plans use AI. |
| `TRANSLATE_DAILY_LIMIT_FREE` | No | `300` | Free-plan daily translated-text limit. |
| `TRANSLATE_DAILY_LIMIT_PRO` | No | `3000` | Pro-plan daily translated-text limit. |
| `TRANSLATE_RATE_LIMIT_PER_MIN` | No | `45` | Per-minute translation rate limit. |
| `SEED_FORCE_ADMIN_UPDATE` | No | unset | Read directly by the seed script, not listed in `.env.example`. Set to `true` to update an existing admin password/profile. |

Generate production secrets with:

```bash
openssl rand -hex 48
```

Use a different value for `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET`.

### 4.2 Client environment

Vite only reads `VITE_*` variables at build/dev-server start. Restart `npm run dev -w client` after changing them, and rebuild for production.

| Variable | Required | Default | Notes |
| --- | --- | --- | --- |
| `VITE_API_URL` | No | `/api/v1` | Use `/api/v1` for same-origin deployments, or a full origin such as `https://api.example.com/api/v1`. |
| `VITE_APP_NAME` | No | `MultiX 07` | Public app name. |
| `VITE_ADMIN_PATH` | No | `/portal` | Browser path for the admin UI. Does not have to equal the API prefix. |
| `VITE_ADMIN_API_PREFIX` | No | `/api/v1/_ops` | Must match server `ADMIN_API_PREFIX` exactly. |

## 5. MongoDB and first-run data

Start MongoDB using whichever method you chose in section 2. If you have the bundled binary:

```bash
npm run mongo:start
npm run seed
```

If you use a system MongoDB or Docker, make sure it is already running, then:

```bash
npm run seed
```

The seed script:

- Creates indexes for all models.
- Upserts the Basic and Pro plans.
- Upserts the public ad/promotion record.
- Upserts sample release records. These are `external` releases without URLs, so their downloads show as unavailable until you upload/set real releases.
- Seeds default landing content.
- Creates the admin user from `SEED_ADMIN_*`.
- Optionally creates the demo user when `SEED_DEMO_USER=true`.

To update an existing seeded admin account instead of skipping it:

```bash
SEED_FORCE_ADMIN_UPDATE=true npm run seed
```

`SEED_ADMIN_PASSWORD` is insecure by default. Change it before using the admin panel anywhere other than a local machine.

## 6. Running locally

```bash
npm run dev
```

This starts both processes with `concurrently`:

- API: `http://localhost:5000` via `npm run dev -w server` (nodemon)
- Web: `http://localhost:5173` via `npm run dev -w client` (Vite)
- Vite proxies `/api` to `http://localhost:5000`

Individual commands:

```bash
npm run dev -w server
npm run dev -w client
npm run start
npm run build
```

- `npm run start` runs the API in normal Node mode.
- `npm run build` builds only the client into `client/dist`.
- After `npm run build`, `npm run start` serves the SPA from `client/dist` if present.
- The server falls back to SPA routing only for non-`/api` GET requests.

Local URLs:

- Public site: `http://localhost:5173`
- Admin login: `http://localhost:5173/portal/login`
- API health: `http://localhost:5000/api/v1/health`

When you change `ADMIN_API_PREFIX` or `VITE_ADMIN_API_PREFIX`, restart both processes. When you change any server `.env` value, restart the API. When you change any `VITE_*` value, restart Vite or rebuild the client.

### 6.1 Complete command reference

Root commands:

| Command | What it runs |
| --- | --- |
| `npm run install:all` | `npm install` at the root. Same as the normal install. |
| `npm run dev` | API and client together with `concurrently`. |
| `npm run dev:local` | `npm run mongo:start && npm run dev`. Linux x86_64 bundled Mongo only. |
| `npm run mongo:start` | Starts the bundled MongoDB in the background. |
| `npm run mongo:stop` | Stops the bundled MongoDB. |
| `npm run build` | Builds `client/dist`. |
| `npm run start` | Runs the API with normal Node. |
| `npm run seed` | Seeds plans, landing, releases, admin, and optional demo user. |
| `npm run import:legacy` | Runs the legacy MySQL importer. Requires the legacy database and env values. |
| `npm run lint` | Lints server, then client. |
| `npm run format` | Prettier on server, then client. This rewrites files. |
| `npm run test` | Runs server tests, then client tests. |

Workspace commands, run from the repository root:

```bash
npm run dev -w server
npm run start -w server
npm run seed -w server
npm run ensure-indexes -w server
npm run import:legacy -w server
npm run test -w server
npm run lint -w server
npm run format -w server

npm run dev -w client
npm run build -w client
npm run preview -w client
npm run test -w client
npm run lint -w client
npm run format -w client
```

`ensure-indexes` is available as a server script but is not wrapped by a root script. Run it after migrations or when you need indexes without full seeding.

## 7. Translation engine setup

The desktop client does not need to be rebuilt when you switch translation engines. It calls the server's desktop translation endpoints, and the server selects the engine from its environment.

Supported language codes:

```text
en, my, zh-CN, ru, ja, ko, th, vi, fr, de, es, ar, bn, hi
```

- `zh` and `zh-*` are normalized to `zh-CN`.
- Google-specific mapping is applied server-side for `zh-CN`, `es`, `ar`, and `bn`.
- Supported tones are `auto`, `business`, and `casual`.

### 7.1 Free mode - Google Translate, no API key

This is the simplest mode:

```dotenv
TRANSLATE_PROVIDER=google
AI_TRANSLATE_API_KEY=
TRANSLATE_FALLBACK_GOOGLE=true
```

No paid key is required. The server uses Google Translate endpoints directly. The desktop client still requires a valid activated desktop session because translation requests pass through the authenticated `/api/v1/desktop/translate` endpoint.

Restart the API after changing these values.

### 7.2 Free AI mode - Google AI Studio key

Use an OpenAI-compatible endpoint and a Google AI Studio key:

```dotenv
TRANSLATE_PROVIDER=ai
AI_TRANSLATE_BASE_URL=https://generativelanguage.googleapis.com/v1beta/openai
AI_TRANSLATE_MODEL=gemini-3.5-flash-lite
AI_TRANSLATE_API_KEY=<your-google-ai-studio-key>
AI_TRANSLATE_TIMEOUT_MS=8000
TRANSLATE_FALLBACK_GOOGLE=true
TRANSLATE_REQUIRE_PRO=false
```

The key stays on the server. Do not put it in `client/.env`, the desktop app, or source control.

If the AI key is empty while `TRANSLATE_PROVIDER=ai`, the server logs a warning and falls back to Google.

### 7.3 Paid production mode

For paid AI providers, keep the same `TRANSLATE_PROVIDER=ai` shape and change:

```dotenv
AI_TRANSLATE_BASE_URL=<provider-openai-compatible-base-url>
AI_TRANSLATE_MODEL=<provider-model-name>
AI_TRANSLATE_API_KEY=<provider-api-key>
TRANSLATE_FALLBACK_GOOGLE=true
TRANSLATE_REQUIRE_PRO=true
TRANSLATE_DAILY_LIMIT_FREE=300
TRANSLATE_DAILY_LIMIT_PRO=3000
TRANSLATE_RATE_LIMIT_PER_MIN=45
```

Behavior:

- `TRANSLATE_REQUIRE_PRO=true` downgrades Free-plan users to Google and reserves AI for active Pro users.
- Quotas are enforced per user and day. Rate limiting is per minute.
- The server caches translations in memory: up to 2000 entries, 6-hour TTL. Restarting the API clears the server cache.
- The desktop client also has a small local translation cache (up to 800 entries), so a previously translated phrase may still appear immediately after a server change.
- Google remains the fallback when AI fails and `TRANSLATE_FALLBACK_GOOGLE=true`.

To verify the active engine after a restart, inspect the desktop translation status endpoint while authenticated as an activated desktop device:

```text
GET /api/v1/desktop/translate/status
```

## 8. Desktop app connection and activation

The desktop client needs:

1. A user account with a valid invite code.
2. The API reachable from the desktop machine.
3. A free device slot, controlled by `DESKTOP_MAX_DEVICES` and `DESKTOP_TOKEN_TTL`.

Desktop endpoints:

```text
POST /api/v1/desktop/activate
GET  /api/v1/desktop/me
POST /api/v1/desktop/logout
GET  /api/v1/desktop/translate/status
POST /api/v1/desktop/translate
GET  /api/v1/desktop/accounts
```

If the desktop app runs on the same machine as the API, prefer `http://127.0.0.1:5000/api/v1` over `http://localhost:5000/api/v1`. `localhost` can resolve to IPv6 `::1` on some systems while the API is bound differently, producing an “offline” state even though the server is running.

## 9. Three-OS release management

The landing page exposes Windows, Linux, and macOS downloads. A download is active only when the API has a release that is:

- `status: published`
- `isLatest: true`
- for the matching platform

The release API returns three platform groups (`windows`, `linux`, `macos`) and marks each release as downloadable only when it has a local uploaded file or an external URL.

Allowed file types:

| Platform | Installer types | Accepted file extensions |
| --- | --- | --- |
| Windows | `msi`, `exe` | `.msi`, `.exe` |
| Linux | `deb`, `appimage` | `.deb`, `.AppImage` |
| macOS | `dmg`, `zip` | `.dmg`, `.zip` |

Upload limits and storage:

- `RELEASE_MAX_FILE_MB`, default `500`.
- Local files are stored under `RELEASE_STORAGE_DIR`, default `./storage/releases` relative to the server process.
- Use an absolute, persistent, writable path in production.
- The upload endpoint verifies file magic bytes, not just the extension. A renamed file will be rejected.
- The public download route increments the release download counter.

### 9.1 Upload a release from the admin panel

1. Start MongoDB, the API, and the client.
2. Sign in at `http://localhost:5173/portal/login` with the seeded admin account.
3. Open `Releases` in the admin sidebar.
4. Click `New release`.
5. Choose the platform: `Windows (.msi)`, `Linux (.deb)`, or `macOS (.dmg)`.
6. Choose the source:
   - `Direct file upload` - select the installer. The server stores it and computes the size.
   - `External / cPanel URL` - provide a public download URL. This stores a link instead of a local file.
7. Select the installer type. The defaults are `msi`, `deb`, and `dmg`. Alternate types are `exe`, `appimage`, and `zip`.
8. Enter a semver `Version`, title, summary, changelog, and optional Markdown notes.
9. Set `Status` to `Published`.
10. Check `Set as latest` if this build should power the public download button.
11. Click `Create release`.

After creating, you can also click `Publish / Set latest` on an existing release. That endpoint marks the release as latest and publishes it if it was still a draft. Only one release per platform should be latest.

### 9.2 Important Windows `.msi` and `.exe` note

The separate desktop project (`../chat-app`) currently builds Windows output with electron-builder's `nsis` target, which produces an `.exe`, not an `.msi`. The admin release form accepts both `.msi` and `.exe` for Windows.

The landing page defaults to `.msi` / `.deb` / `.dmg` when no release exists, but when a release exists it displays the release's actual `installerType` (`.msi`, `.exe`, `.deb`, `.AppImage`, `.dmg`, or `.zip`). Uploading an `.exe` therefore shows `.exe`, not `.msi`. Either:

- Produce and upload a real `.msi`, or
- Upload the NSIS `.exe` and accept that the Windows button will advertise `.exe`, or
- Add an MSI target to the desktop project.

Do not document `npm run dist:win` in the desktop project as producing an `.msi`; it does not with the current config.

### 9.3 Reverse proxy for large uploads

The server accepts installer uploads directly, but a reverse proxy may reject them first. For Nginx, raise the body limit above `RELEASE_MAX_FILE_MB`, for example:

```nginx
client_max_body_size 600m;
proxy_read_timeout 300s;
proxy_send_timeout 300s;
```

If uploads fail with HTTP 413, the reverse proxy limit is the usual cause. If they fail with a magic-byte error, the file type is wrong or the file is not a real installer.

### 9.4 Desktop update checks

The desktop app calls:

```text
GET /api/v1/releases/check?platform=<windows|linux|macos>&currentVersion=<version>
```

Keep `version` values valid semver and publish the intended latest build for each platform.

## 10. Tests, lint, and build

From the root:

```bash
npm run test
npm run lint
npm run format
npm run build
```

Workspace-specific:

```bash
npm run test -w server
npm run test -w client
npm run lint -w server
npm run lint -w client
```

Server tests use Vitest and `mongodb-memory-server`. They do not require the local MongoDB service, but the first run may need to download a MongoDB test binary.

Single server test file:

```bash
cd server
npx vitest run tests/translation.test.js
```

The current server test files are:

```text
tests/adminAuth.test.js
tests/desktop.test.js
tests/landing.test.js
tests/plans.test.js
tests/releases.test.js
tests/translation.test.js
```

The client has Vitest configured with jsdom and `src/test/setup.js`, but the current scripts use `--passWithNoTests`, so the client test command passes when no client tests exist.

Note: `AGENTS.md` may be older than the current test suite. Trust the actual scripts and test files above.

## 11. Production deployment checklist

- Set `NODE_ENV=production`.
- Set strong, distinct `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET` values of at least 32 characters.
- Set `MONGODB_URI` to the production database.
- Set `CLIENT_ORIGIN` to every HTTPS origin that calls the API.
- Set `COOKIE_SECURE=true`; if using cross-site cookies, set `COOKIE_SAME_SITE=none`.
- Set `COOKIE_DOMAIN` if auth must be shared across subdomains.
- Change `ADMIN_API_PREFIX` to an unguessable value and set the same `VITE_ADMIN_API_PREFIX` before building the client.
- Configure SMTP so OTP and verification email work.
- Set `RELEASE_STORAGE_DIR` to an absolute path on persistent storage and ensure the service user can write it.
- Raise reverse-proxy body limits above the release upload limit.
- Build the client with `npm run build`, then start the API with `npm start`.
- Terminate HTTPS at the reverse proxy. The app sets `trust proxy`, so forwarded headers are honored.
- Back up MongoDB and the release storage directory.
- Do not expose the admin prefix, release storage directory, `.env`, or MongoDB publicly.

## 12. Troubleshooting

### MongoDB connection refused

- Confirm MongoDB is running on the host and port in `MONGODB_URI`.
- If using Docker, confirm the port mapping is `127.0.0.1:27017:27017`.
- The bundled `mongo:start` script requires the exact `.mongo-bin` version and path; it is not present after a fresh clone.
- On Linux, check `.mongo-data/mongod.log` if using the bundled script.

### API exits immediately on startup

The server validates environment variables with Zod and exits on invalid config. Read the terminal error. Common causes:

- `ADMIN_API_PREFIX` does not start with `/api/`.
- `COOKIE_SAME_SITE=none` with `COOKIE_SECURE=false`.
- Production JWT secrets shorter than 32 characters or containing placeholder text.
- Invalid enum values such as `TRANSLATE_PROVIDER=openai` instead of `google` or `ai`.

### Port already in use

- API: change `PORT` in `server/.env`.
- Client: change the Vite server port and update `CLIENT_ORIGIN`/`VITE_API_URL` if needed.

### Admin panel loads but requests fail

- `ADMIN_API_PREFIX` and `VITE_ADMIN_API_PREFIX` must be identical.
- `/admin` is intentionally a 404. Use the configured `VITE_ADMIN_PATH`, default `/portal`.
- If you changed `VITE_ADMIN_PATH` or the API prefix, rebuild/restart the client.
- Check that the logged-in account has `role: admin`. Re-run the seed with `SEED_FORCE_ADMIN_UPDATE=true` if the admin password or profile is stale.

### OTP email is not sent

- In development, leaving `SMTP_HOST` empty is supported; the OTP is logged to the API console.
- In production, configure `SMTP_HOST`, port, credentials, and `MAIL_FROM`.
- If using Gmail or another provider, use an app password and the correct TLS mode/port.

### Translation is not using AI

- Confirm `TRANSLATE_PROVIDER=ai`.
- Confirm `AI_TRANSLATE_API_KEY` is non-empty.
- If `TRANSLATE_REQUIRE_PRO=true`, confirm the user has an active Pro plan.
- Check daily quota and per-minute limits.
- Check the API logs for AI timeout/fallback messages.
- Remember that the server and desktop both cache translations.

### Translation returns `Server unreachable`

- The desktop app cannot reach the API. This is not necessarily a translation-engine problem.
- Use `127.0.0.1` instead of `localhost` for the desktop API URL on local machines.
- Confirm the API is running, the URL includes `/api/v1`, and firewall/proxy settings allow the connection.
- The desktop client reports network errors as `MultiX Cloud: Offline (fetch failed)` by design.

### Release upload fails

- Confirm the file extension is allowed for the selected platform.
- Confirm the file is a real installer. The server checks magic bytes:
  - MSI: OLE compound file header
  - EXE: `MZ`
  - DEB: `!<arch>`
  - AppImage: ELF header
  - DMG: `koly` trailer/header
  - ZIP: `PK` header
- Check `RELEASE_MAX_FILE_MB`.
- Check the reverse proxy body limit.
- Check that `RELEASE_STORAGE_DIR` exists, is writable, and has enough disk space.

### Download button says unavailable

- The release is not `published`, not `isLatest`, or not for that platform.
- A local release has no uploaded file.
- An external release has no `externalUrl`.
- Re-publish or set the correct release as latest.

## 13. Security reminders

- Never commit `.env` files or real SMTP/AI/JWT secrets.
- Never expose `AI_TRANSLATE_API_KEY` to `client/` or the desktop app.
- Change default seeded credentials immediately.
- Use an unguessable `ADMIN_API_PREFIX` in production.
- Serve production over HTTPS and keep `COOKIE_SECURE=true`.
- Restrict database and release-storage access to the application host.
- Treat release installers as executable code: verify uploads, keep backups, and never serve an unexpected file type.
