@echo off
REM Bot de stickers - arranque en Windows. Todo corre local en tu PC.
cd /d %~dp0
where node >nul 2>nul || (echo Instala Node.js desde https://nodejs.org y vuelve a abrir este archivo. & pause & exit /b 1)
where ffmpeg >nul 2>nul || echo AVISO: falta ffmpeg. Instalalo con: winget install Gyan.FFmpeg
if not exist node_modules (
  echo Instalando dependencias del bot ^(solo la primera vez^)...
  call npm install --omit=dev
)
echo Arrancando bot... (Ctrl+C para detener)
node index.js
pause
