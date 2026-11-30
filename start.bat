@echo off
rem Double-click this file to start the program (Windows)
rem It runs in the background: after it says ready you can close this window.
chcp 65001 >nul
title Medical Equipment Check
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\bootstrap.ps1"
if errorlevel 1 (
  echo.
  echo   The program could not start. Read the message above.
  pause
) else if not "%FOREGROUND%"=="1" (
  timeout /t 15 >nul
)
