@echo off
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js tapilmadi. https://nodejs.org saytindan qurasdirin.
  pause
  exit /b 1
)
if not exist node_modules\ws (
  echo Ilk defe: lazim olan paket yuklenir...
  call npm install --omit=dev
  if errorlevel 1 (
    echo Paket yuklenmedi. Interneti yoxlayin.
    pause
    exit /b 1
  )
)
start "" http://localhost:8790
node server.js
pause
