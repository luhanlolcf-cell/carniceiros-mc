import './deno-shim.mjs';
import { readdir, readFile, stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createStorageClient } from './storage.mjs';

// Copia o bucket do Sites para o disco auto-hospedado. O tipo vem dos bytes (magic number),
// porque no Sites os comprovantes vivem como ".bin" tanto de PDF quanto de JPEG.
const here = fileURLToPath(new URL('.', import.meta.url));
const source = resolve(here, '..', process.argv[2] ?? '.mig/app');
const dry = process.argv.includes('--dry-run');

const sniff = (bytes, name) => {
  if (bytes.length > 4 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46) return 'application/pdf';
  if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes.length > 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'image/png';
  if (bytes.length > 4 && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46) return 'image/webp';
  return name.endsWith('.jpg') || name.endsWith('.jpeg') ? 'image/jpeg' : 'application/octet-stream';
};

const walk = async dir => {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...await walk(full));
    else if ((await stat(full)).isFile()) out.push(full);
  }
  return out;
};

const storage = createStorageClient({
  root: process.env.STORAGE_ROOT ?? resolve(here, '..', '.storage-selfhost'),
  bucket: process.env.STORAGE_BUCKET ?? 'app',
  key: process.env.STORAGE_KEY,
});

const files = await walk(source);
let bytes = 0;
const tipos = {};
for (const full of files) {
  const path = full.slice(source.length + 1).replaceAll('\\', '/');
  const content = await readFile(full);
  const type = sniff(content, path);
  tipos[type] = (tipos[type] ?? 0) + 1;
  if (dry) continue;
  const result = await storage.importObject(path, content, type);
  if (result?.error) {
    console.error(`falha em ${path}:`, result.error);
    process.exitCode = 1;
    break;
  }
  bytes += content.length;
}
console.log(`${dry ? 'dry-run' : 'importados'}: ${files.length} objetos, ${(bytes / 1024 / 1024).toFixed(2)} MB — ${Object.entries(tipos).map(([k, v]) => `${k}×${v}`).join(' ')}`);
