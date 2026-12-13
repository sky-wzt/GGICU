@echo off
chcp 65001 >nul
cd /d E:\garmin-icu-dashboard
netstat -ano | findstr ":3000 " | findstr "LISTENING" >nul
if errorlevel 1 (
  start "Garmin-ICU Server" /min cmd /c "npm.cmd run start"
  timeout /t 3 /nobreak >nul
)
start "" "http://localhost:3000/dashboard"
