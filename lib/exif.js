'use strict';
// EXIF de sticker WhatsApp. Receta probada en SoundSticker (14-dic-2026):
// el sticker con sonido necesita sound-sha256 = base64(sha256(opus exacto))
// dentro del EXIF, o iPhone muestra el icono pero no reproduce el sonido.
const fs = require('fs');
const crypto = require('crypto');

function buildExifChunk({ packId, packName, publisher, emojis, soundSha256 }) {
  const obj = {
    'sticker-pack-id': packId || 'bot-stickers',
    emojis: emojis && emojis.length ? emojis : ['🔊'],
  };
  if (packName) obj['sticker-pack-name'] = packName;
  if (publisher) obj['sticker-pack-publisher'] = publisher;
  if (soundSha256) obj['sound-sha256'] = soundSha256;
  // Sin campos maker: WhatsApp agregaba "· Creador de stickers de WhatsApp"
  // (receta SoundSticker: solo publisher, sin pack-name ni maker).
  const json = Buffer.from(JSON.stringify(obj), 'utf8');
  const header = Buffer.alloc(8);
  header.write('MM', 0, 'latin1'); header.writeUInt16BE(42, 2); header.writeUInt32BE(8, 4);
  const ifd = Buffer.alloc(2 + 12 + 4);
  ifd.writeUInt16BE(1, 0);
  ifd.writeUInt16BE(0x5741, 2); // tag
  ifd.writeUInt16BE(7, 4);      // UNDEFINED
  ifd.writeUInt32BE(json.length, 6);
  ifd.writeUInt32BE(8 + ifd.length, 10);
  ifd.writeUInt32BE(0, 14);
  return Buffer.concat([header, ifd, json]);
}

function stripExif(buf) {
  // Quita chunks EXIF existentes (para .s-name / .s-audio sobre stickers ya hechos)
  if (buf.toString('latin1', 0, 4) !== 'RIFF') return buf;
  const parts = [buf.subarray(0, 12)];
  let off = 12;
  while (off + 8 <= buf.length) {
    const tag = buf.toString('latin1', off, off + 4);
    const size = buf.readUInt32LE(off + 4);
    const total = 8 + size + (size % 2);
    if (tag !== 'EXIF') parts.push(buf.subarray(off, off + total));
    off += total;
  }
  const out = Buffer.concat(parts);
  out.writeUInt32LE(out.length - 8, 4);
  return out;
}

function injectExifBuffer(buf, pack) {
  if (buf.toString('latin1', 0, 4) !== 'RIFF') throw new Error('WebP inválido para EXIF');
  const base = stripExif(buf);
  const exif = buildExifChunk(pack);
  const chunk = Buffer.alloc(8);
  chunk.write('EXIF', 0, 'latin1'); chunk.writeUInt32LE(exif.length, 4);
  const pad = exif.length % 2 ? Buffer.alloc(1) : Buffer.alloc(0);
  const out = Buffer.concat([base, chunk, exif, pad]);
  let off = 12;
  while (off + 8 <= out.length) {
    const tag = out.toString('latin1', off, off + 4);
    const size = out.readUInt32LE(off + 4);
    if (tag === 'VP8X') { out[off + 8] |= 0x08; break; }
    off = off + 8 + size + (size % 2);
  }
  out.writeUInt32LE(out.length - 8, 4);
  return out;
}

function injectExif(webpPath, pack) {
  const out = injectExifBuffer(fs.readFileSync(webpPath), pack);
  fs.writeFileSync(webpPath, out);
  return out.length;
}

function readExif(buf) {
  if (buf.toString('latin1', 0, 4) !== 'RIFF') return null;
  let off = 12;
  while (off + 8 <= buf.length) {
    const tag = buf.toString('latin1', off, off + 4);
    const size = buf.readUInt32LE(off + 4);
    if (tag === 'EXIF') {
      const data = buf.subarray(off + 8, off + 8 + size);
      const start = data.indexOf(0x7b); // '{'
      if (start < 0) return null;
      try { return JSON.parse(data.subarray(start).toString('utf8')); } catch { return null; }
    }
    off += 8 + size + (size % 2);
  }
  return null;
}

const soundSha256 = (opusBuf) =>
  crypto.createHash('sha256').update(opusBuf).digest('base64');

module.exports = { buildExifChunk, injectExif, injectExifBuffer, readExif, stripExif, soundSha256 };
