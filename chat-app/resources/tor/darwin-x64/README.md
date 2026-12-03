# Tor Expert Bundle — macOS (x64)

This directory is intentionally empty apart from this placeholder.

Drop the official **Tor Expert Bundle for macOS (x64)** binaries here before building for `darwin-x64`:

- `tor` (the Tor binary)
- `lyrebird` / `conjure-client` (pluggable transports, if used)

Tor binaries are **not** redistributed in this repository because they are large
and platform-specific. Until a binary is placed here, Tor routing is unavailable
on macOS x64 and the app degrades gracefully (proxy platforms fall back to
direct connections).

See `src/main/services/torManager.js` for the expected path resolution:
`process.resourcesPath/tor/darwin-x64/tor` (packaged) or
`resources/tor/darwin-x64/tor` (development).
