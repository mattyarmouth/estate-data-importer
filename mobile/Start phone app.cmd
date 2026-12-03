@echo off
title Data Importer - phone app
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed. Installing it now - Windows may ask you to allow this...
  winget install -e --id OpenJS.NodeJS.LTS --accept-source-agreements --accept-package-agreements
  echo.
  echo Node.js is installed. Close this window and double-click "Start phone app" again.
  pause
  exit /b
)
if not exist node_modules (
  echo Installing the app - this takes a minute or two the first time...
  call npm install
  if errorlevel 1 ( echo. & echo The install failed. Take a screenshot of this window for Claude. & pause & exit /b 1 )
)
echo.
echo  1. Open Expo Go on your phone (same Wi-Fi as this PC).
echo  2. Scan the QR code below: iPhone - use the Camera app. Android - use "Scan QR code" in Expo Go.
echo  3. If Windows Firewall asks about Node.js, tick Private networks and click Allow.
echo  If the phone cannot connect, close this window and double-click "Start phone app (any network)".
echo.
call npx expo start
pause
