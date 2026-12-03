import { defineConfig } from 'electron-vite';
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

export default defineConfig({
  main: {
    entry: 'src/main/index.js',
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
});
