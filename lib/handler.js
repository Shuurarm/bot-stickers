'use strict';
// Despacho de comandos. Recibe un "sock" tipo Baileys y una función para
// descargar media, para poder probarlo sin WhatsApp real.
const fs = require('fs');
const path = require('path');
const os = require('os');
const { parseCommand, MENU, MENU_OWNER } = require('./commands');
const sticker = require('./sticker');
const { injectExifBuffer } = require('./exif');
const { downloadLink } = require('./download');

const STICKER_CMDS = new Set(['s', 'ss', 's-audio', 's-name']);

function createHandler({ sock, settings, limits, downloadMedia, listGroups }) {
  const pendingAudio = new Map(); // userId -> {webp, chatId, at} para .s-audio
  const pendingReaction = new Map(); // userId -> {sticker, at} para .sr

  async function react(msg, emoji) {
    if (!msg.raw || !msg.raw.key) return;
    try { await sock.sendMessage(msg.chatId, { react: { text: emoji, key: msg.raw.key } }); }
    catch { /* la reacción es decorativa */ }
  }
  async function sendText(chatId, text, quoted) {
    await limits.throttleSend(false);
    return sock.sendMessage(chatId, { text }, quoted ? { quoted } : {});
  }
  async function sendSticker(chatId, webp, opus, quoted) {
    await limits.throttleSend(true);
    const content = opus
      ? { sticker: webp, sound: opus, width: 512, height: 512 }
      : { sticker: webp };
    return sock.sendMessage(chatId, content, quoted ? { quoted } : {});
  }

  // msg: {chatId, senderId, senderNumber, senderName, text, mediaType, quotedMediaType,
  //       quotedText, raw}
  async function handle(msg) {
    const isGroup = msg.chatId.endsWith('@g.us');
    const isOwner = settings.isOwner(msg.senderNumber);
    const parsed = parseCommand(msg.text || '');

    // Flujos de dos pasos (.s-audio / .sr) cuando llega el segundo mensaje sin comando
    if (!parsed) {
      if (msg.mediaType === 'audio' && pendingAudio.has(msg.senderId)) {
        const p = pendingAudio.get(msg.senderId); pendingAudio.delete(msg.senderId);
        const audioBuf = await downloadMedia(msg);
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bot-stickers-'));
        try {
          const f = path.join(dir, 'audio'); fs.writeFileSync(f, audioBuf);
          const { webp, opus } = await sticker.addSoundToSticker(p.webp, f,
            { duration: settings.durationFor(isOwner), pack: settings.packFor(msg.senderName) });
          await sendSticker(msg.chatId, webp, opus, msg.raw);
        } finally { fs.rmSync(dir, { recursive: true, force: true }); }
        return true;
      }
      if (pendingReaction.has(msg.senderId) && msg.raw) {
        const p = pendingReaction.get(msg.senderId); pendingReaction.delete(msg.senderId);
        await limits.throttleSend(true);
        await sock.sendMessage(msg.chatId, { sticker: p.sticker }, { quoted: msg.raw });
        return true;
      }
      return false;
    }

    if (parsed.owner && !isOwner) return false; // al que no es dueño ni se le contesta
    if (!isOwner) {
      if (isGroup && !settings.data.grupos) return false;
      if (!isGroup && !settings.data.privado) return false;
      if (isGroup && settings.data.gruposPermitidos.length &&
          !settings.data.gruposPermitidos.includes(msg.chatId)) return false;
    }

    const isSticker = STICKER_CMDS.has(parsed.cmd);
    const check = limits.check({
      userId: msg.senderId, groupId: isGroup ? msg.chatId : null,
      heavy: parsed.heavy, isSticker, limiteOn: settings.data.limite, isOwner,
    });
    if (!check.ok) {
      if (check.warn) await sendText(msg.chatId, `⏳ ${check.reason} (en ~${check.retrySec}s)`, msg.raw);
      return true;
    }
    if (check.waitMs > 0) await new Promise(r => setTimeout(r, check.waitMs));
    limits.record({
      userId: msg.senderId, groupId: isGroup ? msg.chatId : null,
      heavy: parsed.heavy, isSticker, isOwner,
    });

    const dur = settings.durationFor(isOwner);
    const pack = settings.packFor(msg.senderName);
    const tmpFiles = [];
    async function mediaFile() {
      // Media adjunta al comando o citada (respondida)
      const buf = await downloadMedia(msg);
      if (!buf) return null;
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bot-stickers-'));
      const f = path.join(dir, 'media');
      fs.writeFileSync(f, buf);
      tmpFiles.push(dir);
      return f;
    }

    await react(msg, '⏳');
    try {
      switch (parsed.cmd) {
        case 'menu': await sendText(msg.chatId, MENU, msg.raw); break;
        case 'menu-owner': await sendText(msg.chatId, MENU_OWNER, msg.raw); break;

        case 's': case 'ss': {
          let file = null;
          if (parsed.link) {
            if (!settings.data.links && !isOwner) {
              await sendText(msg.chatId, 'Los stickers desde links están apagados.', msg.raw); break;
            }
            const dl = await downloadLink(parsed.link);
            file = dl.file; tmpFiles.push(dl.dir);
          } else {
            file = await mediaFile();
          }
          if (!file) {
            await sendText(msg.chatId,
              `Mándame una foto o video con *${parsed.cmd === 'ss' ? '.ss' : '.s'}*, o responde a uno con el comando.`, msg.raw);
            break;
          }
          if (parsed.cmd === 'ss') {
            const { webp, opus } = await sticker.soundStickerFromMedia(file,
              { duration: dur, completo: parsed.completo, texto: parsed.texto, pack });
            await sendSticker(msg.chatId, webp, opus, msg.raw);
          } else {
            const webp = await sticker.stickerFromMedia(file,
              { duration: dur, completo: parsed.completo, texto: parsed.texto, pack });
            await sendSticker(msg.chatId, webp, null, msg.raw);
          }
          break;
        }

        case 'toimg': case 'tomp4': {
          const buf = await downloadMedia(msg);
          if (!buf) { await sendText(msg.chatId, 'Responde a un sticker con el comando.', msg.raw); break; }
          if (parsed.cmd === 'toimg') {
            await limits.throttleSend(false);
            await sock.sendMessage(msg.chatId, { image: await sticker.stickerToImage(buf) }, { quoted: msg.raw });
          } else {
            await limits.throttleSend(false);
            await sock.sendMessage(msg.chatId, { video: await sticker.stickerToMp4(buf) }, { quoted: msg.raw });
          }
          break;
        }

        case 'cmp3': case 'recortar': {
          const file = await mediaFile();
          if (!file) { await sendText(msg.chatId, 'Mándame el video con el comando o responde a uno.', msg.raw); break; }
          await limits.throttleSend(false);
          if (parsed.cmd === 'cmp3') {
            await sock.sendMessage(msg.chatId,
              { audio: await sticker.videoToMp3(file), mimetype: 'audio/mpeg' }, { quoted: msg.raw });
          } else {
            await sock.sendMessage(msg.chatId,
              { video: await sticker.cropVideoSquare(file) }, { quoted: msg.raw });
          }
          break;
        }

        case 's-audio': {
          const buf = await downloadMedia(msg);
          if (!buf) { await sendText(msg.chatId, 'Responde a un sticker con *.s-audio* y luego mándame el audio.', msg.raw); break; }
          pendingAudio.set(msg.senderId, { webp: buf, chatId: msg.chatId, at: Date.now() });
          await sendText(msg.chatId, '🔊 Ahora mándame el audio (o responde con un audio) y se lo pongo al sticker.', msg.raw);
          break;
        }

        case 'sr': {
          const buf = await downloadMedia(msg);
          if (!buf) { await sendText(msg.chatId, 'Responde a un sticker con *.sr* y luego al mensaje que quieres reaccionar.', msg.raw); break; }
          pendingReaction.set(msg.senderId, { sticker: buf, at: Date.now() });
          await sendText(msg.chatId, 'Ahora responde al mensaje que quieres reaccionar y mando el sticker.', msg.raw);
          break;
        }

        case 's-name': {
          const buf = await downloadMedia(msg);
          if (!buf || !parsed.quoted.length) {
            await sendText(msg.chatId, 'Responde a un sticker con *.s-name "paquete" "autor"*', msg.raw); break;
          }
          const webp = injectExifBuffer(buf, {
            packId: 'bot-stickers', packName: parsed.quoted[0],
            publisher: parsed.quoted[1] || undefined,
          });
          await sendSticker(msg.chatId, webp, null, msg.raw);
          break;
        }

        // ---- Dueño ----
        case 'grupos': case 'privado': case 'limite': case 's-links': {
          const key = { grupos: 'grupos', privado: 'privado', limite: 'limite', 's-links': 'links' }[parsed.cmd];
          const val = (parsed.args[0] || '').toLowerCase();
          if (val !== 'on' && val !== 'off') {
            await sendText(msg.chatId, `Usa *.${parsed.cmd} on* o *.${parsed.cmd} off* (ahora: ${settings.data[key] ? 'on' : 'off'})`, msg.raw);
          } else {
            settings.set(key, val === 'on');
            await sendText(msg.chatId, `✅ .${parsed.cmd} ${val}`, msg.raw);
          }
          break;
        }
        case 'listagrupos': {
          const groups = listGroups ? await listGroups() : [];
          if (!groups.length) { await sendText(msg.chatId, 'El bot no está en ningún grupo.', msg.raw); break; }
          const lines = groups.map((g, i) =>
            `${i + 1}. ${g.subject}${settings.data.gruposPermitidos.includes(g.id) ? ' ✅' : ''}`);
          await sendText(msg.chatId, `*Grupos:*\n${lines.join('\n')}\n\n.permitir <número> / .quitar <número>`, msg.raw);
          break;
        }
        case 'permitir': case 'quitar': {
          let target = null;
          if (parsed.args[0] && listGroups) {
            const groups = await listGroups();
            const g = groups[parseInt(parsed.args[0], 10) - 1];
            target = g && g.id;
          } else if (isGroup) target = msg.chatId;
          if (!target) { await sendText(msg.chatId, 'Usa *.permitir <número>* (ver .listagrupos) o mándalo dentro del grupo.', msg.raw); break; }
          const list = new Set(settings.data.gruposPermitidos);
          if (parsed.cmd === 'permitir') list.add(target); else list.delete(target);
          settings.set('gruposPermitidos', [...list]);
          await sendText(msg.chatId,
            parsed.cmd === 'permitir' ? '✅ Grupo permitido.' : '✅ Grupo quitado de permitidos.', msg.raw);
          break;
        }
        case 'paquete': {
          if ((parsed.args[0] || '').toLowerCase() === 'reset') {
            settings.set('paquete', 'TT:Shuritx');
            settings.set('autor', 'TT:Shuritx'); settings.set('autorQuienLoHace', false);
            await sendText(msg.chatId, '✅ Paquete por defecto.', msg.raw);
          } else if (parsed.quoted.length) {
            settings.set('paquete', parsed.quoted[0]);
            if (parsed.args.some(a => a === '+n')) {
              settings.set('autorQuienLoHace', true); settings.set('autor', '');
            } else if (parsed.quoted[1]) {
              settings.set('autorQuienLoHace', false); settings.set('autor', parsed.quoted[1]);
            } else {
              settings.set('autorQuienLoHace', false); settings.set('autor', '');
            }
            await sendText(msg.chatId, '✅ Paquete actualizado.', msg.raw);
          } else {
            await sendText(msg.chatId, 'Usa *.paquete "nombre" "autor"*, *.paquete "nombre" +n* o *.paquete reset*', msg.raw);
          }
          break;
        }
        case 'duracion': {
          const a = (parsed.args[0] || '').toLowerCase();
          if (a === 'todos') {
            const val = (parsed.args[1] || '').toLowerCase();
            if (val === 'on' || val === 'off') {
              settings.set('duracionTodos', val === 'on');
              await sendText(msg.chatId, `✅ Duración para todos: ${val}`, msg.raw);
            } else await sendText(msg.chatId, 'Usa *.duracion todos on/off*', msg.raw);
          } else if (/^\d+$/.test(a)) {
            const seg = Math.min(30, Math.max(5, parseInt(a, 10)));
            settings.set('duracionDueno', seg);
            await sendText(msg.chatId, `✅ Tu duración: ${seg}s`, msg.raw);
          } else {
            await sendText(msg.chatId,
              `Duración: tú ${settings.data.duracionDueno}s · usuarios ${settings.data.duracionTodos ? settings.data.duracionDueno : settings.data.duracionUsuarios}s`, msg.raw);
          }
          break;
        }
      }
      await react(msg, '✅');
    } catch (e) {
      await react(msg, '❌');
      await sendText(msg.chatId, `⚠️ ${e.message}`, msg.raw).catch(() => {});
    } finally {
      for (const d of tmpFiles) fs.rmSync(d, { recursive: true, force: true });
    }
    return true;
  }

  return { handle };
}
module.exports = { createHandler };
