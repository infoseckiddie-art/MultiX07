# MultiX Linux `.deb` Build Guide (Verified Workflow)

This is the exact, reproducible workflow used to build and verify the MultiX
desktop client `.deb` for **development testing** on Linux x64.

All commands below run from the repository root (`MultiX07`) unless stated
otherwise. The app lives in `chat-app/`.

---

## 1. Prerequisites

### Node.js / npm

Verified with:

```text
Node.js v22.22.1
npm 9.2.0
```

Use Node.js 20 LTS or 22 LTS and npm 9 or newer (npm 10 recommended).

### Linux packaging tools

`electron-builder` needs the standard Debian packaging tools. On Ubuntu/Debian:

```bash
sudo apt update
sudo apt install -y dpkg dpkg-deb fakeroot
```

`deb` runtime dependencies are generated automatically; the built package
declares:

```text
libgtk-3-0, libnotify4, libnss3, libxss1, libxtst6, xdg-utils,
libatspi2.0-0, libuuid1, libsecret-1-0
```

### Project dependencies

```bash
cd chat-app
npm install
```

`postinstall` runs `electron-builder install-app-deps` to rebuild native
dependencies against the installed Electron version.

The first packaging run also downloads the Electron runtime into the
electron-builder cache. An internet connection is required unless the cache is
already populated.

---

## 2. Development-mode vs. Production `.deb`

The backend URL is resolved in `src/main/config.js` with this priority:

1. `MULTIX_API_URL` (runtime environment, highest priority)
2. `API_BASE_URL` (runtime compatibility alias)
3. `MAIN_VITE_API_URL` (build-time value injected by `electron.vite.config.mjs`)
4. Environment/build-mode-aware default:
   - Development-mode `.deb`: `http://localhost:5000/api/v1`
   - Packaged production: `https://multix07.com/api/v1`

The build mode is a compile-time flag injected by `electron.vite.config.mjs`:

- `MULTIX_BUILD_MODE=development` makes a packaged app report
  `mode=development` and default to the local `multix-mern` API
  (`http://localhost:5000/api/v1`, the same URL `npm run dev` uses).
- Without `MULTIX_BUILD_MODE=development`, packaged builds stay production:
  `mode=production` and `https://multix07.com/api/v1`. This prevents a normal
  release from accidentally pointing at `localhost`.
- `MULTIX_DEV_API_BASE_URL` optionally replaces the local default for a
  development-mode build (useful for `127.0.0.1` or a different port).
- Runtime `MULTIX_API_URL` / `API_BASE_URL` still wins, so an installed build
  can be retargeted without rebuilding.

### Development-mode `.deb` (local backend)

```bash
npm run dist:deb:dev
```

`dist:deb:dev` (and the legacy `dist:deb:local` alias) runs:

```json
"dist:deb:dev": "MULTIX_BUILD_MODE=development npm run build && electron-builder --linux deb --x64 -c.compression=normal"
```

Equivalent explicit commands:

```bash
MULTIX_BUILD_MODE=development npm run build
npx electron-builder --linux deb --x64 -c.compression=normal
```

To use `127.0.0.1` instead of `localhost` (IPv4-only backends), add:

```bash
MULTIX_BUILD_MODE=development \
MULTIX_DEV_API_BASE_URL=http://127.0.0.1:5000/api/v1 \
npm run build
```

Confirm the development mode was baked into the bundle:

```bash
grep -n 'BUILD_MODE = String\|DEFAULT_DEV_API_URL =\|DEFAULT_PROD_API_URL =' dist/main/config.js
# Development-mode build:
#   const BUILD_MODE = String("development").trim().toLowerCase();
#   const DEFAULT_DEV_API_URL = "http://localhost:5000/api/v1";
```

### Production `.deb`

No build-mode flag is used; the packaged app falls back to the production
default:

```bash
npm run dist:deb:prod
```

This uses maximum compression and the `xz` deb compressor:

```json
"dist:deb:prod": "npm run build && electron-builder --linux deb --x64 -c.compression=maximum -c.deb.compression=xz"
```

Equivalent explicit commands:

```bash
npm run build
npx electron-builder --linux deb --x64 -c.compression=maximum -c.deb.compression=xz
```

After a production build, the bundle contains:

```text
const BUILD_MODE = String("").trim().toLowerCase();
const DEFAULT_PROD_API_URL = "https://multix07.com/api/v1";
```

### Runtime override (optional)

```bash
MULTIX_API_URL=http://127.0.0.1:5000/api/v1 /opt/MultiX/multix07 --no-sandbox
```

No production source file is overwritten when using these environment
variables or dedicated scripts.

---

