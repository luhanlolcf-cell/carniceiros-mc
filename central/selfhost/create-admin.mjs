import './deno-shim.mjs';
import { readFile, writeFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { createDbBackend } from './db.mjs';
import { createAuth } from '../functions/auth.mjs';

const arg = name => {
  const at = process.argv.indexOf(`--${name}`);
  return at > -1 ? process.argv[at + 1] : null;
};

// Mesmo gerador do /api/auth/bootstrap: o hash sai do auth.mjs, nunca de uma cópia daqui.
const auth = createAuth({ db: null, fail: (code, status) => { throw Object.assign(new Error(code), { code, status }); } });

async function readPassword() {
  const generated = process.argv.includes('--generate');
  if (generated) {
    // Sem eco no chat nem no histórico do shell: a senha nasce e mora num arquivo 600 na própria máquina.
    const words = [];
    while (words.join('-').length < 14) words.push(randomBytes(6).toString('base64url'));
    return { password: words.join('-'), generated: true };
  }
  const file = arg('password-file');
  if (file) return { password: (await readFile(file, 'utf8')).trim(), generated: false };
  if (process.env.ADMIN_PASSWORD) return { password: process.env.ADMIN_PASSWORD, generated: false };
  throw new Error('informe a senha por ADMIN_PASSWORD, --password-file <arquivo> ou --generate');
}

const owner = arg('owner') ?? process.env.OWNER_ID ?? 'local-a';
const name = arg('name');
const emailArg = arg('email');
if (!name || !emailArg) throw new Error('uso: node create-admin.mjs --name <nome> --email <e-mail> [--owner <id>] [--generate|--password-file <arquivo>]');

const backend = await createDbBackend({
  connectionString: process.env.DATABASE_URL,
  schema: process.env.PGSCHEMA ?? 'app',
  max: 1,
  statementTimeoutMs: 0,
});
const pool = backend.pool;
const email = auth.email(emailArg);
const { password, generated } = await readPassword();
const checked = auth.password(password);
const hash = await auth.hashPassword(checked);
const now = new Date().toISOString();

const found = await pool.query('SELECT id, owner_id, level, status FROM app.users WHERE email = $1', [email]);
if (found.rowCount) {
  const id = found.rows[0].id;
  await pool.query(
    'UPDATE app.users SET password_salt = $2, password_hash = $3, password_iterations = $4, updated_at = $5 WHERE id = $1',
    [id, hash.salt, hash.hash, hash.iterations, now],
  );
  await pool.query('DELETE FROM app.sessions WHERE user_id = $1', [id]);
  console.log(`senha redefinida para ${email} (sessões antigas derrubadas)`);
} else {
  const id = crypto.randomUUID();
  await pool.query(
    `INSERT INTO app.users (id, owner_id, name, email, level, status, password_salt, password_hash, password_iterations, created_at, updated_at)
     VALUES ($1, $2, $3, $4, 'admin', 'ativo', $5, $6, $7, $8, $8)`,
    [id, owner, name, email, hash.salt, hash.hash, hash.iterations, now],
  );
  console.log(`admin ${email} criado (id ${id}, tenant ${owner})`);
}

if (generated) {
  const target = arg('save-password-to') ?? '.admin-password';
  await writeFile(target, password + '\n', { mode: 0o600 });
  console.log(`senha gerada gravada em ${target} — leia direto no terminal da máquina`);
}
const total = await pool.query('SELECT count(*)::int AS n FROM app.users');
console.log(`contas no banco: ${total.rows[0].n}`);
await backend.close();
