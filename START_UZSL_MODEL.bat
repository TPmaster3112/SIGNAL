@echo off
setlocal
cd /d "%~dp0"

if not exist "uzsl-service\model\best_model.pth" (
  echo UzSL modeli topilmadi. Zip faylni to'liq ochganingizni tekshiring.
  pause
  exit /b 1
)

if not exist ".venv-uzsl\Scripts\python.exe" (
  where py >nul 2>nul
  if errorlevel 1 (
    echo Python 3.11 64-bit o'rnatilmagan. https://www.python.org/downloads/release/python-3119/
    echo O'rnatishda "Add python.exe to PATH" ni belgilang, so'ng qayta urinib ko'ring.
    pause
    exit /b 1
  )
  py -3.11 -m venv .venv-uzsl
  if errorlevel 1 (
    echo Python 3.11 topilmadi. Python 3.11 64-bit ni o'rnating.
    pause
    exit /b 1
  )
  echo UzSL uchun PyTorch va API paketlari o'rnatilmoqda. Birinchi marta bir necha daqiqa olishi mumkin.
  .venv-uzsl\Scripts\python.exe -m pip install --upgrade pip
  if errorlevel 1 goto install_failed
  .venv-uzsl\Scripts\python.exe -m pip install --extra-index-url https://download.pytorch.org/whl/cpu -r uzsl-service\requirements.txt
  if errorlevel 1 goto install_failed
)

echo SIGNAL Uzbek Sign Language modeli ishga tushmoqda: http://127.0.0.1:8000
.venv-uzsl\Scripts\python.exe -m uvicorn backend.main:app --app-dir uzsl-service --host 127.0.0.1 --port 8000
pause
exit /b 0

:install_failed
echo Paketlarni o'rnatish bajarilmadi. Internet aloqasini tekshirib, START_UZSL_MODEL.bat ni qayta ishga tushiring.
pause
exit /b 1
