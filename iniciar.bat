@echo off
cd /d "%~dp0"
call npm.cmd install steam-user steam-session globaloffensive qrcode protobufjs
start "" http://127.0.0.1:3000
node contratos-cs2-gui.js
pause
