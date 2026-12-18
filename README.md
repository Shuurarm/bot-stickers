# Bot de stickers con sonido 🔊

Bot de WhatsApp para crear stickers, también **con sonido**. Corre **local en tu
dispositivo** (Termux en Android o Windows): no hay servidor central, tus fotos
y videos no salen de tu teléfono y tu sesión de WhatsApp se guarda solo ahí.

## Instalación en Termux (Android)

1. Instala **Termux** (desde Play Store).
2. Abre Termux y pega estos comandos, uno por uno:

```bash
pkg update -y && pkg install -y git
git clone https://github.com/Shuurarm/bot-stickers.git
cd bot-stickers
bash start.sh
```

La primera vez, `start.sh` instala solo lo que falta (Node, FFmpeg, Python,
yt-dlp e instaloader para los links) y las dependencias del bot.

3. Elige cómo vincular: **1) código de emparejamiento** o **2) QR**.
   - Con código: escribe el número del bot con código de país (solo dígitos,
     ej. `5215512345678`) y mete el código que te muestra en WhatsApp →
     Ajustes → Dispositivos vinculados → Vincular con número de teléfono.
   - Con QR: escanea el código de la pantalla desde Dispositivos vinculados.
4. Al conectar, el bot te pide **tu número personal** (el dueño). Solo ese
   número puede usar los comandos de dueño.
5. Manda `.menu` en un chat para probar. Para detener el bot: `Ctrl+C`.
   Para volver a arrancarlo: `cd bot-stickers && bash start.sh`

## Instalación en Windows

Instala [Node.js](https://nodejs.org) y FFmpeg (`winget install Gyan.FFmpeg`),
descarga el bot y abre `iniciar.bat`. Para stickers desde links instala también
yt-dlp (`winget install yt-dlp.yt-dlp`).

## Comandos

Manda el comando junto con la foto/video, o respondiendo a un mensaje.

| Comando | Qué hace |
| --- | --- |
| `.menu` | Lista de comandos |
| `.s` | Foto/video → sticker cuadrado |
| `.s cuadrado` | Sticker recortado a cuadrado (por defecto sale tal cual, sin recortar) |
| `.s "texto"` | Sticker con texto abajo |
| `.s <link>` | Sticker desde link (TikTok, Facebook, X, YouTube, Instagram, Pinterest) |
| `.s <link> cuadrado` | Desde link, recortado a cuadrado |
| `.ss` | Video → sticker **con sonido** 🔊 |
| `.ss cuadrado` | Con sonido, recortado a cuadrado |
| `.ss <link>` | Con sonido desde un link |
| `.toimg` | Sticker → imagen |
| `.recortar` | Video → cuadrado 1:1 |
| `.s-audio` | Poner/cambiar sonido a un sticker (responde al sticker y luego manda el audio) |
| `.sr` | Reaccionar a un mensaje con un sticker |
| `.sname autor` | Cambiar el autor de un sticker |

### Comandos del dueño

| Comando | Qué hace |
| --- | --- |
| `.menu-owner` | Lista de comandos del dueño |
| `.grupos on/off` | Funcionar o no en grupos |
| `.privado on/off` | Funcionar o no en chats privados |
| `.limite on/off` | Límites anti-spam (viene apagado) |
| `.s-links on/off` | Stickers desde links (viene encendido) |
| `.listagrupos` | Grupos donde está el bot |
| `.permitir [número]` | Solo funcionar en grupos permitidos |
| `.quitar [número]` | Quitar un grupo de permitidos |
| `.paquete "nombre" "autor"` | Paquete y autor de los stickers |
| `.paquete "nombre" +n` | Autor = nombre de quien hace el sticker |
| `.paquete reset` | Paquete por defecto |
| `.duracion` | Ver duraciones de video |
| `.duracion <segundos>` | Tu duración, de 5 a 30 s |
| `.duracion todos on/off` | Usuarios con tu duración o 12 s |

## Actualizaciones

Al arrancar, el bot revisa en GitHub si hay una versión nueva y te pregunta.
Solo se actualiza si aceptas; tu sesión vinculada y tu configuración se quedan
intactas. (El repositorio se configura en `package.json`.)

## Seguridad — léelo

- WhatsApp no permite oficialmente bots en cuentas normales: hay **riesgo de
  que restrinjan o bloqueen el número** del bot, sobre todo si se hace público,
  si mucha gente le manda comandos o si lo reportan. **Usa un número aparte**,
  nunca tu número principal.
- Lo más seguro es usarlo tú solo o en un grupo pequeño. Con `.privado off`
  deja de responder en privados y con `.permitir` lo dejas solo en los grupos
  que elijas. Los límites anti-spam (`.limite on`) ayudan a proteger el número.
- Nunca compartas la carpeta `baileys_auth_info`: con ella alguien podría
  entrar a ese WhatsApp. Para borrar la sesión, detén el bot y borra esa
  carpeta, o cierra la sesión desde WhatsApp → Dispositivos vinculados.
- Tu número de dueño se guarda en `config/owners.json` y tus ajustes en
  `config/settings.json`, solo en tu dispositivo. Para cambiar el dueño, edita
  `config/owners.json` (ej. `["5215512345678"]`) y reinicia el bot.
- El bot solo responde comandos; nunca manda mensajes por su cuenta.
- Descarga el bot solo del repositorio oficial: en Termux ejecutas código en tu
  teléfono, y una copia modificada por un desconocido puede traer cualquier cosa.

## Desarrollo

```bash
npm install
npm test          # pruebas de conversión y comandos (sin WhatsApp)
bash start.sh --dry-run
```

## Que no se cierre en segundo plano

Android cierra apps en segundo plano para ahorrar batería; si cierra Termux, el bot deja de responder. Igual que BotStickers:

- Cuando Termux pregunte "¿Dejar de optimizar el uso de la batería?", toca **Aceptar**. Si ya lo cancelaste: Ajustes → Aplicaciones → Termux → Batería → **Sin restricciones**.
- Deja la pestaña de Termux abierta; no la cierres desde apps recientes.
- En notificaciones debe aparecer Termux con "wake lock held"; si no, toca "Acquire wakelock". El `start.sh` ya lo activa solo.

## Contador anónimo

Al arrancar, el bot manda un ping con un ID aleatorio y su versión para saber cuántas instalaciones hay. No manda números, nombres ni mensajes. Para apagarlo: `"contador": false` en `config/settings.json`.
