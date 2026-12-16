import { defineConfig, loadEnv } from 'electron-vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';
import { readdirSync } from 'node:fs';

const root = resolve(process.cwd());
const shared = resolve(root, 'src/shared');
const dist = resolve(root, 'dist');

function collectJsFiles(dir, out = [], prefix = '') {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const name = entry.name;
    const full = resolve(dir, name);
    const rel = prefix ? `${prefix}/${name}` : name;
    if (name === 'node_modules') continue;
    if (entry.isDirectory()) {
      collectJsFiles(full, out, rel);
    } else if (name.endsWith('.js')) {
      out.push([rel.replace(/\.js$/, ''), full]);
    }
  }
  return out;
}

const mainInputs = Object.fromEntries(collectJsFiles(resolve(root, 'src/main')));
const preloadInputs = Object.fromEntries(collectJsFiles(resolve(root, 'src/preload')));

export default defineConfig(({ mode }) => {
  // electron-vite exposes MAIN_VITE_* (and VITE_*) to the main process via
  // `import.meta.env`. Loading the env here also picks up `.env` /
  // `.env.<mode>` files so CI/release builds can bake in an API URL without
  // editing source. Runtime MULTIX_API_URL still wins in src/main/config.js.
  const env = loadEnv(mode, root, ['MAIN_VITE_', 'VITE_', 'MULTIX_']);
  const buildTimeApiUrl =
    process.env.MAIN_VITE_API_URL || env.MAIN_VITE_API_URL || process.env.MULTIX_API_URL || '';

  // `MULTIX_BUILD_MODE=development` produces a packaged build that still talks
  // to the local multix-mern backend and reports mode=development. Without it,
  // packaged builds keep the production defaults in src/main/config.js.
  const buildMode = String(process.env.MULTIX_BUILD_MODE || env.MULTIX_BUILD_MODE || '')
    .trim()
    .toLowerCase();
  const isDevBuild = buildMode === 'development';
  const devApiBaseUrl =
    process.env.MULTIX_DEV_API_BASE_URL || env.MULTIX_DEV_API_BASE_URL || '';

  return {
    main: {
      entry: 'src/main/index.js',
      define: {
        'import.meta.env.MAIN_VITE_API_URL': JSON.stringify(buildTimeApiUrl),
        'import.meta.env.MULTIX_BUILD_MODE': JSON.stringify(isDevBuild ? 'development' : ''),
        'import.meta.env.MULTIX_DEV_API_BASE_URL': JSON.stringify(devApiBaseUrl),
      },
      resolve: {
        alias: {
          '@main': resolve(root, 'src/main'),
          '@shared': shared,
        },
      },
      build: {
        outDir: resolve(dist, 'main'),
        rollupOptions: {
          input: mainInputs,
        },
      },
    },
    preload: {
      entry: 'src/preload/index.js',
      resolve: {
        alias: {
          '@preload': resolve(root, 'src/preload'),
          '@shared': shared,
        },
      },
      build: {
        outDir: resolve(dist, 'preload'),
        rollupOptions: {
          input: preloadInputs,
        },
      },
    },
    renderer: {
      root: resolve(root, 'src/renderer'),
      resolve: {
        alias: {
          '@renderer': resolve(root, 'src/renderer/src'),
          '@shared': shared,
        },
      },
      plugins: [react()],
      server: {
        port: 5173,
      },
      build: {
        outDir: resolve(dist, 'renderer'),
      },
    },
  };
});
