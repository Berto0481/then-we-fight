@echo off
title Share server with friend
where cloudflared >nul 2>nul
if errorlevel 1 (
  echo Installing cloudflared...
  winget install --id Cloudflare.cloudflared -e
  echo If it just installed, close this window and open it again.
  pause
  exit /b
)
echo Look below for a line with  https://SOMETHING.trycloudflare.com
echo Your friend opens:  https://play.pokemonshowdown.com/~~SOMETHING.trycloudflare.com
echo Keep this window open while you play.
cloudflared tunnel --protocol http2 --url http://localhost:8000
pause