## 3. Step-by-Step Build Commands

### A. Clean previous output

```bash
cd chat-app
rm -rf out dist release
```

- `dist/` is the electron-vite build output.
- `release/` is the electron-builder output.
- `out/` is only removed if it exists.

### B. Install dependencies (first run or after dependency changes)

```bash
npm install
```

### C. Development-mode `.deb` (normal compression)

```bash
npm run dist:deb:dev
```

Equivalent explicit commands:

```bash
MULTIX_BUILD_MODE=development npm run build
npx electron-builder --linux deb --x64 -c.compression=normal
```

### D. Smaller production `.deb` (`xz` maximum compression)

```bash
npm run dist:deb:prod
```

Equivalent explicit commands:

```bash
npm run build
npx electron-builder --linux deb --x64 -c.compression=maximum -c.deb.compression=xz
```

Expected successful output ends with a line similar to:

```text
• building        target=deb arch=x64 file=release/multix07_2.0.1_amd64.deb
```

---

## 4. Output Verification

The generated file from the verified run:

```text
chat-app/release/multix07_2.0.1_amd64.deb
```

Actual size from this run:

```text
104,605,524 bytes  (ls -lh: 100M)
```

Verify the artifact and its metadata:

```bash
ls -lh release/multix07_2.0.1_amd64.deb
stat -c '%n %s bytes' release/multix07_2.0.1_amd64.deb
dpkg -I release/multix07_2.0.1_amd64.deb
```

Verified metadata from this run:

```text
Package: multix07
Version: 2.0.1
Architecture: amd64
Maintainer: MultiX <support@multix.app>
Depends: libgtk-3-0, libnotify4, libnss3, libxss1, libxtst6, xdg-utils,
         libatspi2.0-0, libuuid1, libsecret-1-0
Recommends: libappindicator3-1
Homepage: https://github.com/infoseckiddie-art/MultiX07
Description: MultiX Account Management System
```

Inspect the file list and desktop entry if needed:

```bash
dpkg-deb -c release/multix07_2.0.1_amd64.deb | less
dpkg-deb -x release/multix07_2.0.1_amd64.deb /tmp/multix-deb
cat /tmp/multix-deb/usr/share/applications/multix07.desktop
```

Verified install layout:

```text
/opt/MultiX/multix07                                  # main executable
/usr/share/applications/multix07.desktop              # desktop entry
/usr/share/icons/hicolor/512x512/apps/multix07.png    # icon
```

### Keeping the `.deb` lightweight

Large on-demand engine binaries (`tor`, `sing-box`, `multix-vpn-engine`) are
**not** bundled. They are resolved at runtime by:

- `tor`: system `tor` on `PATH`, or `MULTIX_TOR_BINARY` override.
- `sing-box`: downloaded on demand, or `MULTIX_SINGBOX_URL` override.
- `multix-vpn-engine`: downloaded per-user into the app data directory.

The builder config intentionally excludes `resources/tor` and
`resources/sing-box` from both `files` and `extraResources`. Only
`resources/icons` is packaged. Verify with:

```bash
du -sh release/linux-unpacked/resources/*
```

---

## 5. Local Installation, Debugging, and Uninstall

### Install the `.deb`

Do not install automatically during CI/build. Install manually on the test
machine when ready:

```bash
cd chat-app
sudo apt install -y ./release/multix07_2.0.1_amd64.deb
```

If apt reports a dependency problem:

```bash
sudo apt --fix-broken install -y
```

### Launch from Terminal to see Main Process logs

The package does not install a `/usr/bin` wrapper, so launch the executable
directly:

```bash
/opt/MultiX/multix07 --no-sandbox
```

`--no-sandbox` is the workaround for Ubuntu AppArmor / user-namespace
restrictions that can prevent Electron from starting:

```text
The SUID sandbox helper binary was found, but is not configured correctly
```

The dev build prints its API URL at startup:

```text
[MultiX config] mode=development API_BASE_URL=http://localhost:5000/api/v1
```

To test an installed build against another backend without rebuilding:

```bash
MULTIX_API_URL=http://127.0.0.1:5000/api/v1 /opt/MultiX/multix07 --no-sandbox
```

Useful log filters:

```bash
/opt/MultiX/multix07 --no-sandbox 2>&1 | tee /tmp/multix-app.log
/opt/MultiX/multix07 --no-sandbox 2>&1 | grep -i "MultiX config\|error\|network"
```

### Uninstall cleanly

```bash
sudo apt remove -y multix07
```

To also remove package-managed configuration (normally there is none):

```bash
sudo apt purge -y multix07
```

### Clear local test data and cached engines

