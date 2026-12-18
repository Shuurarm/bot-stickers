'use strict';
// Conversiones con FFmpeg. Todo local, en el dispositivo del usuario.
const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFile } = require('child_process');
const { injectExif, soundSha256 } = require('./exif');

const MAX_BYTES = 900 * 1024; // igual que La Suki; bajo el límite de reenvío (~1 MB)

function run(cmd, args) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { maxBuffer: 64 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) reject(new Error(`${cmd} falló: ${String(stderr).slice(-400)}`));
      else resolve({ stdout, stderr });
    });
  });
}

async function probe(file) {
  const { stdout } = await run('ffprobe', ['-v', 'error', '-show_streams', '-show_format',
    '-of', 'json', file]);
  const j = JSON.parse(stdout);
  const v = (j.streams || []).find(s => s.codec_type === 'video');
  const a = (j.streams || []).find(s => s.codec_type === 'audio');
  return {
    width: v ? v.width : 0, height: v ? v.height : 0,
    duration: parseFloat(j.format && j.format.duration) || 0,
    hasAudio: !!a, hasVideo: !!v,
  };
}

function findFont() {
  const candidates = [
    process.env.STICKER_FONT,
    '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
    '/usr/share/fonts/NotoSans-Bold.ttf',
    '/data/data/com.termux/files/usr/share/fonts/NotoSans-Bold.ttf',
    'C:\\Windows\\Fonts\\arialbd.ttf',
  ].filter(Boolean);
  return candidates.find(f => { try { return fs.existsSync(f); } catch { return false; } }) || null;
}

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'bot-stickers-'));
}

// Filtro cuadrado: recorte centrado (cuadrado) o completo con padding transparente.
function squareFilter(size, fps, completo, textFile) {
  const base = completo
    ? `scale=${size}:${size}:force_original_aspect_ratio=decrease,pad=${size}:${size}:(ow-iw)/2:(oh-ih)/2:color=0x00000000`
    : `crop='min(iw,ih)':'min(iw,ih)',scale=${size}:${size}`;
  let f = (fps > 1 ? `fps=${fps},` : '') + `${base},format=rgba`;
  if (textFile) {
    const font = findFont();
    if (font) {
      const fontEsc = font.replace(/\\/g, '/').replace(/:/g, '\\:');
      f += `,drawtext=fontfile='${fontEsc}':textfile='${textFile.replace(/\\/g, '/')}':expansion=none` +
        `:fontsize=${Math.round(size / 11)}:fontcolor=white:borderw=3:bordercolor=black` +
        `:x=(w-text_w)/2:y=h-text_h-${Math.round(size / 18)}`;
    }
  }
  return f;
}

// Conversión igual a La Suki (perfil que Jesus probó y le gustó, 17-dic):
// empieza en 10 fps q50 y baja; sin recortar (padding transparente);
// objetivo 900 KB. Casi siempre cabe a la primera: rápido.
const PERFILES = [[10, 50, 512], [8, 36, 512], [6, 24, 512], [5, 16, 384], [4, 10, 320]];
const VF_BASE = 'scale=512:512:force_original_aspect_ratio=decrease,format=rgba,' +
  'pad=512:512:(ow-iw)/2:(oh-ih)/2:color=#00000000,setsar=1';

