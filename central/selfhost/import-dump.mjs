import './deno-shim.mjs';
import { readdir, readFile } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDbBackend } from './db.mjs';

// Carga de um dump vindo do Sites dentro do Postgres auto-hospedado.
// Cada arquivo é a matriz `rows` que a ferramenta de leitura devolve ({ values: { col: { text_value: ... } } }).
const ORDER = [
  'members', 'users', 'meetings', 'pauta_items', 'attendance', 'events', 'event_rsvp',
  'mensalidade', 'mensalidade_valores', 'contas', 'conta_notas', 'fiado_lancamentos', 'fiado_acertos',
  'estoque', 'flyers', 'ai_coordination', 'reminders', 'app_releases',
];
// Credenciais nunca viajam no dump: quem chega do Sites redefine a senha pelo fluxo de convite.
const STRIP = { users: ['password_salt', 'password_hash', 'password_iterations'] };
const here = fileURLToPath(new URL('.', import.meta.url));
const dumpDir = resolve(here, '..', process.argv[2] ?? 'migrate');
const truncate = process.argv.includes('--truncate');
const dry = process.argv.includes('--dry-run');

const decode = cell => {
  if (cell === null || typeof cell !== 'object' || Array.isArray(cell)) return cell;
  for (const [key, value] of Object.entries(cell)) {
    if (!key.endsWith('_value')) continue;
    if (key === 'null_value') return null;
    if (key === 'bool_value') return Boolean(value);
    if (key === 'number_value' || key === 'int_value') return Number(value);
    if (key === 'json_value') return typeof value === 'string' ? JSON.parse(value) : value;
    return value;
  }
  return cell;
};

const files = (await readdir(dumpDir)).filter(name => name.endsWith('.json')).sort();
const wanted = ORDER.filter(table => files.some(name => basename(name, '.json') === table));
for (const name of files) {
  const table = basename(name, '.json');
  if (!wanted.includes(table)) console.error(`aviso: ${table} fora de ordem — carregue ${wanted.join(', ')} primeiro`);
}

const backend = await createDbBackend({
  connectionString: process.env.DATABASE_URL,
  schema: process.env.PGSCHEMA ?? 'app',
  max: 1, statementTimeoutMs: 0,
});

if (truncate) {
  const found = await backend.pool.query(
    'SELECT table_name FROM information_schema.tables WHERE table_schema = $1', [process.env.PGSCHEMA ?? 'app'],
  );
  if (found.rowCount) {
    const schema = process.env.PGSCHEMA ?? 'app';
    await backend.pool.query(`TRUNCATE ${found.rows.map(r => `"${schema}"."${r.table_name}"`).join(', ')} RESTART IDENTITY CASCADE`);
  }
}

let total = 0;
const linhasPorTabela = [];
for (const table of wanted) {
  const file = files.find(name => basename(name, '.json') === table);
  const raw = JSON.parse(await readFile(join(dumpDir, file), 'utf8'));
  const rows = (Array.isArray(raw) ? raw : raw.rows ?? []).map(entry => {
    const out = {};
    for (const [column, cell] of Object.entries(entry.values ?? entry)) {
      if ((STRIP[table] ?? []).includes(column)) continue;
      const value = decode(cell);
      if (value !== undefined) out[column] = value;
    }
    return out;
  });
  if (dry) {
    console.log(`${table}: ${rows.length} linhas no arquivo (dry-run)`);
    continue;
  }
  let ok = 0;
  for (const [index, row] of rows.entries()) {
    const result = await backend.db.from(table).insert(row);
    if (result.error) {
      console.error(`falha em ${table}[${index}]:`, result.error, JSON.stringify(row).slice(0, 200));
      process.exitCode = 1;
      break;
    }
    ok++;
  }
  total += ok;
  linhasPorTabela.push(`${table}=${ok}`);
  console.log(`${table}: ${ok}/${rows.length}`);
}
if (!dry) console.log(`migracao concluida: ${total} linhas — ${linhasPorTabela.join(' ')}`);
await backend.close();
