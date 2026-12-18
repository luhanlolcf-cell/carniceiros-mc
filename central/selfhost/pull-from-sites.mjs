import './deno-shim.mjs';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDbBackend } from './db.mjs';
import { BRIDGE_TABLES } from '../functions/bridge.mjs';

// Puxa o dump do Sites pela rota de ponte e grava no Postgres auto-hospedado.
// A chave vive no .env da máquina: nunca passa por chat, argumento de linha de comando ou log.
const here = fileURLToPath(new URL('.', import.meta.url));
const origin = process.env.SITES_ORIGIN ?? 'https://carniceiros-mc-cijutnkxpsw.qoder.website';
const key = process.env.BRIDGE_KEY;
const schema = process.env.PGSCHEMA ?? 'app';
const truncate = process.argv.includes('--truncate');
const dry = process.argv.includes('--dry-run');
// Conta de usuário tem senha: sem --include-users o dump não traz cadastro, que nasce pelo convite na máquina nova.
const tables = process.argv.includes('--include-users') ? BRIDGE_TABLES : BRIDGE_TABLES.filter(name => name !== 'users');
const outDir = resolve(here, '..', 'migrate', 'raw');

if (!key) { console.error('defina BRIDGE_KEY no .env da máquina'); process.exit(2); }

const response = await fetch(`${origin}/functions/v1/app/api/bridge/dump`, {
  method: 'POST',
  // O gateway do Sites recusa POST sem Origin; o navegador manda isso sozinho, um script não.
  headers: { 'content-type': 'application/json', 'x-bridge-key': key, origin: origin },
  body: JSON.stringify({ tables }),
});
if (!response.ok) {
  console.error(`dump falhou: ${response.status}`, (await response.text()).slice(0, 200));
  process.exit(1);
}
const dump = await response.json();
const counts = tables.map(name => `${name}=${dump.tables?.[name]?.rows?.length ?? 0}`).join(' ');
console.log(`recebido de ${new URL(origin).host}: ${counts}`);
for (const name of tables) if (dump.tables?.[name]?.truncated) console.error(`aviso: ${name} veio truncada em 1000 linhas`);

await mkdir(outDir, { recursive: true });
for (const name of tables) {
  await writeFile(join(outDir, `${name}.json`), JSON.stringify(dump.tables?.[name]?.rows ?? []), { mode: 0o600 });
}
if (dry) { console.log('dry-run: nada escrito no banco'); process.exit(0); }

const backend = await createDbBackend({ connectionString: process.env.DATABASE_URL, schema, max: 1, statementTimeoutMs: 0 });
if (truncate) {
  const found = await backend.pool.query('SELECT table_name FROM information_schema.tables WHERE table_schema = $1', [schema]);
  if (found.rowCount) {
    await backend.pool.query(`TRUNCATE ${found.rows.map(r => `"${schema}"."${r.table_name}"`).join(', ')} RESTART IDENTITY CASCADE`);
  }
}

let total = 0;
for (const name of tables) {
  const rows = dump.tables?.[name]?.rows ?? [];
  let ok = 0;
  for (const [index, row] of rows.entries()) {
    const result = await backend.db.from(name).insert(row);
    if (result.error) {
      console.error(`falha em ${name}[${index}]:`, result.error, Object.keys(row).slice(0, 6).join(','));
      process.exitCode = 1;
      break;
    }
    ok++;
  }
  total += ok;
  console.log(`${name}: ${ok}/${rows.length}`);
}
console.log(`carga concluída: ${total} linhas em ${schema}`);
await backend.close();
