#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")"

if [ ! -d node_modules ]; then
  echo "Installing dependencies..."
  npm install
fi

if [ ! -f server/.env ]; then
  cp server/.env.example server/.env
  echo "Created server/.env from example"
fi

if [ ! -f client/.env ]; then
  cp client/.env.example client/.env
  echo "Created client/.env from example"
fi

echo "Starting dev servers (API :5000, web :5173)..."
npm run dev
