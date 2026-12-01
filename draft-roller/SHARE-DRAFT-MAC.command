#!/bin/bash
if ! command -v cloudflared >/dev/null 2>&1; then
  brew install cloudflared || { read -p "Install Homebrew from https://brew.sh first, then run this again. Press Enter"; exit 1; }
fi
echo "Look below for a line with  https://SOMETHING.trycloudflare.com"
echo "Send that exact address to your friend - they open it directly."
cloudflared tunnel --protocol http2 --url http://localhost:8080
