// Canal interno de leitura para a máquina auto-hospedada (OCI) espelhar o banco do Sites.
// Não é rota de usuário: entra por chave secreta e morre antes de qualquer sessão.
const readEnv = name => { try { return globalThis.Deno?.env.get(name) ?? null; } catch { return null; } };

// ordem importa: quem tem chave estrangeira vem depois da tabela que ela aponta.
export const BRIDGE_TABLES = [
  'members', 'meetings', 'pauta_items', 'attendance', 'events', 'event_rsvp',
  'mensalidade', 'mensalidade_valores', 'contas', 'conta_notas', 'fiado_lancamentos', 'fiado_acertos',
  'estoque', 'flyers', 'ai_coordination', 'reminders', 'app_releases', 'users',
];
// Log do app e limiter não são dados do clube; session/cargo de senha não atravessam a rede.
const HIDDEN = {
  users: ['password_salt', 'password_hash', 'password_iterations', 'invite_digest', 'invite_expires'],
};
const PAGE_ROWS = 1000;

const equalBytes = (a, b) => {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (const [index, byte] of a.entries()) diff |= byte ^ b[index];
  return diff === 0;
};

// Comparar by-hash evita vazar o tamanho da chave e o tempo da comparação de string.
const keyMatches = async (given, expected) => {
  if (typeof given !== 'string' || !given) return false;
  const [mine, theirs] = await Promise.all([
    crypto.subtle.digest('SHA-256', new TextEncoder().encode(expected)),
    crypto.subtle.digest('SHA-256', new TextEncoder().encode(given)),
  ]);
  return equalBytes(new Uint8Array(mine), new Uint8Array(theirs));
};

export async function bridgeDump({ request, db, fail, secLog }) {
  const secret = readEnv('BRIDGE_KEY');
  if (!secret) fail('bridge_disabled', 404);
  if (!await keyMatches(request.headers.get('x-bridge-key'), secret)) {
    await secLog?.('bridge_denied', { ip: null, route: '/api/bridge/dump' });
    fail('bridge_denied', 403);
  }
  let body = {};
  try { body = await request.json(); } catch { body = {}; }
  const wanted = Array.isArray(body?.tables) && body.tables.length
    ? body.tables.filter(name => BRIDGE_TABLES.includes(name))
    : BRIDGE_TABLES;
  if (!wanted.length) fail('invalid_input', 400);

  const tables = {};
  for (const name of wanted) {
    const rows = await db.from(name).limit(PAGE_ROWS);
    if (rows.error) fail(rows.error.code ?? 'database_unavailable', rows.error.status ?? 503);
    const drop = HIDDEN[name];
    tables[name] = {
      rows: drop ? (rows.data ?? []).map(row => Object.fromEntries(Object.entries(row).filter(([key]) => !drop.includes(key)))) : rows.data ?? [],
      truncated: (rows.data ?? []).length >= PAGE_ROWS,
    };
  }
  await secLog?.('bridge_dump', { route: '/api/bridge/dump', detail: { tables: Object.keys(tables).map(name => `${name}:${tables[name].rows.length}`) } });
  return Response.json({ ok: true, generated_at: new Date().toISOString(), tables });
}
