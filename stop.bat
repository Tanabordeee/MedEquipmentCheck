@echo off
rem Stop the program that is running in the background (started by start.bat).
chcp 65001 >nul
title Medical Equipment Check - Stop
cd /d "%~dp0"
set "MEDCHECK_ENTRY=stop.mjs"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\bootstrap.ps1"
echo.
timeout /t 5 >nul
