'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { parseCommand } = require('../lib/commands');
const { Limits } = require('../lib/limits');
const { Settings } = require('../lib/settings');
const sticker = require('../lib/sticker');
const { readExif, soundSha256 } = require('../lib/exif');
const { createHandler } = require('../lib/handler');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bot-stickers-test-'));
const img = path.join(dir, 'foto.png');
const vid = path.join(dir, 'video.mp4');
execFileSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'color=c=red:s=800x600', '-frames:v', '1', img], { stdio: 'ignore' });
execFileSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'testsrc=size=720x1280:rate=30:duration=4',
  '-f', 'lavfi', '-i', 'sine=frequency=440:duration=4',
  '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', vid], { stdio: 'ignore' });

test('parser: prefijo punto y .ss', () => {
  assert.equal(parseCommand('.ss').cmd, 'ss');
  assert.equal(parseCommand('.ss').completo, true);
  assert.equal(parseCommand('.ss cuadrado').completo, false);
  assert.equal(parseCommand('.s "hola mundo"').texto, 'hola mundo');
  assert.equal(parseCommand('.s https://tiktok.com/x').link, 'https://tiktok.com/x');
  assert.equal(parseCommand('#s'), null); // # ya no
  assert.equal(parseCommand('.inventado'), null);
  assert.equal(parseCommand('hola'), null);
  assert.equal(parseCommand('.paquete "Mi Pack" +n').quoted[0], 'Mi Pack');
});

test('límites: 10/10s siempre, dueño libre', () => {
  let t = 1000000;
  const lim = new Limits(() => t);
  for (let i = 0; i < 10; i++) {
    assert.equal(lim.check({ userId: 'u1', limiteOn: false }).ok, true);
    lim.record({ userId: 'u1' });
  }
  assert.equal(lim.check({ userId: 'u1', limiteOn: false }).ok, false);
  assert.equal(lim.check({ userId: 'dueno', limiteOn: true, isOwner: true }).ok, true);
  t += 11000;
  assert.equal(lim.check({ userId: 'u1', limiteOn: false }).ok, true);
});

test('foto -> sticker cuadrado con EXIF', async () => {
  const webp = await sticker.stickerFromMedia(img, { pack: { packName: 'Prueba', publisher: 'Jesus' } });
  assert.equal(webp.toString('latin1', 0, 4), 'RIFF');
  assert.ok(webp.length <= sticker.MAX_BYTES + 2000, `tamaño ${webp.length}`);
  const exif = readExif(webp);
  assert.equal(exif['sticker-pack-name'], 'Prueba');
  assert.equal(exif['sticker-pack-publisher'], 'Jesus');
});

test('video -> .ss sticker con sonido: EXIF sound-sha256 correcto', async () => {
  const { webp, opus } = await sticker.soundStickerFromMedia(vid,
    { duration: 12, pack: { packName: 'Prueba', publisher: 'Jesus' } });
  assert.ok(opus.length > 1000);
  assert.ok(webp.length <= sticker.MAX_BYTES + 2000, `webp ${webp.length} bytes`);
  const exif = readExif(webp);
  assert.equal(exif['sound-sha256'], soundSha256(opus));
  console.log(`    .ss: webp ${webp.length} bytes, opus ${opus.length} bytes`);
});

test('.ss completo y .s con texto', async () => {
  const { webp } = await sticker.soundStickerFromMedia(vid, { completo: true, pack: {} });
  assert.equal(webp.toString('latin1', 0, 4), 'RIFF');
  const conTexto = await sticker.stickerFromMedia(vid, { texto: 'hola', pack: {} });
  assert.equal(conTexto.toString('latin1', 0, 4), 'RIFF');
});

test('sticker->imagen, sticker->mp4, video->mp3, recortar', async () => {
  const webp = await sticker.stickerFromMedia(vid, { pack: {} });
  const png = await sticker.stickerToImage(webp);
  assert.equal(png.toString('latin1', 1, 4), 'PNG');
  const mp4 = await sticker.stickerToMp4(webp);
  assert.ok(mp4.length > 1000);
  const mp3 = await sticker.videoToMp3(vid);
  assert.ok(mp3.length > 1000);
  const sq = await sticker.cropVideoSquare(vid);
  const f = path.join(dir, 'sq.mp4'); fs.writeFileSync(f, sq);
  const info = await sticker.probe(f);
  assert.equal(info.width, info.height);
});

test('handler: .ss manda sticker+sound, dueño y permisos', async () => {
  const sent = [];
  const sock = { sendMessage: async (chatId, content) => { sent.push({ chatId, content }); } };
  const cfgDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bot-stickers-cfg-'));
  const settings = new Settings(cfgDir);
  settings.owners = ['5215500000001'];
  const handler = createHandler({
    sock, settings, limits: new Limits(),
    downloadMedia: async () => fs.readFileSync(vid),
    listGroups: async () => [{ id: '1@g.us', subject: 'Grupo Prueba' }],
  });
  const base = { chatId: '5215500000002@s.whatsapp.net', senderId: '5215500000002@s.whatsapp.net',
    senderNumber: '5215500000002', senderName: 'Prueba', mediaType: 'video', raw: {} };

  await handler.handle({ ...base, text: '.ss' });
  const st = sent.find(s => s.content.sticker);
  assert.ok(st, 'mandó sticker');
  assert.ok(st.content.sound && st.content.sound.length > 1000, 'con sonido');
  assert.equal(readExif(st.content.sticker)['sound-sha256'], soundSha256(st.content.sound));

  sent.length = 0;
  await handler.handle({ ...base, text: '.grupos off' }); // no dueño: silencio
  assert.equal(sent.length, 0);

  await handler.handle({ ...base, senderNumber: '5215500000001', text: '.grupos off' });
  assert.equal(settings.data.grupos, false);
  assert.ok(sent.some(s => /grupos off/.test(s.content.text || '')));

  sent.length = 0;
  await handler.handle({ ...base, text: '.menu' });
  assert.ok(sent[0].content.text.includes('.ss'));
});
