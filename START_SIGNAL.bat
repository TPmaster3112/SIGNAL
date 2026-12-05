@echo off
setlocal
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js topilmadi. Node.js 18 yoki yangiroq versiyasini o'rnating.
  echo https://nodejs.org/
  pause
  exit /b 1
)

where npm >nul 2>nul
if errorlevel 1 (
  echo npm topilmadi. Node.js o'rnatilishini tekshiring.
  pause
  exit /b 1
)

if not exist "node_modules\vite\bin\vite.js" (
  echo SIGNAL uchun paketlar o'rnatilmoqda...
  call npm install
  if errorlevel 1 (
    echo Paketlarni o'rnatib bo'lmadi.
    pause
    exit /b 1
  )
)

echo SIGNAL ishga tushmoqda. Brauzer ochilishi uchun bir necha soniya kuting.
call npm run dev -- --host 127.0.0.1 --open
pause
