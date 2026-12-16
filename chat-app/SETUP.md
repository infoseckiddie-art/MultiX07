# MultiX Desktop Setup Guide

`chat-app` is the Electron desktop client for MultiX. It provides isolated webview accounts for eight platforms, a manual network/proxy engine, a live chat translator, subscription/license handling, ads, and update checks against the MultiX API.

Use the backend in `../multix-mern` for activation, accounts, releases, updates, ads, and cloud translation.

## 1. Project layout

```text
chat-app/
├── electron.vite.config.mjs     # electron-vite build config and aliases
├── package.json                 # scripts, dependencies, electron-builder config
├── src/
│   ├── main/                    # Electron main process
│   │   ├── config.js            # API URLs, endpoints, platforms, languages
│   │   ├── index.js             # window lifecycle, webview security, IPC boot
│   │   ├── ipc/                 # auth, accounts, proxy, translation, system IPC
│   │   └── services/            # API client, network, Tor, sing-box, translator
│   ├── preload/                 # contextBridge APIs (`index.js`, `webview.js`)
│   ├── renderer/                # React UI, stores, pages, components
│   └── shared/                  # translator engine injected into webviews
├── resources/
│   ├── tor/                     # Tor Expert Bundle layout
│   ├── sing-box/                # Optional sing-box binaries
│   └── icons/                   # Branding/build icons
└── release/                     # electron-builder output
```

The renderer never talks to the backend directly. It calls `window.multix` / `window.electronAPI`, which forwards to an allowlisted IPC channel in the main process.

## 2. Prerequisites

- Node.js 20 LTS or 22 LTS (Node 22 is used in this workspace)
- npm 9 or newer (npm 10 recommended)
- Git
- The MultiX API running and reachable
- Linux only: the usual Electron runtime libraries

The existing Linux `.deb` declares these dependencies:

```text
libgtk-3-0, libnotify4, libnss3, libxss1, libxtst6, xdg-utils,
libatspi2.0-0, libuuid1, libsecret-1-0
```

For secure token storage, a working OS keyring is strongly recommended:

- Linux: GNOME Keyring / KWallet and `libsecret`
- macOS: Keychain
- Windows: DPAPI-backed Credential Manager

If `safeStorage.isEncryptionAvailable()` is false, the app warns and stores the desktop token without OS encryption.

## 3. Installation

From the `chat-app` directory:

```bash
cd chat-app
npm install
```

`postinstall` runs `electron-builder install-app-deps` to rebuild native dependencies against the installed Electron version.

Install/build on the target OS where possible. Electron and Electron Builder cross-platform output is most reliable on native CI runners.

## 4. Backend configuration

The main process reads its base URLs from the environment:

| Variable | Required | Default | Purpose |
| --- | --- | --- | --- |
| `MULTIX_API_URL` | No | Dev: `http://localhost:5000/api/v1`; packaged: `https://multix07.com/api/v1` | Desktop API base, including `/api/v1`. |
| `MULTIX_ADS_URL` | No | value of `MULTIX_API_URL` | Ads endpoint base. |
| `MULTIX_UPDATE_URL` | No | value of `MULTIX_API_URL` | Update-check/release base. |
| `ELECTRON_RENDERER_URL` | No | unset | Set automatically by `electron-vite dev`; the main window loads this dev-server URL when present. Do not set manually unless you know why. |
| `NODE_ENV` | No | unset outside build tooling | Used by shared code for dev/production behavior. |

Important: there is no `dotenv` loader in this project. A `.env` file is not read by the Electron main process. Put variables in the shell environment before launching, or change the defaults in `src/main/config.js` before building.

The default API base is environment-aware: development uses `http://localhost:5000/api/v1`, while packaged builds use `https://multix07.com/api/v1` (`DEFAULT_PROD_API_URL` in `src/main/config.js`). In production only `https://` is accepted; in development `https://` and loopback `http://` (`localhost` / `127.0.0.1`) are accepted.

Development against a local API:

```bash
MULTIX_API_URL=http://127.0.0.1:5000/api/v1 npm run dev
```

Packaged app with runtime overrides:

```bash
MULTIX_API_URL=https://api.example.com/api/v1 ./release/linux-unpacked/multix07
```

AppImage:

```bash
MULTIX_API_URL=https://api.example.com/api/v1 ./release/MultiX-2.0.1.AppImage
```

