#!/data/data/com.termux/files/usr/bin/bash
# Bot de stickers — arranque en Termux (Android) y Linux.
# Instala lo que falte y arranca el bot. Todo corre local en tu teléfono.
set -e
cd "$(dirname "$0")"

if [ -d /data/data/com.termux ] || command -v pkg >/dev/null 2>&1; then
  echo "📦 Revisando dependencias de Termux…"
  command -v node   >/dev/null 2>&1 || pkg install -y nodejs
  command -v ffmpeg >/dev/null 2>&1 || pkg install -y ffmpeg
  command -v python >/dev/null 2>&1 || pkg install -y python
  command -v yt-dlp >/dev/null 2>&1 || pip install -q "yt-dlp[default,curl-cffi]" || pip install -q yt-dlp || true
  command -v instaloader >/dev/null 2>&1 || pip install -q instaloader || true
fi

if [ ! -d node_modules ]; then
  echo "📦 Instalando dependencias del bot (solo la primera vez)…"
  npm install --omit=dev
fi

if [ "$1" = "--dry-run" ]; then
  echo "✅ Dry-run: dependencias listas. Node $(node -v), ffmpeg $(ffmpeg -version | head -1)"
  node -e "require('./lib/commands'); require('./lib/handler'); console.log('✅ Código carga sin errores')"
  exit 0
fi

echo "🤖 Arrancando bot… (Ctrl+C para detener)"
# Que Android no cierre el bot en segundo plano (igual que BotStickers)
command -v termux-wake-lock >/dev/null 2>&1 && termux-wake-lock || true
command -v termux-wake-lock >/dev/null 2>&1 && echo "🔋 Para que no se cierre al salir de Termux: si Android pregunta por la batería, toca Aceptar (o Ajustes → Aplicaciones → Termux → Batería → Sin restricciones) y deja la pestaña abierta."
exec node index.js
