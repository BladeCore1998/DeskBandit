@echo off
setlocal
cd /d "%~dp0"
if not exist "node_modules\electron\dist\electron.exe" goto setup
if not exist "out\main\index.js" goto setup
if not exist "out\renderer\index.html" goto setup
start "" "node_modules\electron\dist\electron.exe" .
exit /b 0

:setup
echo Run "pnpm install" and "pnpm build" in this folder first.
pause
exit /b 1
