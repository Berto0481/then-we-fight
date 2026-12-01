@echo off
title Fusion Showdown
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed. Get the LTS version from https://nodejs.org
  start https://nodejs.org
  pause
  exit /b
)
node start.js
pause
