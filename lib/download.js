'use strict';
// Descarga de links con yt-dlp (TikTok/Facebook/X/YouTube/Pinterest)
// e instaloader (Instagram) si está instalado. Solo videos públicos.
const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFile } = require('child_process');

function run(cmd, args, timeout = 180000) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { timeout, maxBuffer: 32 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) reject(new Error(String(stderr || err.message).slice(-300)));
      else resolve(stdout);
    });
  });
}
const isInstagram = (url) => /instagram\.com/i.test(url);

async function downloadLink(url) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bot-stickers-link-'));
  try {
    if (isInstagram(url)) {
      try {
        await run('instaloader', ['--no-metadata-json', '--no-captions', '--no-profile-pic',
          '--dirname-pattern', dir, '--filename-pattern', 'media',
          '--', `-${url.match(/\/(?:p|reel|tv)\/([A-Za-z0-9_-]+)/)?.[1] || ''}`]);
      } catch { /* cae a yt-dlp abajo */ }
    }
    let files = fs.readdirSync(dir).filter(f => /\.(mp4|mov|webm|jpg|jpeg|png)$/i.test(f));
    if (!files.length) {
      const args = ['--no-playlist', '--js-runtimes', 'node',
        '-f', 'mp4/best[height<=720]/best',
        '--max-filesize', '50M', '-o', path.join(dir, 'media.%(ext)s'), url];
      try { await run('yt-dlp', args); }
      catch { await run('yt-dlp', ['--impersonate', 'chrome', ...args]); }
      files = fs.readdirSync(dir).filter(f => /\.(mp4|mov|webm|jpg|jpeg|png|webp)$/i.test(f));
    }
    if (!files.length) throw new Error('No pude descargar ese link. Revisa que sea público.');
    return { file: path.join(dir, files[0]), dir };
  } catch (e) {
    fs.rmSync(dir, { recursive: true, force: true });
    throw new Error('No pude descargar ese link. Revisa que sea público e inténtalo de nuevo.');
  }
}
module.exports = { downloadLink, isInstagram };
