@echo off
setlocal
cd /d "%~dp0"
set "PORT=4876"
set "DB_PATH=%~dp0desktop-match.db"
set "HOST=127.0.0.1"
set "NODE=%ProgramFiles%\nodejs\node.exe"
if not exist "%NODE%" set "NODE=node"
if not exist "server.js" goto missing
if not exist "node_modules\ws\package.json" call npm install --omit=dev
"%NODE%" launch.cjs
if errorlevel 1 pause
exit /b
:missing
echo Open Start-Local.cmd from the original project folder, alongside server.js.
pause


