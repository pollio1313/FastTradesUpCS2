@echo off
cd /d "%~dp0"
where node >nul 2>nul || (echo Falta Node.js 22 o superior: https://nodejs.org & pause & exit /b 1)
rem Instala las bibliotecas la primera vez y cuando una version nueva las cambia
fc /b package-lock.json node_modules\.instalado >nul 2>nul && goto abrir
if exist node_modules\steam-user (call npm.cmd install --no-save) else (call npm.cmd ci)
if errorlevel 1 (echo No pude instalar las bibliotecas. Revisa la conexion y proba de nuevo. & pause & exit /b 1)
copy /y package-lock.json node_modules\.instalado >nul
:abrir
node src/index.js --abrir
pause
