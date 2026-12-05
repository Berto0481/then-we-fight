@echo off
title Share And Then We Fight with friend
where cloudflared >nul 2>nul
if errorlevel 1 (
  echo Installing cloudflared...
  winget install --id Cloudflare.cloudflared -e
  echo If it just installed, close this window and open it again.
  pause
  exit /b
)
echo Look below for a line with  https://SOMETHING.trycloudflare.com
echo Send that exact address to your friend - they open it directly.
echo Keep this window open while you draft.
cloudflared tunnel --protocol http2 --url http://localhost:8080
pause
