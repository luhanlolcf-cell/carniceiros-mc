import { BackendError } from './context.mjs';

const IDENT = /^[a-z_][a-z0-9_]{0,62}$/;
const DEFAULT_LIMIT = 1000;
const SCHEMA = 'app';

// O REST da plataforma devolve timestamps como string ISO; o app compara essas strings e faz Date.parse nelas.
// Sem estes parsers o driver entregaria Date e ordenações/versões de foto mudariam de comportamento.
function installTypeParsers(types) {
  types.setTypeParser(1114, v => v);
  types.setTypeParser(1184, v => (v == null ? v : new Date(v).toISOString()));
  types.setTypeParser(20, v => (v == null ? v : Number(v)));
  types.setTypeParser(1700, v => (v == null ? v : Number(v)));
}

export async function loadCatalog(pool, schema = SCHEMA) {
  const { rows } = await pool.query(
    'select table_name, column_name, data_type from information_schema.columns where table_schema = $1',
    [schema],
  );
  const catalog = new Map();
  for (const r of rows) {
    if (!catalog.has(r.table_name)) catalog.set(r.table_name, new Map());
    catalog.get(r.table_name).set(r.column_name, r.data_type);
  }
  return catalog;
}

const shapeError = error => {
  if (error instanceof BackendError) return { code: error.code, status: error.status };
  if (error?.code === '23505') return { code: 'duplicate_key', status: 409 };
  if (error?.code === '23503') return { code: 'foreign_key_violation', status: 409 };
  if (error?.code === '23502') return { code: 'missing_value', status: 400 };
  if (error?.code === '22P02') return { code: 'invalid_input', status: 400 };
  if (error?.code === '57014') return { code: 'database_timeout', status: 503 };
  return { code: 'database_unavailable', status: 503 };
};

const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

