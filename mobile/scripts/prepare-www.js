// O APK embute a central do clube (Qoder Sites): www é sempre o build atual de central/dist.
const fs = require('fs');
const path = require('path');

const repoRoot = path.resolve(__dirname, '..', '..');
const distDir = path.join(repoRoot, 'central', 'dist');
const wwwDir = path.resolve(__dirname, '..', 'www');

if (!fs.existsSync(path.join(distDir, 'index.html'))) {
  console.error('Erro: central/dist/index.html não encontrado. Rode "npm run build" em central/ antes de sincronizar o APK.');
  process.exit(1);
}

fs.rmSync(wwwDir, { recursive: true, force: true });
fs.cpSync(distDir, wwwDir, { recursive: true });

const files = [];
(function walk(dir, prefix) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) walk(path.join(dir, entry.name), `${prefix}${entry.name}/`);
    else files.push(`${prefix}${entry.name}`);
  }
})(wwwDir, '');

const html = fs.readFileSync(path.join(wwwDir, 'index.html'), 'utf8');
const build = /assets\/[^"]+\.js/.exec(html);
console.log(`www sincronizado: ${files.length} arquivos de central/dist${build ? ` (bundle ${path.basename(build[0])})` : ''}`);
