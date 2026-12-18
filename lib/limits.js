'use strict';
// Límites anti-spam (mismos valores que BotStickers). Dueño sin límites.
class Limits {
  constructor(now = () => Date.now()) {
    this.now = now;
    this.byUser = new Map(); // id -> {cmds:[], heavy:[], stickers:[], lastCmd, lastHeavy, lastWarn}
    this.byGroup = new Map(); // jid -> [timestamps]
    this.sentStickers = []; // global, máx 20/min
    this.lastSend = 0;
  }
  _u(id) {
    if (!this.byUser.has(id)) this.byUser.set(id, { cmds: [], heavy: [], stickers: [], lastCmd: 0, lastHeavy: 0, lastWarn: 0 });
    return this.byUser.get(id);
  }
  _prune(arr, windowMs, t) { while (arr.length && t - arr[0] >= windowMs) arr.shift(); }

  // Devuelve {ok:true, waitMs} o {ok:false, reason, retrySec, warn}
  check({ userId, groupId, heavy, isSticker, limiteOn, isOwner }) {
    if (isOwner) return { ok: true, waitMs: 0 };
    const t = this.now();
    const u = this._u(userId);
    this._prune(u.cmds, 10000, t);
    // Siempre activo: 10 comandos / 10 s por persona
    if (u.cmds.length >= 10) return this._deny(u, t, 'Vas muy rápido. Espera unos segundos.', 10 - (t - u.cmds[0]) / 1000);
    let waitMs = 0;
    if (limiteOn) {
      if (t - u.lastCmd < 1000) waitMs = Math.max(waitMs, 1000 - (t - u.lastCmd));
      if (heavy && t - u.lastHeavy < 5000) waitMs = Math.max(waitMs, 5000 - (t - u.lastHeavy));
      this._prune(u.heavy, 60000, t);
      if (heavy && u.heavy.length >= 6) return this._deny(u, t, 'Muchas conversiones pesadas. Espera un poco.', 60 - (t - u.heavy[0]) / 1000);
      this._prune(u.stickers, 3600000, t);
      if (isSticker && u.stickers.length >= 15) return this._deny(u, t, 'Llegaste a 15 stickers por hora.', 3600 - (t - u.stickers[0]) / 1000);
      if (groupId) {
        const g = this.byGroup.get(groupId) || [];
        this._prune(g, 10000, t);
        if (g.length >= 25) return { ok: false, reason: 'El grupo va muy rápido. Esperen unos segundos.', retrySec: Math.ceil(10 - (t - g[0]) / 1000), warn: true };
        this.byGroup.set(groupId, g);
      }
    }
    return { ok: true, waitMs };
  }
  _deny(u, t, reason, retrySec) {
    const warn = t - u.lastWarn >= 30000; // aviso máx 1 vez / 30 s
    if (warn) u.lastWarn = t;
    return { ok: false, reason, retrySec: Math.max(1, Math.ceil(retrySec)), warn };
  }
  record({ userId, groupId, heavy, isSticker, isOwner }) {
    if (isOwner) return;
    const t = this.now();
    const u = this._u(userId);
    u.cmds.push(t); u.lastCmd = t;
    if (heavy) { u.heavy.push(t); u.lastHeavy = t; }
    if (isSticker) u.stickers.push(t);
    if (groupId) { const g = this.byGroup.get(groupId) || []; g.push(t); this.byGroup.set(groupId, g); }
  }
  // Pausa entre envíos + máx 20 stickers/min (siempre, protege el número)
  async throttleSend(isSticker) {
    const t = this.now();
    this._prune(this.sentStickers, 60000, t);
    let wait = Math.max(0, 800 - (t - this.lastSend));
    if (isSticker && this.sentStickers.length >= 20) {
      wait = Math.max(wait, 60000 - (t - this.sentStickers[0]));
    }
    if (wait > 0) await new Promise(r => setTimeout(r, wait));
    this.lastSend = this.now();
    if (isSticker) this.sentStickers.push(this.lastSend);
  }
}
module.exports = { Limits };
