'use strict';
// Conversiones con FFmpeg. Todo local, en el dispositivo del usuario.
const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFile } = require('child_process');
const { injectExif, soundSha256 } = require('./exif');

const MAX_BYTES = 950 * 1024; // límite práctico de reenvío en WhatsApp (~1 MB)
// Escalera: bajar fps antes que aplastar la calidad (probado en SoundSticker).
const LADDER = [
  [512, 15, 85], [512, 15, 75], [512, 15, 50], [512, 15, 40],
  [512, 12, 50], [512, 12, 40], [512, 10, 50], [512, 10, 36],
  [512, 8, 36], [512, 6, 24], [384, 5, 16], [320, 4, 10],
];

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

// Conversión igual a BotStickers (opgbl/botstickers, MIT): niveles 12 fps
// q85→1 con ratios, primera pasada crea intermedio FFV1 para reintentar
// barato, compression_level 2, sin recortar (padding transparente) salvo
// que pidan cuadrado. Objetivo 950 KB (límite de reenvío que probó Jesus).
const VIDEO_LEVELS = [
  { fps: 12, q: 85, ratio: 1 }, { fps: 12, q: 75, ratio: 0.77 },
  { fps: 12, q: 50, ratio: 0.64 }, { fps: 12, q: 40, ratio: 0.57 },
  { fps: 12, q: 25, ratio: 0.47 }, { fps: 12, q: 15, ratio: 0.41 },
  { fps: 12, q: 8, ratio: 0.36 }, { fps: 12, q: 4, ratio: 0.32 },
  { fps: 12, q: 1, ratio: 0.26 }, { fps: 10, q: 1, ratio: 0.215 },
  { fps: 8, q: 1, ratio: 0.17 }, { fps: 6, q: 1, ratio: 0.13 },
];
const IMAGE_QUALITY = [80, 60, 40, 25];
const SHRINK_LEVELS = [
  { fps: 6, size: 448, ratio: 0.78 }, { fps: 6, size: 384, ratio: 0.6 },
  { fps: 5, size: 384, ratio: 0.5 }, { fps: 5, size: 320, ratio: 0.39 },
  { fps: 4, size: 256, ratio: 0.26 },
];
const ESTIMATE_MARGIN = 0.95;
const BASE_FILTER =
  'scale=w=512:h=512:force_original_aspect_ratio=decrease:flags=lanczos,format=rgba,' +
  'pad=width=512:height=512:x=(512-iw)/2:y=(512-ih)/2:color=0x00000000';

function videoOpts(level, seconds) {
  return ['-vcodec', 'libwebp', '-lossless', '0', '-compression_level', '2',
    '-qscale', String(VIDEO_LEVELS[level].q), '-loop', '0', '-an',
    '-fps_mode', 'passthrough', '-auto-alt-ref', '0', '-pix_fmt', 'yuva420p',
    '-t', String(seconds)];
}