Electron user data is stored under `~/.config/MultiX` for this app. Remove it
when testing a fresh install, activation flow, or engine download:

```bash
rm -rf ~/.config/MultiX
rm -rf ~/.cache/MultiX
```

This clears:

- `~/.config/MultiX/bin/` – downloaded `multix-vpn-engine` and `sing-box`
- `~/.config/MultiX/multix-vpn/` – generated VPN credentials/configuration
- `~/.config/MultiX/tor/` – Tor data and generated `torrc`
- Electron session partitions, local preferences, and cached account data

Some environments may also create `~/.config/multix07`; remove it too if it
exists:

```bash
rm -rf ~/.config/multix07
```

---

## 6. Common Build / Install Troubleshooting

### Missing Linux metadata

`electron-builder` requires `description`, `author`/`maintainer`, `homepage`,
and a valid Linux icon. The current config sets:

- `author`: `MultiX <support@multix.app>`
- `homepage`: the GitHub repository URL
- `linux.maintainer`: `MultiX <support@multix.app>`
- `linux.synopsis`: `MultiX Account Management System`
- `linux.icon`: `resources/icons/icon.png`

If `resources/icons/icon.png` is missing, either restore it or regenerate a
512×512 PNG from the brand logo:

```bash
cd chat-app
python3 - <<'PY'
from PIL import Image
Image.open('resources/icons/mx_logo.png').convert('RGBA').resize((512, 512), Image.LANCZOS).save('resources/icons/icon.png', 'PNG', optimize=True)
PY
```

### `.deb` is unexpectedly large

Check what was packaged:

```bash
du -sh release/linux-unpacked/resources/*
```

If `tor` or `sing-box` appears, remove them from both `files` and
`extraResources` in `package.json`, then clean and rebuild. The application
still works because Tor falls back to the system binary and sing-box / the
MultiX VPN engine are downloaded on demand.

The Electron runtime itself is roughly 100 MB uncompressed/compressed, so the
base `.deb` will always be around 100 MB even with engines excluded.

### Sandbox / AppArmor launch failure

Symptom:

```text
The SUID sandbox helper binary was found, but is not configured correctly
```

Fix for local testing:

```bash
/opt/MultiX/multix07 --no-sandbox
```

### Backend connection errors

1. Confirm the backend is running and reachable over IPv4:

   ```bash
   curl -i http://127.0.0.1:5000/api/v1/desktop/me
   ```

2. Confirm the development build mode and URL were baked into the build:

   ```bash
   grep -n 'BUILD_MODE = String\|DEFAULT_DEV_API_URL\|DEFAULT_PROD_API_URL' dist/main/config.js
   ```

3. Confirm the running app prints the expected URL in its startup log.

4. To override without rebuilding:

   ```bash
   MULTIX_API_URL=http://127.0.0.1:5000/api/v1 /opt/MultiX/multix07 --no-sandbox
   ```

5. If `localhost` resolves to IPv6 `::1` but the backend only listens on IPv4,
   rebuild with `MULTIX_DEV_API_BASE_URL=http://127.0.0.1:5000/api/v1` or use
   the runtime `MULTIX_API_URL` override.

### `dpkg` dependency errors during install

```bash
sudo apt --fix-broken install -y
sudo apt install -y ./release/multix07_2.0.1_amd64.deb
```

### Electron download failures during packaging

`electron-builder` downloads the Electron runtime on the first run. Ensure
network access, or pre-populate the electron-builder cache and retry:

```bash
rm -rf out dist release
npm run dist:deb:dev
```

### Non-fatal builder warnings

Warnings such as duplicate dependency references are emitted by
`electron-builder`/npm and do not prevent the `.deb` from building. Treat any
line containing `error` or a non-zero exit code as a failure and fix it before
installing.

---

## 7. Verified Result Summary

Development-mode artifacts in `chat-app/release/update-test/`:

- `multix07_2.0.0_dev_amd64.deb`
  - Size: `104,606,028` bytes (`100M` with `ls -lh`)
  - Version: `2.0.0`
- `multix07_2.0.1_amd64.deb`
  - Size: `104,605,524` bytes (`100M` with `ls -lh`)
  - Version: `2.0.1`

Both packages:

- Build mode: `development` (`MULTIX_BUILD_MODE=development`)
- Package name: `multix07`
- Architecture: `amd64`
- Baked development API URL: `http://localhost:5000/api/v1`
- Install path: `/opt/MultiX`
- Executable: `/opt/MultiX/multix07`
- Desktop entry: `/usr/share/applications/multix07.desktop`
- Tor / sing-box engine binaries: excluded from the package; resolved or
  downloaded on demand
