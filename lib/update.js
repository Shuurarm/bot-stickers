'use strict';
// Revisión de actualización al arrancar: consulta GitHub y solo actualiza
// si el usuario acepta. Preserva baileys_auth_info y config (git pull no los toca).
const { execFile } = require('child_process');
const readline = require('readline');

function run(cmd, args) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { cwd: require('path').join(__dirname, '..') }, (err, stdout) =>
      err ? reject(err) : resolve(stdout.trim()));
  });
}

async function checkUpdate(pkg) {
  const repo = (pkg.repository && pkg.repository.url || '').replace(/^git\+/, '').replace(/\.git$/, '');
  if (!repo || repo.includes('TU-USUARIO')) return; // placeholder: aún sin repo de Jesus
  try {
    const m = repo.match(/github\.com[/:]([^/]+)\/([^/]+)/);
    if (!m) return;
    const res = await fetch(`https://api.github.com/repos/${m[1]}/${m[2]}/releases/latest`,
      { headers: { 'user-agent': 'bot-stickers' } });
    if (!res.ok) return;
    const rel = await res.json();
    const latest = String(rel.tag_name || '').replace(/^v/, '');
    if (!latest || latest === pkg.version) return;
    console.log(`\n⬆️ Hay una versión nueva: ${latest} (tienes ${pkg.version}).`);
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    const ans = await new Promise(r => rl.question('¿Actualizar ahora? (s/n) ', r));
    rl.close();
    if (!/^s/i.test(ans.trim())) { console.log('Ok, sigues con tu versión.'); return; }
    await run('git', ['pull', '--ff-only']);
    await run(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['install', '--omit=dev']);
    console.log('✅ Actualizado. Reinicia el bot para usar la versión nueva.');
    process.exit(0);
  } catch { /* sin internet o sin git: se sigue normal */ }
}
module.exports = { checkUpdate };
