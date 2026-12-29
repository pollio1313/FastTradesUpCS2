@echo off
cd /d "%~dp0"
where node >nul 2>nul || (echo Falta Node.js 22 o superior: https://nodejs.org & pause & exit /b 1)
if not exist node_modules\steam-user call npm.cmd ci
node src/index.js --abrir
pause
