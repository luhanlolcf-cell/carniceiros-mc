import './deno-shim.mjs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createMemoryRuntime } from '../dev/local.mjs';
import { createDbBackend } from './db.mjs';
import { createStorageClient } from './storage.mjs';

// Carga os mesmos fixtures do harness de memória no Postgres auto-hospedado: a suíte de 752 asserções
// foi escrita contra esses dados, então a comparação só é justa com eles no banco.
const env = process.env;
const schemaName = env.PGSCHEMA ?? 'app';
const here = fileURLToPath(new URL('.', import.meta.url));
const owner = env.OWNER_ID ?? 'local-a';
const ORDER = [
  'members', 'meetings', 'pauta_items', 'attendance', 'events', 'event_rsvp', 'mensalidade', 'mensalidade_valores',
  'contas', 'conta_notas', 'fiado_lancamentos', 'fiado_acertos', 'estoque', 'flyers', 'ai_coordination',
  'reminders', 'app_releases', 'users', 'sessions', 'auth_limiter', 'audit_log', 'security_log',
];

if (owner !== 'local-a') console.log(`aviso: os fixtures assumem owner local-a (OWNER_ID=${owner})`);

const backend = await createDbBackend({
  connectionString: env.DATABASE_URL, schema: schemaName, max: 1, statementTimeoutMs: 0,
});
const storage = createStorageClient({
  root: env.STORAGE_ROOT ?? resolve(here, '..', '.storage-selfhost'),
  bucket: env.STORAGE_BUCKET ?? 'app',
  key: env.STORAGE_KEY,
});

const found = await backend.pool.query(
  'SELECT table_name FROM information_schema.tables WHERE table_schema = $1', [schemaName],
);
if (found.rowCount) {
  await backend.pool.query(`TRUNCATE ${found.rows.map(r => `"${schemaName}"."${r.table_name}"`).join(', ')} RESTART IDENTITY CASCADE`);
}

const runtime = createMemoryRuntime();
let linhas = 0;
for (const table of ORDER) {
  for (const row of runtime.tables[table] ?? []) {
    const result = await backend.db.from(table).insert(row);
    if (result.error) {
      console.error(`falha em ${table}:`, result.error, JSON.stringify(row).slice(0, 160));
      process.exitCode = 1;
      break;
    }
    linhas++;
  }
}
let objetos = 0;
for (const [path, meta] of runtime.objects) {
  await storage.importObject(path, meta.bytes, meta.type);
  objetos++;
}
console.log(`fixtures carregados: ${linhas} linhas, ${objetos} objetos`);
await backend.close();