export function createDatabaseClient({ pool, catalog, schema = SCHEMA, defaultLimit = DEFAULT_LIMIT }) {
  const relation = table => `"${schema}"."${table}"`;
  // Toda identificação passa pelo catálogo lido do banco: nenhum nome vindo do código vira SQL sem existir na tabela.
  const column = (known, name) => {
    if (!IDENT.test(name) || !known.has(name)) throw new BackendError('invalid_column', 400);
    return name;
  };
  const quote = name => `"${name}"`;

  return {
    from(table) {
      if (!IDENT.test(table) || !catalog.has(table)) throw new BackendError('invalid_table', 400);
      const known = catalog.get(table);
      // O driver mandaria objeto JS como array Postgres; coluna json/jsonb tem que ir como texto JSON.
      const bind = (name, value) => (
        (known.get(name) === 'jsonb' || known.get(name) === 'json') && value !== null && typeof value === 'object'
          ? JSON.stringify(value)
          : value
      );
      const filters = [];
      const orderBy = [];
      let mode = 'read';
      let values = null;
      let conflict = null;
      let projection = null;
      let count = defaultLimit;

      const project = row => (projection ? Object.fromEntries(projection.map(c => [c, row[c]])) : { ...row });
      const finish = rows => {
        for (const [key, asc] of [...orderBy].reverse()) {
          rows = [...rows].sort((a, b) => cmp(a[key], b[key]) * (asc ? 1 : -1));
        }
        return rows.slice(0, count).map(project);
      };

      const query = {
        select(value) {
          if (typeof value === 'string' && value !== '*') {
            projection = value.split(',').map(part => part.trim()).filter(Boolean).map(name => column(known, name));
          }
          return query;
        },
        eq(key, value) { filters.push([column(known, key), value]); return query; },
        order(key, options = {}) { orderBy.push([column(known, key), options.ascending !== false]); return query; },
        limit(value) { const n = Number(value); if (Number.isSafeInteger(n) && n > 0) count = n; return query; },
        insert(value) { mode = 'insert'; values = value; return query; },
        insertIfAbsent(value, options) {
          mode = 'insert';
          values = value;
          conflict = String(options?.onConflict ?? '').split(',').map(part => part.trim()).filter(Boolean).map(name => column(known, name));
          if (!conflict.length) throw new BackendError('invalid_column', 400);
          return query;
        },
        update(value) { mode = 'update'; values = value; return query; },
        delete() { mode = 'delete'; return query; },
        then(fulfilled, rejected) { return run().then(fulfilled, rejected); },
      };

      const whereSql = params => filters.length
        ? ' where ' + filters.map(([name, value]) => { params.push(bind(name, value)); return `${quote(name)} = $${params.length}`; }).join(' and ')
        : '';

      async function statement() {
        const params = [];
        if (mode === 'insert') {
          const row = { ...(known.has('created_at') ? { created_at: new Date().toISOString() } : {}), ...values };
          if (known.has('id') && row.id === undefined) row.id = crypto.randomUUID();
          const entries = Object.entries(row).filter(([, value]) => value !== undefined);
          if (!entries.length) throw new BackendError('invalid_input', 400);
          const names = entries.map(([key]) => quote(column(known, key)));
          const marks = entries.map(([key, value]) => { params.push(bind(key, value)); return `$${params.length}`; });
          const skip = conflict ? ` on conflict (${conflict.map(quote).join(', ')}) do nothing` : '';
          const sql = `insert into ${relation(table)} (${names.join(', ')}) values (${marks.join(', ')})${skip} returning *`;
          return (await pool.query(sql, params)).rows;
        }
        if (mode === 'update') {
          const entries = Object.entries(values ?? {}).filter(([, value]) => value !== undefined);
          if (!entries.length) return (await pool.query(`select * from ${relation(table)}${whereSql(params)}`)).rows;
          const sets = entries.map(([key, value]) => { params.push(bind(key, value)); return `${quote(column(known, key))} = $${params.length}`; });
          const sql = `update ${relation(table)} set ${sets.join(', ')}${whereSql(params)} returning *`;
          return (await pool.query(sql, params)).rows;
        }
        if (mode === 'delete') {
          const sql = `delete from ${relation(table)}${whereSql(params)} returning *`;
          return (await pool.query(sql, params)).rows;
        }
        const selected = projection ? projection.map(name => `"${name}"`).join(', ') : '*';
        const order = orderBy.length
          ? ' order by ' + orderBy.map(([name, asc]) => `${quote(name)} ${asc ? 'asc' : 'desc'}`).join(', ')
          : '';
        const sql = `select ${selected} from ${relation(table)}${whereSql(params)}${order} limit ${count}`;
        return (await pool.query(sql, params)).rows;
      }

      async function run() {
        try {
          const rows = await statement();
          return { data: mode === 'read' ? rows.map(project) : finish(rows), error: null };
        } catch (error) {
          if (error instanceof BackendError) return { data: null, error: { code: error.code, status: error.status } };
          console.error('db_failure', table, mode, error?.code ?? error?.message);
          return { data: null, error: shapeError(error) };
        }
      }

      return query;
    },
  };
}

export async function createDbBackend({
  connectionString,
  schema = SCHEMA,
  max = 4,
  statementTimeoutMs = 8000,
  types,
} = {}) {
  const { default: pg, ...rest } = await import('pg');
  const driver = { Pool: pg?.Pool ?? rest.Pool, types: types ?? pg?.types ?? rest.types };
  installTypeParsers(driver.types);
  const pool = new driver.Pool({
    connectionString,
    max,
    application_name: 'carniceiros-app',
    statement_timeout: statementTimeoutMs,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
  });
  const catalog = await loadCatalog(pool, schema);
  if (!catalog.size) throw new Error(`schema "${schema}" não tem tabelas — rode apply-schema.mjs antes`);
  return { pool, catalog, db: createDatabaseClient({ pool, catalog, schema }), close: () => pool.end() };
}
