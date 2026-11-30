@echo off
rem Check which internet routes this network allows (Cloudflare / Pinggy / localhost.run).
rem Writes .runtime\netcheck.txt and appends to .runtime\net-log.txt - send both back if start.bat cannot connect phones.
chcp 65001 >nul
title MedEquipmentCheck - Network check
cd /d "%~dp0"
set "MEDCHECK_ENTRY=netcheck.mjs"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\bootstrap.ps1"
echo.
echo Files to send back:
echo   %~dp0.runtime\netcheck.txt
echo   %~dp0.runtime\net-log.txt
echo.
pause
