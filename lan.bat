@echo off
rem Open the app to phones on the same LAN/Wi-Fi - no internet or Cloudflare needed.
rem The QR on the connect page becomes http://<this-pc-ip>:3210
set "WEB_HOST=0.0.0.0"
set "NO_TUNNEL=1"
call "%~dp0start.bat"