async function makeWebp(input, { duration = 12, completo = true, texto = null, animated = true } = {}) {
  const dir = tmpDir();
  try {
    let textFile = null;
    if (texto) {
      textFile = path.join(dir, 'texto.txt');
      fs.writeFileSync(textFile, String(texto).slice(0, 60), 'utf8');
    }
    const info = await probe(input);
    const dur = Math.min(duration, info.duration || duration);
    const crop = completo ? '' : "crop='min(iw,ih)':'min(iw,ih)',";
    let textPart = '';
    if (textFile) {
      const font = findFont();
      if (font) {
        const fontEsc = font.replace(/\\/g, '/').replace(/:/g, '\\:');
        textPart = `,drawtext=fontfile='${fontEsc}':textfile='${textFile.replace(/\\/g, '/')}':expansion=none` +
          ':fontsize=48:fontcolor=white:borderw=3:bordercolor=black:x=(w-text_w)/2:y=h-text_h-25';
      }
    }
    const out = path.join(dir, 'sticker.webp');
    if (!animated) {
      await run('ffmpeg', ['-y', '-i', input, '-vf', `${crop}${VF_BASE}${textPart}`,
        '-c:v', 'libwebp', '-lossless', '0', '-q:v', '80', '-frames:v', '1', '-an', out]);
      return { buffer: fs.readFileSync(out), dir };
    }
    let buffer = null;
    for (const [fps, q, size] of PERFILES) {
      const vf = size === 512 ? VF_BASE : VF_BASE.replace(/512/g, String(size));
      await run('ffmpeg', ['-y', '-i', input, '-t', String(dur),
        '-vf', `fps=${fps},${crop}${vf}${textPart}`,
        '-c:v', 'libwebp', '-lossless', '0', '-compression_level', '6',
        '-q:v', String(q), '-loop', '0', '-preset', 'picture', '-an', '-vsync', '0', out]);
      buffer = fs.readFileSync(out);
      if (buffer.length <= MAX_BYTES) break;
    }
    return { buffer, dir };
  } catch (e) {
    fs.rmSync(dir, { recursive: true, force: true });
    throw e;
  }
}

async function makeOpus(input, duration = 12) {
  const dir = tmpDir();
  const out = path.join(dir, 'audio.ogg');
  await run('ffmpeg', ['-y', '-i', input, '-t', String(duration), '-vn',
    '-c:a', 'libopus', '-ac', '1', '-ar', '48000', '-b:a', '64k', out]);
  const buffer = fs.readFileSync(out);
  fs.rmSync(dir, { recursive: true, force: true });
  return buffer;
}

// Sticker normal (.s) desde foto o video.
async function stickerFromMedia(input, opts = {}) {
  const info = await probe(input);
  const animated = info.duration > 0.1 && info.hasVideo;
  const { buffer, dir } = await makeWebp(input, { ...opts, animated });
  fs.rmSync(dir, { recursive: true, force: true });
  const { injectExifBuffer } = require('./exif');
  return injectExifBuffer(buffer, opts.pack || {});
}

// Sticker con sonido (.ss): WebP + Opus + EXIF sound-sha256.
async function soundStickerFromMedia(input, opts = {}) {
  const info = await probe(input);
  if (!info.hasAudio) throw new Error('Ese video no tiene sonido. Mándame uno con audio o usa .s');
  const opus = await makeOpus(input, opts.duration || 12);
  const { buffer, dir } = await makeWebp(input, { ...opts, animated: true });
  fs.rmSync(dir, { recursive: true, force: true });
  const { injectExifBuffer } = require('./exif');
  const webp = injectExifBuffer(buffer, { ...(opts.pack || {}), soundSha256: soundSha256(opus) });
  return { webp, opus };
}

// .s-audio: poner/cambiar sonido a un sticker existente.
async function addSoundToSticker(webpBuf, audioInput, opts = {}) {
  const opus = await makeOpus(audioInput, opts.duration || 30);
  const { injectExifBuffer } = require('./exif');
  const webp = injectExifBuffer(webpBuf, { ...(opts.pack || {}), soundSha256: soundSha256(opus) });
  return { webp, opus };
}

