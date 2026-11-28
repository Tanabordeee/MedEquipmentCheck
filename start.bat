@echo off
rem Double-click this file to start the program (Windows)
chcp 65001 >nul
title Medical Equipment Check
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\bootstrap.ps1"
if errorlevel 1 (
  echo.
  echo   The program could not start. Read the message above.
  pause
)
