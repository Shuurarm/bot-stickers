'use strict';
// Bot de stickers para WhatsApp. Corre local: Termux (Android) o Windows.
// Se conecta como dispositivo vinculado; nunca manda mensajes por su cuenta.
const fs = require('fs');
const path = require('path');
const readline = require('readline');
const pino = require('pino');
const { Settings } = require('./lib/settings');
const { Limits } = require('./lib/limits');
const { createHandler } = require('./lib/handler');
const { checkUpdate } = require('./lib/update');
const { pingCounter } = require('./lib/counter');
const pkg = require('./package.json');

const settings = new Settings();
const limits = new Limits();

function ask(question) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise(r => rl.question(question, a => { rl.close(); r(a.trim()); }));
}

function textOf(message) {
  if (!message) return '';
  return message.conversation ||
    (message.extendedTextMessage && message.extendedTextMessage.text) ||
    (message.imageMessage && message.imageMessage.caption) ||
    (message.videoMessage && message.videoMessage.caption) || '';
}
function mediaOf(message) {
  if (!message) return null;
  for (const [key, type] of [['imageMessage', 'image'], ['videoMessage', 'video'],
    ['stickerMessage', 'sticker'], ['audioMessage', 'audio']]) {
    if (message[key]) return { key, type, node: message[key] };
  }
  return null;
}

async function start() {
  await checkUpdate(pkg);
  pingCounter();
  const {
    default: makeWASocket, useMultiFileAuthState, DisconnectReason,
    downloadMediaMessage, fetchLatestBaileysVersion, Browsers,
  } = require('@whiskeysockets/baileys');

  const { state, saveCreds } = await useMultiFileAuthState(path.join(__dirname, 'baileys_auth_info'));
  const { version } = await fetchLatestBaileysVersion().catch(() => ({ version: undefined }));
  const sock = makeWASocket({
    auth: state, version, logger: pino({ level: 'silent' }),
    browser: Browsers.ubuntu('Chrome'), markOnlineOnConnect: false,
  });
  sock.ev.on('creds.update', saveCreds);

  if (!sock.authState.creds.registered) {
    const mode = await ask('Vincular con: 1) código de emparejamiento  2) QR\nElige 1 o 2: ');
    if (mode !== '2') {
      const number = (await ask('Número del bot con código de país (solo dígitos, ej. 5215512345678): '))
        .replace(/\D/g, '');
      // Esperar a que el socket abra (primer QR) antes de pedir el código;
      // si se pide antes, WhatsApp cierra con Connection Closed.
      await new Promise(resolve => {
        const to = setTimeout(resolve, 20000);
        sock.ev.on('connection.update', ({ qr, connection }) => {
          if (qr || connection === 'open') { clearTimeout(to); resolve(); }
        });
      });
      let code;
      for (let i = 0; i < 3 && !code; i++) {
        try { code = await sock.requestPairingCode(number); }
        catch { await new Promise(r => setTimeout(r, 3000)); }
      }
      if (!code) throw new Error('No se pudo generar el código de emparejamiento');
      console.log(`\n📲 En WhatsApp: Ajustes → Dispositivos vinculados → Vincular con número de teléfono`);
      console.log(`   Código: ${code}\n`);
    } else {
      console.log('Escanea el QR con WhatsApp → Dispositivos vinculados → Vincular un dispositivo');
    }
  }

  const handler = createHandler({
    sock, settings, limits,
    downloadMedia: async (msg) => {
      const target = mediaOf(msg.raw.message) ? msg.raw : msg.quotedRaw;
      if (!target) return null;
      return downloadMediaMessage(target, 'buffer', {}, { logger: pino({ level: 'silent' }) });
    },
    listGroups: async () => {
      const groups = await sock.groupFetchAllParticipating();
      return Object.values(groups).map(g => ({ id: g.id, subject: g.subject }));
    },
  });

  sock.ev.on('connection.update', async ({ connection, lastDisconnect, qr }) => {
    if (qr) require('qrcode-terminal').generate(qr, { small: true });
    if (connection === 'open') {
      console.log('✅ Bot conectado. Manda .menu en un chat para probar.');
      if (!settings.owners.length) {
        const owner = (await ask('Número del dueño (tu número personal, con código de país): '))
          .replace(/\D/g, '');
        if (owner) { settings.owners = [owner]; settings.saveOwners(); console.log('👑 Dueño guardado.'); }
      }
    }
    if (connection === 'close') {
      const code = lastDisconnect && lastDisconnect.error &&
        lastDisconnect.error.output && lastDisconnect.error.output.statusCode;
      if (code === DisconnectReason.loggedOut) {
        console.log('Sesión cerrada desde WhatsApp. Borra baileys_auth_info y vuelve a vincular.');
        process.exit(1);
      }
      console.log('Conexión cerrada, reconectando…');
      setTimeout(start, 3000);
    }
  });

  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    if (type !== 'notify') return;
    for (const raw of messages) {
      try {
        if (!raw.message || raw.key.remoteJid === 'status@broadcast') continue;
        const chatId = raw.key.remoteJid;
        const senderId = raw.key.participant || raw.key.remoteJid;
        const ctx = raw.message.extendedTextMessage &&
          raw.message.extendedTextMessage.contextInfo;
        const quotedRaw = ctx && ctx.quotedMessage
          ? { key: { remoteJid: chatId, id: ctx.stanzaId, participant: ctx.participant },
              message: ctx.quotedMessage }
          : null;
        const media = mediaOf(raw.message) || (quotedRaw && mediaOf(quotedRaw.message));
        await handler.handle({
          chatId, senderId,
          senderNumber: String(senderId).split('@')[0].split(':')[0],
          senderName: raw.pushName || '',
          text: textOf(raw.message),
          mediaType: media ? media.type : null,
          raw, quotedRaw,
        });
      } catch (e) { console.error('Error procesando mensaje:', e.message); }
    }
  });
}

if (require.main === module) start().catch(e => { console.error(e); process.exit(1); });
module.exports = { textOf, mediaOf };
