@echo off
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js tapilmadi. https://nodejs.org saytindan qurasdirin.
  pause
  exit /b 1
)
start "" http://localhost:8790
node server.js
pause
