#!/bin/sh
# Double-click on a Mac, or run ./start.command on Linux.
cd "$(dirname "$0")" || exit 1
if ! command -v node >/dev/null 2>&1; then
  echo "domain needs Node.js: install it from https://nodejs.org, then start this again."
  command -v open >/dev/null 2>&1 && open https://nodejs.org/en/download
  exit 1
fi
exec node scripts/start.mjs "$@"
