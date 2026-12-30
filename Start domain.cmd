@echo off
title domain
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo   domain needs Node.js. Opening its download page: install it, then double-click this again.
  start "" https://nodejs.org/en/download
  pause
  exit /b 1
)
node scripts\start.mjs %*
if errorlevel 1 pause