async function makeWebp(input, { duration = 12, completo = true, texto = null, animated = true, withSound = false } = {}) {
  const dir = tmpDir();
  try {
    let textFile = null;
    if (texto) {
      textFile = path.join(dir, 'texto.txt');
      fs.writeFileSync(textFile, String(texto).slice(0, 60), 'utf8');
    }
    const info = await probe(input);
    const dur = Math.min(duration, info.duration || duration);
    const target = animated ? MAX_BYTES : 280 * 1024;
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
    const base = `${crop}${BASE_FILTER}${textPart}`;
    const output = path.join(dir, 'sticker.webp');
    const middle = path.join(dir, 'medio.mkv');
    const levels = animated ? VIDEO_LEVELS.length : IMAGE_QUALITY.length;
    const first = animated ? Math.min(4, Math.max(0, Math.ceil((dur - 12) / 4))) : 0;
    const tried = new Set();
    let best = null, fit = null, fitLevel = -1;
    const bestUntried = (from, to, size, level) => {
      const full = size / VIDEO_LEVELS[level].ratio;
      for (let i = from; i < to; i++) {
        if (!tried.has(i) && full * VIDEO_LEVELS[i].ratio <= target) return i;
      }
      return -1;
    };
    for (let level = first; level < levels && !tried.has(level);) {
      tried.add(level);
      if (!animated) {
        await run('ffmpeg', ['-y', '-i', input, '-vf', base, '-vcodec', 'libwebp',
          '-q:v', String(IMAGE_QUALITY[level]), '-compression_level', '6',
          '-preset', 'default', '-pix_fmt', 'yuva420p', '-an', '-frames:v', '1', output]);
      } else if (level === first) {
        const fps = Math.max(VIDEO_LEVELS[level].fps, 12);
        await run('ffmpeg', ['-hide_banner', '-v', 'error', '-y', '-i', input,
          '-filter_complex', `[0:v]fps=${fps},${base},split=2[a][b];[a]fps=${VIDEO_LEVELS[level].fps}[w];[b]fps=12[m]`,
          '-map', '[w]', ...videoOpts(level, dur), '-f', 'webp', output,
          '-map', '[m]', '-c:v', 'ffv1', '-pix_fmt', 'yuva420p', '-an',
          '-t', String(dur), '-f', 'matroska', middle]);
      } else {
        await run('ffmpeg', ['-y', '-i', middle, '-vf', `fps=${VIDEO_LEVELS[level].fps}`,
          ...videoOpts(level, dur), '-f', 'webp', output]);
      }
      const result = fs.readFileSync(output);
      if (result.length <= target) {
        if (!animated) return { buffer: result, dir };
        fit = result; fitLevel = level;
        const up = bestUntried(first, level, result.length, level);
        if (up < 0) return { buffer: fit, dir };
        level = up; continue;
      }
      if (fit) {
        const between = bestUntried(level + 1, fitLevel, result.length, level);
        if (between < 0) return { buffer: fit, dir };
        level = between; continue;
      }
      if (!best || result.length < best.length) best = result;
      if (!animated) { level++; continue; }
      const full = result.length / VIDEO_LEVELS[level].ratio;
      let next = level + 1;
      while (next < VIDEO_LEVELS.length - 1 && full * VIDEO_LEVELS[next].ratio > target * ESTIMATE_MARGIN) next++;
      level = next;
    }
    if (animated && !withSound) {
      const last = VIDEO_LEVELS.length - 1;
      for (const seconds of [12, 8, 5].filter(sec => sec < dur)) {
        await run('ffmpeg', ['-y', '-i', middle, '-vf', `fps=${VIDEO_LEVELS[last].fps}`,
          ...videoOpts(last, seconds), '-f', 'webp', output]);
        const result = fs.readFileSync(output);
        if (result.length <= target) return { buffer: result, dir };
        if (result.length < best.length) best = result;
      }
    }
    if (animated && withSound) {
      const last = VIDEO_LEVELS.length - 1;
      let i = SHRINK_LEVELS.findIndex(l => best.length * l.ratio <= target * ESTIMATE_MARGIN);
      if (i < 0) i = SHRINK_LEVELS.length - 1;
      for (; i < SHRINK_LEVELS.length; i++) {
        const { fps, size } = SHRINK_LEVELS[i];
        const filter = `fps=${fps},scale=${size}:${size}:force_original_aspect_ratio=decrease,` +
          'pad=512:512:(ow-iw)/2:(oh-ih)/2:color=0x00000000';
        await run('ffmpeg', ['-y', '-i', middle, '-vf', filter,
          ...videoOpts(last, dur), '-f', 'webp', output]);
        const result = fs.readFileSync(output);
        if (result.length <= target) return { buffer: result, dir };
        if (result.length < best.length) best = result;
      }
    }
    return { buffer: best, dir };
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
  const { buffer, dir } = await makeWebp(input, { ...opts, animated: true, withSound: true });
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
  MAX_BYTES, LADDER, probe, extractFrames, stickerFromMedia, soundStickerFromMedia,
  addSoundToSticker, stickerToImage, stickerToMp4, videoToMp3, cropVideoSquare,
};
