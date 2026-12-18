import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const { default: pg } = await import('pg');
const schema = process.env.PGSCHEMA ?? 'app';
if (!/^[a-z_][a-z0-9_]{0,62}$/.test(schema)) {
  console.error(`PGSCHEMA inválido: ${schema}`);
  process.exit(2);
}
const skipCodes = new Set(['42P07', '42710', '42701', '42P16', '42P06', '42723']);
const file = process.argv.includes('--file')
  ? process.argv[process.argv.indexOf('--file') + 1]
  : fileURLToPath(new URL('./schema.sql', import.meta.url));

// Sem transação única: cada declaração tem seu savepoint, então uma tabela já existente não trava as demais.
// O schema.sql é escrito para "app"; aqui ele é reescrito para o schema alvo, que separa a carga de teste dos dados reais.
function statements(sql) {
  const body = sql
    .replace(/\bCREATE SCHEMA IF NOT EXISTS app\b/gi, `CREATE SCHEMA IF NOT EXISTS ${schema}`)
    .replace(/\bapp\./g, `${schema}.`)
    .split('\n')
    .filter(line => !line.trimStart().startsWith('--'))
    .join('\n');
  return body.split(';').map(part => part.trim()).filter(Boolean);
}

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 1, statement_timeout: 0 });
const sql = await readFile(file, 'utf8');
let applied = 0;
let skipped = 0;
for (const statement of statements(sql)) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SAVEPOINT st');
    await client.query(statement);
    await client.query('COMMIT');
    applied++;
  } catch (error) {
    await client.query('ROLLBACK');
    if (skipCodes.has(error?.code)) { skipped++; }
    else {
      console.error(`falha em: ${statement.split('\n')[0]}\n${error?.code ?? ''} ${error?.message ?? error}`);
      process.exitCode = 1;
      break;
    }
  } finally {
    client.release();
  }
}

const found = await pool.query(
  'SELECT table_name FROM information_schema.tables WHERE table_schema = $1 ORDER BY table_name',
  [schema],
);
console.log(`aplicadas=${applied} já-existentes=${skipped} tabelas=${found.rowCount}`);
if (!process.exitCode) console.log(found.rows.map(row => row.table_name).join(' '));
await pool.end();