These values are read at runtime. Restart the app after changing them. CI/release builds may also set `MULTIX_API_URL` when running `npm run build`; electron-vite injects it as a build-time fallback (runtime env still wins). If you edit `src/main/config.js`, rebuild the app.

Prefer `127.0.0.1` over `localhost` for a local API. `localhost` can resolve to IPv6 `::1` while the API is unreachable there, which looks like an offline server.

Backend endpoints used by the desktop app:

```text
POST /desktop/activate
GET  /desktop/me
POST /desktop/logout
GET  /desktop/accounts
GET  /ads/active
GET  /releases/check?platform=<platform>&currentVersion=<version>
GET  /desktop/translate/status
POST /desktop/translate
```

All are relative to `MULTIX_API_URL` (`.../api/v1`).

## 5. Running in development

```bash
npm run dev
```

This runs `electron-vite dev`, starts the renderer dev server, compiles main/preload, and launches Electron. DevTools open automatically when the app is not packaged.

Other scripts:

```bash
npm run start       # same as dev: electron-vite dev
npm run build       # compile main, preload, and renderer into dist/
npm run lint        # runs the package lint script
npm run dist        # electron-builder for the current OS/config targets
npm run dist:win    # electron-builder --win
npm run dist:mac    # electron-builder --mac
npm run dist:linux  # electron-builder --linux
npm run dist:deb    # npm run build && electron-builder --linux deb
```

`npm run start` is not a production server; it is the Electron dev command. `npm run dist` and the per-OS `dist:*` scripts except `dist:deb` do not run `npm run build` automatically, so build first.

The package's `npm run lint` script is non-failing by definition: it runs `npx eslint ...` and falls back to printing `eslint not configured` if ESLint errors or is unavailable. Do not treat a green result from this script as proof that lint passed.

### How the dev window loads

- Unpackaged + `ELECTRON_RENDERER_URL`: load the Vite dev URL.
- Otherwise: load `dist/renderer/index.html`.

If you see a blank window after a build-related change, run `npm run build` and relaunch, and check the terminal for `did-fail-load`, `render-process-gone`, and renderer console messages.

## 6. Desktop features and runtime behavior

### 6.1 Isolated accounts and platforms

The eight platforms are:

```text
telegram, whatsapp, gmail, facebook, messenger, instagram, tiktok, discord
```

Proxy-enabled platforms are:

```text
whatsapp, facebook, messenger, instagram
```

Translatable platforms are:

```text
telegram, whatsapp
```

Each account uses an isolated Electron session partition. Webviews use a clean desktop Chrome User-Agent with Electron/app tokens stripped.

### 6.2 Network and proxy engine

The network engine supports four modes:

| Mode | Behavior |
| --- | --- |
| `system` | App-level proxy off. Uses the normal system connection, so an OS VPN/TUN still works. This is the launch default. |
| `tor` | Local Tor SOCKS5 proxy, preferred `127.0.0.1:9050`, with automatic fallback to a free loopback port if 9050 is occupied. |
| `key` | Outline `ss://` or Simplify/V2Ray/Xray `vless`, `vmess`, or `trojan` profiles through a local `sing-box` SOCKS inbound. |
| `custom` | Manual SOCKS5 or HTTP proxy, with optional username/password. |

Strict manual-only behavior:

- The app always starts in `system` mode.
- Tor never auto-starts.
- Tor and sing-box start only after an explicit user action.
- Start/stop/restart operations are serialized to avoid races.
- User-requested stop is reported as `stopped`, not `failed`.
- Proxy profiles and credentials are stored with Electron `safeStorage`; secrets must not be logged.

Routing scopes:

- `proxy-platforms` (default): route only WhatsApp, Facebook, Messenger, and Instagram.
- `all`: route all platform webviews.

Tor behavior:

- Status values include `stopped`, `starting`, `running`, `failed`, and `unavailable`.
- Bootstrap progress is streamed to the UI.
- Exit IP lookup runs asynchronously after bootstrap and does not block the toggle.
- Cancel is supported while starting.
- The Tor process is killed on app quit.

sing-box behavior:

- Used for key profiles.
- Runs with a generated config under `app.getPath('userData')/proxy/sing-box-config.json`.
- Uses a local ephemeral SOCKS port.
- Child output is swallowed so raw keys are not logged.
- Binary resolution checks the bundled path first, then `sing-box` in `PATH`.
- If missing, status is `binary_missing` and the app keeps running.

