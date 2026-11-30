@echo off
setlocal enabledelayedexpansion
rem Debug helper for MedEquipmentCheck.
rem Use this INSTEAD of start.bat: the window never closes by itself
rem and the environment check is saved to .runtime\debug-log.txt
chcp 65001 >nul
title MedEquipmentCheck - Debug
cd /d "%~dp0"
rem Debug shows the full output in this window, so run in the foreground
set "FOREGROUND=1"
if not exist ".runtime" mkdir ".runtime"

echo ===== [1/2] Checking the folder, please wait... =====
> "%~dp0.runtime\debug-log.txt" (
  echo Date: %date% %time%
  echo Folder: %cd%
  echo.
  echo Windows version:
  ver
  echo.
  echo Files:
  if exist ".runtime\node\node.exe" (echo FOUND .runtime\node\node.exe) else (echo MISSING .runtime\node\node.exe)
  if exist "web\node_modules\next" (echo FOUND web\node_modules\next) else (echo MISSING web\node_modules\next)
  if exist "server\node_modules\express" (echo FOUND server\node_modules\express) else (echo MISSING server\node_modules\express)
  if exist "web\.next\BUILD_ID" (echo FOUND web\.next\BUILD_ID) else (echo MISSING web\.next\BUILD_ID)
  echo.
  echo Last saved state:
  if exist ".runtime\state.json" type ".runtime\state.json"
  if exist ".runtime\connection.json" type ".runtime\connection.json"
  echo.
  echo Related processes:
  tasklist | findstr /i "node.exe cloudflared.exe ssh.exe"
  echo.
  echo Ports 4310 / 3210 / 3299:
  netstat -ano | findstr ":4310 :3210 :3299"
)
type "%~dp0.runtime\debug-log.txt"

echo.
echo ===== [2/2] Starting the program with full output =====
echo First run needs internet and may take several minutes.
echo DO NOT close this window - it will wait for you at the end.
echo.
powershell -NoProfile -ExecutionPolicy Bypass -Command "Start-Transcript -Path '%~dp0.runtime\debug-run.txt' -Force; Write-Host '=== bootstrap.ps1 / start.mjs output below ==='; & '.\scripts\bootstrap.ps1'; Stop-Transcript"
set "EXITCODE=!errorlevel!"
echo.
echo ===== Program exited with code !EXITCODE! =====
echo 0 = ended normally  /  1 or other = error, read the message above.
echo.
echo Log files to send back:
echo   %~dp0.runtime\debug-log.txt   (environment check)
echo   %~dp0.runtime\debug-run.txt   (program run output)
echo   %~dp0.runtime\net-log.txt     (tunnel attempts: Cloudflare / Pinggy / localhost.run)
echo.
pause
