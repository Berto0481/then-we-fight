#!/bin/bash
if ! command -v cloudflared >/dev/null 2>&1; then
  echo "Installing cloudflared (needs Homebrew from https://brew.sh)..."
  brew install cloudflared || { read -p "Install Homebrew first, then run this again. Press Enter"; exit 1; }
fi
echo "Look below for a line with  https://SOMETHING.trycloudflare.com"
echo "Your friend opens:  https://play.pokemonshowdown.com/~~SOMETHING.trycloudflare.com"
echo "Keep this window open while you play."
cloudflared tunnel --protocol http2 --url http://localhost:8000