### 6.3 Translator

Translation happens in the Electron main process and is injected into translatable webviews through a DOM-safe engine. Translation lines are created with `createElement`/`textContent`, never `innerHTML`.

Modes:

| Mode | UI label | Behavior |
| --- | --- | --- |
| `cloud` | `MultiX Cloud` | Uses the MultiX backend desktop translation proxy with the desktop JWT. Falls back to direct Google Translate when the server is unreachable or rejects the request. |
| `standard` | `Local Free` | Calls Google Translate directly from the main process. |
| `byok` | `Personal Key` | Calls a personal OpenAI-compatible endpoint with an encrypted API key. |

BYOK defaults:

```text
Base URL: https://api.openai.com/v1
Model:    gpt-4o-mini
```

Supported language codes:

```text
en, my, zh-cn, ru, ja, ko, th, vi, fr, de, es, ar, bn, hi
```

Accepted aliases normalize to these codes, for example `zh`, `cn`, `zh-Hans`, `zh-TW` -> `zh-cn`; `vn` -> `vi`.

Tones:

```text
auto, business, casual
```

The translator cache is an in-memory LRU of up to 800 entries, keyed by mode, tone, target language, and normalized text. Restarting the app clears it.

In the UI, WhatsApp translation is always on for translatable accounts. Other translatable platforms require Pro and a per-account ON/OFF toggle. Arabic translation lines are rendered right-to-left.

### 6.4 IPC and preload security

