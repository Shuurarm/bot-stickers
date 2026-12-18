'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const DEFAULTS = {
  paquete: 'TT:Shuritx', autor: 'TT:Shuritx', autorQuienLoHace: false,
  grupos: true, privado: true, limite: false, links: true,
  gruposPermitidos: [], contador: true, duracionDueno: 30, duracionUsuarios: 12, duracionTodos: false,
};

function loadJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}
function saveJson(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(data, null, 2));
}

class Settings {
  constructor(dir = path.join(ROOT, 'config')) {
    this.dir = dir;
    this.settingsFile = path.join(dir, 'settings.json');
    this.ownersFile = path.join(dir, 'owners.json');
    this.data = { ...DEFAULTS, ...loadJson(this.settingsFile, {}) };
    const owners = loadJson(this.ownersFile, []);
    this.owners = (Array.isArray(owners) ? owners : owners.owners || [])
      .map(o => String(o).replace(/\D/g, '')).filter(Boolean);
  }
  save() { saveJson(this.settingsFile, this.data); }
  saveOwners() { saveJson(this.ownersFile, this.owners); }
  set(key, value) { this.data[key] = value; this.save(); }
  isOwner(number) {
    return !!number && this.owners.includes(String(number).replace(/\D/g, ''));
  }
  durationFor(isOwner) {
    if (isOwner || this.data.duracionTodos) return this.data.duracionDueno;
    return this.data.duracionUsuarios;
  }
  packFor(senderName) {
    return {
      packId: 'bot-stickers',
      packName: this.data.paquete && this.data.paquete !== this.data.autor ? this.data.paquete : undefined,
      publisher: this.data.autorQuienLoHace
        ? (senderName || undefined)
        : (this.data.autor || undefined),
    };
  }
}
module.exports = { Settings, DEFAULTS };
