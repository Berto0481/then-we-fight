#!/bin/bash
cd "$(dirname "$0")"
if ! command -v node >/dev/null 2>&1; then
  echo "Node.js is not installed. Get the LTS version from https://nodejs.org then run this again."
  open https://nodejs.org; read -p "Press Enter to close"; exit 1
fi
(sleep 2; open "http://localhost:8080") &
node server.js
