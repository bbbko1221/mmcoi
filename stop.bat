@echo off
setlocal EnableExtensions EnableDelayedExpansion
cd /d "%~dp0"

echo Arret du serveur Token Studio sur le port 3000 ...
set "FOUND=0"
for /f "tokens=5" %%p in ('netstat -ano ^| findstr ":3000 " ^| findstr "LISTENING"') do (
  taskkill /PID %%p /F >nul 2>&1
  echo   processus %%p arrete
  set "FOUND=1"
)
if "%FOUND%"=="0" echo   aucun serveur en ecoute sur le port 3000
endlocal & exit /b 0
