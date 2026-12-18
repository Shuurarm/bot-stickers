'use strict';
// Parser de comandos con prefijo punto (decisión de Jesus, 17-dic-2026).
const USER_COMMANDS = ['menu', 's', 'ss', 'toimg', 'recortar', 's-audio', 'sr', 'sname'];
const OWNER_COMMANDS = ['menu-owner', 'grupos', 'privado', 'limite', 's-links', 'listagrupos',
  'permitir', 'quitar', 'paquete', 'duracion'];
const HEAVY = new Set(['ss', 'recortar']); // + .s/.ss con link

// ".ss completo" -> {cmd:'ss', completo:true, link:null, texto:null, args:[]}
// '.s "hola mundo"' -> texto 'hola mundo'
// ".s https://..." -> link
function parseCommand(text) {
  if (!text || typeof text !== 'string') return null;
  const t = text.trim();
  if (!t.startsWith('.')) return null;
  const m = t.match(/^\.([a-z][a-z0-9-]*)\b([\s\S]*)$/i);
  if (!m) return null;
  const cmd = m[1].toLowerCase();
  if (!USER_COMMANDS.includes(cmd) && !OWNER_COMMANDS.includes(cmd)) return null;
  let rest = (m[2] || '').trim();

  const quoted = [];
  rest = rest.replace(/["“]([^"”]*)["”]/g, (_, q) => { quoted.push(q); return ' '; }).trim();

  const linkMatch = rest.match(/https?:\/\/\S+/i);
  const link = linkMatch ? linkMatch[0] : null;
  if (link) rest = rest.replace(link, ' ').trim();

  const args = rest ? rest.split(/\s+/) : [];
  const completo = !args.some(a => a.toLowerCase() === 'cuadrado'); // sin recortar por defecto (Jesus, 17-dic)
  const cleanArgs = args.filter(a => !['completo','cuadrado'].includes(a.toLowerCase()));

  return {
    cmd,
    owner: OWNER_COMMANDS.includes(cmd),
    completo,
    link,
    texto: quoted.length ? quoted[0] : null,
    quoted,
    args: cleanArgs,
    heavy: HEAVY.has(cmd) || !!link,
  };
}

const MENU = `🤖 *Bot de stickers*
Manda el comando con la foto/video o respondiendo a un mensaje.

*.s* — sticker tal cual, sin recortar
*.s cuadrado* — sticker recortado a cuadrado
*.s "texto"* — sticker con texto abajo
*.s <link>* — sticker desde un link
*.ss* — sticker *con sonido* 🔊
*.ss cuadrado* — con sonido, recortado a cuadrado
*.ss <link>* — con sonido desde un link
*.toimg* — sticker a imagen
*.recortar* — video a cuadrado 1:1
*.s-audio* — poner sonido a un sticker
*.sr* — reaccionar con un sticker
*.sname autor* — cambiar el autor de un sticker`;

const MENU_OWNER = `👑 *Comandos del dueño*
*.grupos on/off* — funcionar en grupos
*.privado on/off* — funcionar en privados
*.limite on/off* — límites anti-spam
*.s-links on/off* — stickers desde links
*.listagrupos* — grupos donde está el bot
*.permitir [número]* — solo grupos permitidos
*.quitar [número]* — quitar grupo permitido
*.paquete "nombre" "autor"* — paquete y autor
*.paquete "nombre" +n* — autor = quien lo hace
*.paquete reset* — paquete por defecto
*.duracion* — ver duraciones
*.duracion <segundos>* — tu duración (5-30)
*.duracion todos on/off* — usuarios como tú`;

module.exports = { parseCommand, USER_COMMANDS, OWNER_COMMANDS, MENU, MENU_OWNER };
