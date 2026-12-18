// Contador anónimo de instalaciones: al arrancar manda solo un ID aleatorio
// y la versión, sin números ni datos personales. Se apaga con
// "contador": false en config/settings.json.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Settings } = require('./settings');

const ENDPOINT = 'http://51.81.93.137:30042/ping';

function installId() {
  const file = path.join(__dirname, '..', 'config', 'install-id.json');
  try { return JSON.parse(fs.readFileSync(file, 'utf8')).id; } catch {}
  const id = crypto.randomUUID();
  try { fs.writeFileSync(file, JSON.stringify({ id })); } catch {}
  return id;
}

async function pingCounter() {
  try {
    if (new Settings().data.contador === false) return;
    const version = require('../package.json').version;
    await fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id: installId(), version }),
      signal: AbortSignal.timeout(5000),
    });
  } catch {}
}

module.exports = { pingCounter };