- Main window: `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, `webviewTag: true`.
- Webviews: isolated preload, `contextIsolation: true`, `nodeIntegration: false`.
- Preload exposes a limited API through `contextBridge`.
- IPC modules register a strict channel allowlist. Duplicate channel names throw at startup.
- Network failures are converted to a structured offline response:

```json
{
  "success": false,
  "offline": true,
  "code": "NETWORK_ERROR",
  "error": "Server unreachable"
}
```

This includes `fetch failed`, `ECONNREFUSED`, `ENOTFOUND`, `ETIMEDOUT`, and `UND_ERR_CONNECT_TIMEOUT`.

If you add an IPC feature, add it to the relevant `src/main/ipc/*` module and expose it through the appropriate preload script. Do not enable `nodeIntegration` in the renderer as a shortcut.

## 7. Bundled binaries and resources

The build copies these resource directories into the packaged app:

| Source | Packaged location |
| --- | --- |
| `resources/tor/` | `resources/tor/` (`process.resourcesPath/tor`) |
| `resources/sing-box/` | `resources/sing-box/` (`process.resourcesPath/sing-box`) |
| `resources/icons/` | `resources/icons/` |

Binaries are not committed except for the Windows Tor bundle. A fresh checkout is not automatically usable for every proxy mode.

### 7.1 Tor

Development path:

```text
resources/tor/<platform-arch>/tor
resources/tor/<platform-arch>/tor.exe
```

Packaged path:

```text
<process.resourcesPath>/tor/<platform-arch>/tor
<process.resourcesPath>/tor/<platform-arch>/tor.exe
```

Platform directories:

```text
linux-x64
darwin-x64
darwin-arm64
win32-x64
```

Current state of `resources/tor`:

- `win32-x64/tor.exe` is present, along with pluggable transports.
- `linux-x64` and the macOS directories contain only README/placeholder files.
- `common/geoip`, `common/geoip6`, and `common/torrc-defaults` are present.

Consequences:

- Windows Tor mode can work with the bundled files if the binary is executable.
- Linux and macOS Tor mode reports `binary_missing` until you add a Tor Expert Bundle binary for that platform.
- Tor has no `PATH` fallback. The app only checks the bundled resource path.
- Add a build step or CI artifact download if you want relocatable Linux/macOS installers that include Tor.

Required Tor layout example on Linux:

```text
resources/tor/linux-x64/tor
resources/tor/common/geoip
resources/tor/common/geoip6
```

Make the binary executable before packaging:

```bash
chmod +x resources/tor/linux-x64/tor
```

The app stores Tor runtime data under:

```text
app.getPath('userData')/tor/
```

### 7.2 sing-box

Development path:

```text
resources/sing-box/<platform-arch>/sing-box
resources/sing-box/<platform-arch>/sing-box.exe
```

Packaged path:

```text
<process.resourcesPath>/sing-box/<platform-arch>/sing-box
```

Supported directory names include:

```text
win32-x64
linux-x64
linux-arm64
darwin-x64
darwin-arm64
```

Current state: the resource directories contain README placeholders only, no binaries.

Resolution order:

1. Bundled binary under the resource path.
2. `sing-box` in `PATH` (probes `sing-box version`).
3. Otherwise status `binary_missing`.

For development on Linux/macOS, installing `sing-box` into `PATH` is enough for key profiles. For distributable builds, place the correct binary in `resources/sing-box/<platform-arch>/` and make it executable:

```bash
chmod +x resources/sing-box/linux-x64/sing-box
```

Do not commit large third-party binaries unless your release process explicitly requires it.

## 8. Building installers

Build the app first unless the script already includes a build:

```bash
npm run build
```

Output is written to `dist/` and then packaged into `release/`.

### Linux

Build both configured Linux targets (AppImage + deb):

```bash
npm run dist:linux
```

Build only the Debian package (this script runs `npm run build` first):

```bash
npm run dist:deb
```

Existing artifacts in this workspace:

```text
release/MultiX-2.0.1.AppImage
release/multix07_2.0.1_amd64.deb
```

Install the `.deb`:

```bash
sudo apt install ./release/multix07_2.0.1_amd64.deb
```

Launch:

```bash
multix07
```

Uninstall:

```bash
sudo apt remove multix07
```

Run the AppImage:

```bash
chmod +x release/MultiX-2.0.1.AppImage
./release/MultiX-2.0.1.AppImage
```

The `.deb` installs the application under `/opt/MultiX/`, with desktop entry `Name=MultiX` and executable `/opt/MultiX/multix07`.

### Windows

```bash
npm run build
npm run dist:win
```

Current config uses the `nsis` target, so Windows output is an NSIS `.exe` installer under `release/`, not an `.msi`.

There is no MSI target configured. Do not claim that `npm run dist:win` produces `.msi`. To generate an MSI you must add an electron-builder MSI target (or use a separate MSI authoring tool) and rebuild on Windows/CI.

### macOS

```bash
npm run build
npm run dist:mac
```

The configured target is `dmg`, with icon `resources/icons/icon.icns`. Run macOS packaging on macOS. Code signing/notarization is not configured in this repository; unsigned builds will show Gatekeeper warnings.

### Icons

Current `resources/icons` contains:

```text
icon.ico
mx_logo.png
README.md
```

Missing according to `resources/icons/README.md`:

```text
icon.icns        # required for macOS DMG builds
512x512.png      # recommended/required for proper Linux icon generation
```

The Linux builder config references `resources/icons/icon.png`, which is also absent. Add the proper PNG/ICNS assets before official releases to avoid fallback/low-quality icons.

### Packaging notes

- Windows and macOS builds are best produced on their native OS or native CI runners.
- Linux `.deb` requires a Debian-compatible build host.
- The build copies `resources/tor`, `resources/sing-box`, and `resources/icons` into the app.
- `asarUnpack` includes main-process services and resource paths. Do not move proxy/translation service files into a non-unpacked location without verifying runtime file access.
- No code signing is configured for Windows or macOS.

## 9. Verification checklist

After setup:

1. Start the API and web app in `../multix-mern`.
2. Run the desktop app with `MULTIX_API_URL` pointing at the API.
3. Activate a desktop session with a valid invite code.
4. Confirm `/desktop/me` succeeds and the dashboard loads.
5. Add an account and verify the isolated webview loads.
6. In `Settings`, verify the translator modes appear: `MultiX Cloud`, `Local Free`, `Personal Key`.
7. Switch translation mode/tone, translate a short message, and confirm the bubble appears.
8. Toggle Tor. On Linux/macOS without a Tor binary, expect `binary_missing`, not a crash.
9. Add a key profile and verify `sing-box` starts; if missing, install it or add the bundled binary.
10. Check release/update calls against the correct backend.

Useful terminal checks:

```bash
# API reachable?
curl -i http://127.0.0.1:5000/api/v1/health

# Tor binary present?
ls -l resources/tor/linux-x64/tor

# sing-box present in PATH?
sing-box version

# Packaging config in effect
cat release/builder-effective-config.yaml
```

## 10. Troubleshooting

### `MultiX Cloud: Offline (fetch failed)` or “Server unreachable”

- The main process could not reach `MULTIX_API_URL`.
- Confirm the API is running and the URL includes `/api/v1`.
- Use `http://127.0.0.1:5000/api/v1` instead of `localhost`.
- Check firewall/VPN rules.
- Restart the app after changing environment variables.
- This is expected runtime behavior when the backend is down; the IPC layer converts it into a structured offline response.

### Desktop activation fails

- Confirm the user has a valid, unused invite code.
- Check `DESKTOP_MAX_DEVICES` on the server.
- Check that the server clock and desktop clock are reasonable.
- The desktop token TTL is `DESKTOP_TOKEN_TTL` (default `30d`).

### Tor says unavailable / `binary_missing`

- The bundled Tor binary for your platform is missing.
- Add `resources/tor/<platform-arch>/tor` or `tor.exe`.
- Ensure it is executable.
- Make sure `resources/tor/common/geoip` and `geoip6` are present.
- Restart the app after adding resources.
- There is no system `PATH` fallback for Tor in this project.

### Tor stays starting or fails to bootstrap

- Check network access to the Tor network.
- Inspect `app.getPath('userData')/tor/tor-notice.log` and `tor-err.log`.
- A port conflict on 9050 is handled by falling back to a free loopback port.
- Cancel and retry if bootstrap times out.

### Key profile / sing-box says `binary_missing`

- Add the correct binary to `resources/sing-box/<platform-arch>/sing-box` (or `.exe`), or install `sing-box` in `PATH`.
- Verify with `sing-box version`.
- Check that the binary matches the OS and CPU architecture.
- Check the profile URI format: Outline `ss://`, or `vless`/`vmess`/`trojan`.

### Key proxy starts but traffic does not route

- Confirm the selected routing scope. `proxy-platforms` only applies to WhatsApp, Facebook, Messenger, and Instagram.
- Toggle scope to `all` only when intended.
- Check the active profile and whether its server is reachable.
- Validate the key with the provider; secrets are redacted from logs by design.

### Translation does not work

- `MultiX Cloud`: confirm the API is reachable and the desktop session is valid.
- `MultiX Cloud` falls back to Google when the backend fails; check whether fallback is working or the network itself is down.
- `Local Free`: direct Google access is required.
- `Personal Key`: confirm base URL, model, and API key. The key is encrypted via `safeStorage`; re-enter it if the OS keyring changed.
- Only `telegram` and `whatsapp` webviews have translators.
- On non-WhatsApp platforms, the translator requires Pro and the per-account toggle to be ON.
- The local cache can serve an old result after changing language/settings; switch settings or restart the app.

### Token storage warning

If the terminal warns that keyring encryption is unavailable:

- Linux: install/unlock a keyring (`libsecret`, GNOME Keyring/KWallet).
- Windows/macOS: ensure the normal credential store is available.
- Without it, tokens are stored without `safeStorage` encryption. Do not use an unsecured machine.

### Blank window / renderer did not load

- Run `npm run build` and relaunch when loading from `dist/`.
- In dev, confirm `ELECTRON_RENDERER_URL` is being set by `electron-vite`.
- Check the terminal for `did-fail-load`, `render-process-gone`, or Vite errors.
- Open DevTools in dev to inspect renderer errors.

### Linux sandbox or startup issues

- Do not run Electron as root.
- Prefer the installed `.deb` or AppImage over a copied unpacked directory.
- If a hardened environment blocks the sandbox, do not disable it globally without understanding the security impact.
- Ensure the declared Electron runtime libraries are installed.

### Linux/macOS build has wrong or missing icons

- Add `resources/icons/icon.png` and `resources/icons/icon.icns` as needed.
- Rebuild after adding assets.
- `icon.ico` alone is not sufficient for official macOS branding.

### Windows `.msi` is missing

This is expected. The current builder config only has the `nsis` target. Use the produced `.exe`, add an MSI target/tooling, or upload the `.exe` as a Windows release in the MultiX admin panel. The MultiX release API accepts both `msi` and `exe`.

## 11. Security reminders

- Never commit real API keys, proxy credentials, invite codes, or tokens.
- Keep `MULTIX_API_URL` on HTTPS in production.
- Do not enable `nodeIntegration` in the renderer or webviews.
- Do not add arbitrary IPC channels; keep the allowlist explicit.
- Do not log proxy URLs with embedded credentials; use the existing redaction helpers.
- Treat Tor and sing-box binaries as supply-chain artifacts: download from trusted sources and verify checksums.
- Sign Windows/macOS production builds and notarize macOS builds before public distribution.
