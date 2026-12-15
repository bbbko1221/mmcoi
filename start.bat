@echo off
setlocal EnableExtensions EnableDelayedExpansion
cd /d "%~dp0"

set "NODE_HOME=%LOCALAPPDATA%\Programs\nodejs-26.14.0"
set "PATH=%NODE_HOME%;%PATH%"

echo.
echo ============================================================
echo  Token Studio - outil personnel local
echo ============================================================
echo.

where node >nul 2>&1
if errorlevel 1 (
  echo [ERREUR] Node.js introuvable.
  echo Attendu : %NODE_HOME%\node.exe
  exit /b 1
)
for /f "tokens=*" %%v in ('node -v 2^>nul') do set "NODE_VERSION=%%v"
echo [OK] Node.js : %NODE_VERSION%

if not exist "%NODE_HOME%\node.exe" (
  echo [AVERTISSEMENT] Le runtime local attendu est absent : %NODE_HOME%
  echo Le Node du systeme sera utilise s'il est compatible.
)

if not exist ".env.local" (
  echo [INFO] .env.local absent : copie de .env.example ...
  copy /y ".env.example" ".env.local" >nul
  echo [STOP] Renseignez vos valeurs dans .env.local puis relancez ce script.
  exit /b 1
)
echo [OK] .env.local present (secrets non affiches)

if not exist "node_modules" (
  echo [INFO] Installation des dependances ...
  call npm install --no-audit --no-fund
  if errorlevel 1 (
    echo [ERREUR] npm install a echoue.
    exit /b 1
  )
) else (
  echo [OK] node_modules present
)

netstat -ano | findstr ":3000 " | findstr "LISTENING" >nul
if not errorlevel 1 (
  echo [ERREUR] Le port 3000 est deja occupe.
  echo Lancez stop.bat pour arreter l'instance precedente.
  exit /b 1
)
echo [OK] Port 3000 libre

echo [INFO] Verification TypeScript ...
call npm run typecheck
if errorlevel 1 (
  echo [ERREUR] typecheck a echoue.
  exit /b 1
)
echo [OK] TypeScript

if /i not "%SKIP_BUILD%"=="1" (
  echo [INFO] Build de production ...
  call npm run build
  if errorlevel 1 (
    echo [ERREUR] Build a echoue.
    exit /b 1
  )
  echo [OK] Build
) else (
  echo [INFO] Build ignore ^(SKIP_BUILD=1^)
)

if /i "%~1"=="check" (
  echo.
  echo [OK] MODE CHECK : tous les controles passent. Serveur non demarre.
  exit /b 0
)

echo.
echo [INFO] Demarrage du serveur sur http://127.0.0.1:3000
echo [INFO] 4 outils : / , /create-token , /x-feed , /create-liquidity-pool
echo.

start "" /min cmd /c "ping -n 6 127.0.0.1 >nul & start "" http://127.0.0.1:3000/create-token"

call npm run start
set "EXIT_CODE=%ERRORLEVEL%"

echo.
if not "%EXIT_CODE%"=="0" (
  echo [ERREUR] Le serveur s'est arrete avec le code %EXIT_CODE%.
) else (
  echo [OK] Serveur arrete proprement.
)
endlocal & exit /b %EXIT_CODE%
