@echo off
setlocal enabledelayedexpansion
title CottonKing Backend Server (0.0.0.0:8000)

set "ROOT_DIR=%~dp0"
set "BACKEND_DIR=%ROOT_DIR%backend"

echo.
echo  ============================================================
echo    CottonKing Django REST API - Local Device Dev Launcher
echo  ============================================================
echo.

:: 1. Activate Python virtual environment (backend\venv or backend\.venv)
if exist "%BACKEND_DIR%\venv\Scripts\activate.bat" (
    call "%BACKEND_DIR%\venv\Scripts\activate.bat"
    echo  [OK] Activated virtualenv: backend\venv
) else if exist "%BACKEND_DIR%\.venv\Scripts\activate.bat" (
    call "%BACKEND_DIR%\.venv\Scripts\activate.bat"
    echo  [OK] Activated virtualenv: backend\.venv
) else (
    echo  [WARN] No virtualenv found at backend\venv or backend\.venv. Using system Python.
)

:: 2. Silently configure ADB reverse tunnel if a USB Android phone is attached
where adb >nul 2>&1
if %errorlevel%==0 (
    adb reverse tcp:8000 tcp:8000 >nul 2>&1
    if !errorlevel!==0 (
        echo  [OK] USB ADB reverse active: phone 127.0.0.1:8000 -^> PC :8000
    ) else (
        echo  [INFO] No USB Android device detected ^(ADB reverse skipped^)
    )
)

:: 3. Detect local Wi-Fi / LAN IPv4 address
set "LAN_IP="
for /f "usebackq delims=" %%I in (`powershell -NoProfile -Command "$ips = Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue | Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' -and $_.PrefixOrigin -ne 'WellKnown' }; $wifi = $ips | Where-Object { $_.InterfaceAlias -match 'Wi-Fi|WiFi|Wireless' } | Select-Object -First 1; if ($wifi) { $wifi.IPAddress } elseif ($ips) { ($ips | Select-Object -First 1).IPAddress }"`) do (
    set "LAN_IP=%%I"
)

echo.
echo  ------------------------------------------------------------
if defined LAN_IP (
    echo    Wi-Fi LAN API URL : http://%LAN_IP%:8000/api/v1
) else (
    echo    Wi-Fi LAN API URL : ^(Unable to auto-detect - run ipconfig^)
)
echo    USB ADB API URL   : http://127.0.0.1:8000/api/v1
echo    Android Emulator  : http://10.0.2.2:8000/api/v1
echo    Swagger API Docs  : http://127.0.0.1:8000/api/docs/
echo  ------------------------------------------------------------
echo.

:: 4. Launch Django development server bound to all interfaces
cd /d "%BACKEND_DIR%"
python manage.py runserver 0.0.0.0:8000
endlocal