// FFmpeg no decodifica WebP animado: se extraen los frames ANMF a mano
// y cada uno se reconstruye como WebP suelto decodificable.
function extractFrames(buf) {
  if (buf.toString('latin1', 0, 4) !== 'RIFF') return [buf];
  const frames = [];
  let canvasW = 512, canvasH = 512;
  let off = 12;
  while (off + 8 <= buf.length) {
    const tag = buf.toString('latin1', off, off + 4);
    const size = buf.readUInt32LE(off + 4);
    const data = buf.subarray(off + 8, off + 8 + size);
    if (tag === 'VP8X' && size >= 10) {
      canvasW = data.readUIntLE(4, 3) + 1;
      canvasH = data.readUIntLE(7, 3) + 1;
    }
    if (tag === 'ANMF' && size > 16) {
      const durationMs = data.readUIntLE(12, 3);
      const sub = [];
      let so = 16;
      while (so + 8 <= data.length) {
        const stag = data.toString('latin1', so, so + 4);
        const ssize = data.readUInt32LE(so + 4);
        if (['ALPH', 'VP8 ', 'VP8L'].includes(stag)) {
          sub.push(data.subarray(so, so + 8 + ssize + (ssize % 2)));
        }
        so += 8 + ssize + (ssize % 2);
      }
      const hasAlpha = sub.some(c => c.toString('latin1', 0, 4) === 'ALPH');
      const parts = [Buffer.from('RIFF\0\0\0\0WEBP', 'latin1')];
      if (hasAlpha) {
        const vp8x = Buffer.alloc(18);
        vp8x.write('VP8X', 0, 'latin1'); vp8x.writeUInt32LE(10, 4);
        vp8x[8] = 0x10; // alpha
        vp8x.writeUIntLE(canvasW - 1, 12, 3);
        vp8x.writeUIntLE(canvasH - 1, 15, 3);
        parts.push(vp8x);
      }
      parts.push(...sub);
      const frame = Buffer.concat(parts);
      frame.writeUInt32LE(frame.length - 8, 4);
      frames.push({ webp: frame, durationMs: durationMs || 100 });
    }
    off += 8 + size + (size % 2);
  }
  return frames.length ? frames : [{ webp: buf, durationMs: 100 }];
}

async function stickerToImage(webpBuf) {
  const dir = tmpDir();
  try {
    const inp = path.join(dir, 'in.webp');
    fs.writeFileSync(inp, extractFrames(webpBuf)[0].webp);
    const out = path.join(dir, 'out.png');
    await run('ffmpeg', ['-y', '-i', inp, '-frames:v', '1', out]);
    return fs.readFileSync(out);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

async function stickerToMp4(webpBuf) {
  const dir = tmpDir();
  try {
    const frames = extractFrames(webpBuf);
    const list = [];
    for (let i = 0; i < frames.length; i++) {
      const f = path.join(dir, `f${String(i).padStart(4, '0')}.webp`);
      fs.writeFileSync(f, frames[i].webp);
      const png = path.join(dir, `f${String(i).padStart(4, '0')}.png`);
      await run('ffmpeg', ['-y', '-i', f, '-frames:v', '1', png]);
      list.push(`file '${png}'\nduration ${(frames[i].durationMs / 1000).toFixed(3)}`);
    }
    list.push(list[list.length - 1].split('\n')[0]); // concat demuxer: repetir último
    const listFile = path.join(dir, 'lista.txt');
    fs.writeFileSync(listFile, list.join('\n'));
    const out = path.join(dir, 'out.mp4');
    await run('ffmpeg', ['-y', '-f', 'concat', '-safe', '0', '-i', listFile,
      '-vf', 'scale=512:512,format=yuv420p', '-c:v', 'libx264', '-preset', 'veryfast',
      '-movflags', '+faststart', out]);
    return fs.readFileSync(out);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

async function videoToMp3(input) {
  const dir = tmpDir();
  try {
    const out = path.join(dir, 'audio.mp3');
    await run('ffmpeg', ['-y', '-i', input, '-vn', '-c:a', 'libmp3lame', '-b:a', '128k', out]);
    return fs.readFileSync(out);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

async function cropVideoSquare(input) {
  const dir = tmpDir();
  try {
    const out = path.join(dir, 'cuadrado.mp4');
    await run('ffmpeg', ['-y', '-i', input,
      '-vf', "crop='min(iw,ih)':'min(iw,ih)',scale=720:720,format=yuv420p",
      '-c:v', 'libx264', '-preset', 'veryfast', '-c:a', 'aac', '-movflags', '+faststart', out]);
    return fs.readFileSync(out);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

module.exports = {
  MAX_BYTES, PERFILES, probe, extractFrames, stickerFromMedia, soundStickerFromMedia,
  addSoundToSticker, stickerToImage, stickerToMp4, videoToMp3, cropVideoSquare,
};
