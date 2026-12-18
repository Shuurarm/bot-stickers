// plugins/Sname.js — Cambiar paquete/autor de un sticker
// Comando: .sname autor
// Responde a un sticker con el comando. Acepta comillas curvas de iPhone.
// Si el sticker tiene sonido, conserva el sound-sha256 para que siga sonando.

let baileysMod = null;
async function getBaileys() {
  if (baileysMod) return baileysMod;
  const mod = await import("@whiskeysockets/baileys");
  baileysMod = mod.default && Object.keys(mod).length === 1 ? mod.default : mod;
  return baileysMod;
}

function unwrapMessage(m) {
  let n = m;
  for (let i = 0; i < 6 && n; i++) {
    const next =
      n.viewOnceMessage?.message ||
      n.viewOnceMessageV2?.message ||
      n.viewOnceMessageV2Extension?.message ||
      n.ephemeralMessage?.message ||
      n.documentWithCaptionMessage?.message ||
      n.editedMessage?.message;
    if (!next) break;
    n = next;
  }
  return n || {};
}

function getContextInfo(content) {
  for (const v of Object.values(content || {})) {
    if (v && typeof v === "object" && v.contextInfo) return v.contextInfo;
  }
  return null;
}

// Lee el JSON del EXIF actual (para conservar sound-sha256 si trae sonido)
function readExifJson(buf) {
  if (buf.toString("latin1", 0, 4) !== "RIFF") return {};
  let off = 12;
  while (off + 8 <= buf.length) {
    const tag = buf.toString("latin1", off, off + 4);
    const size = buf.readUInt32LE(off + 4);
    if (tag === "EXIF") {
      const chunk = buf.subarray(off + 8, off + 8 + size);
      const start = chunk.indexOf(0x7b); // {
      const end = chunk.lastIndexOf(0x7d); // }
      if (start >= 0 && end > start) {
        try { return JSON.parse(chunk.subarray(start, end + 1).toString("utf8")); } catch {}
      }
      return {};
    }
    off += 8 + size + (size % 2);
  }
  return {};
}

function stripExif(buf) {
  if (buf.toString("latin1", 0, 4) !== "RIFF") return buf;
  const parts = [buf.subarray(0, 12)];
  let off = 12;
  while (off + 8 <= buf.length) {
    const tag = buf.toString("latin1", off, off + 4);
    const size = buf.readUInt32LE(off + 4);
    const total = 8 + size + (size % 2);
    if (tag !== "EXIF") parts.push(buf.subarray(off, off + total));
    off += total;
  }
  const out = Buffer.concat(parts);
  out.writeUInt32LE(out.length - 8, 4);
  return out;
}

function buildExifChunk(obj) {
  const json = Buffer.from(JSON.stringify(obj), "utf8");
  const header = Buffer.alloc(8);
  header.write("MM", 0, "latin1"); header.writeUInt16BE(42, 2); header.writeUInt32BE(8, 4);
  const ifd = Buffer.alloc(2 + 12 + 4);
  ifd.writeUInt16BE(1, 0);
  ifd.writeUInt16BE(0x5741, 2); // tag
  ifd.writeUInt16BE(7, 4);      // UNDEFINED
  ifd.writeUInt32BE(json.length, 6);
  ifd.writeUInt32BE(8 + ifd.length, 10);
  ifd.writeUInt32BE(0, 14);
  return Buffer.concat([header, ifd, json]);
}

function injectExif(buf, packName, publisher) {
  const old = readExifJson(buf);
  const obj = {
    "sticker-pack-id": old["sticker-pack-id"] || "suki-3.0",
    emojis: old.emojis && old.emojis.length ? old.emojis : ["🔊"],
  };
  if (packName) obj["sticker-pack-name"] = packName;
  if (publisher) obj["sticker-pack-publisher"] = publisher;
  if (old["sound-sha256"]) obj["sound-sha256"] = old["sound-sha256"];
  const clean = stripExif(buf);
  const exif = buildExifChunk(obj);
  const chunkHeader = Buffer.alloc(8);
  chunkHeader.write("EXIF", 0, "latin1");
  chunkHeader.writeUInt32LE(exif.length, 4);
  const pad = exif.length % 2 ? Buffer.alloc(1) : Buffer.alloc(0);
  const out = Buffer.concat([clean, chunkHeader, exif, pad]);
  out.writeUInt32LE(out.length - 8, 4);
  // Marcar EXIF en el chunk VP8X si existe
  if (out.toString("latin1", 12, 16) === "VP8X") out[20] |= 0x08;
  return out;
}

const handler = async (msg, { conn, text, usedPrefix }) => {
  const chatId = msg.key.remoteJid;
  const pref = usedPrefix || ".";
  const say = (t) => conn.sendMessage(chatId, { text: t }, { quoted: msg });
  const react = (e) => conn.sendMessage(chatId, { react: { text: e, key: msg.key } }).catch(() => {});

  const content = unwrapMessage(msg.message);
  const ctx = getContextInfo(content);
  const quoted = ctx?.quotedMessage ? unwrapMessage(ctx.quotedMessage) : null;
  const stickerNode = quoted?.stickerMessage || content?.stickerMessage;

  const autor = String(text || "").trim().replace(/^["“]|["”]$/g, "").trim();

  if (!stickerNode || !autor) {
    return say(`⚠️ *Responde a un sticker con ${pref}sname autor*`);
  }

  try {
    await react("⏳");
    let downloadContentFromMessage =
      conn?.wa?.downloadContentFromMessage || global.wa?.downloadContentFromMessage;
    if (!downloadContentFromMessage) {
      downloadContentFromMessage = (await getBaileys()).downloadContentFromMessage;
    }
    const stream = await downloadContentFromMessage(stickerNode, "sticker");
    const chunks = [];
    for await (const chunk of stream) chunks.push(chunk);
    const buf = Buffer.concat(chunks);
    if (!buf.length) throw new Error("No se pudo descargar el sticker.");

    const webp = injectExif(buf, undefined, autor);
    await conn.sendMessage(chatId, { sticker: webp }, { quoted: msg });
    await react("✅");
  } catch (err) {
    console.error("[sname] Error:", err);
    await say("❌ *Hubo un error al cambiar el nombre del sticker.*");
    await react("❌");
  }
};

handler.command = ["sname"];
export default handler;
