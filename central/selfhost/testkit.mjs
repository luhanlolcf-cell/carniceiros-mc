import { BackendError } from './context.mjs';

// Mesma superfície /__local do harness de memória, para a suíte de 752 asserções rodar contra Postgres real.
// Só existe quando TEST_CONTROLS=1; numa instalação de produção o servidor nem registra as rotas.
export function createTestKit({ pool, schema = 'app', ai }) {
  const state = { sentEmails: [], emailFail: false, emailConfigured: true, aiFail: false, failList: false, conflict: false };
  const quote = table => `"${schema}"."${table}"`;

  // Sem credencial nenhuma: o envio é capturado para as asserções de destinatário e conteúdo.
  const capturedEmail = {
    configured: () => state.emailConfigured,
    async send(messages) {
      if (state.emailFail) { state.emailFail = false; throw new BackendError('email_send_failed', 502); }
      for (const message of messages) state.sentEmails.push({ from: 'test@carniceiros.mc', ...message });
      return messages.length;
    },
  };

  const armed = handler => async args => {
    if (state.aiFail) { state.aiFail = false; throw new BackendError('ai_service_unavailable', 503); }
    return handler(args);
  };
  const capturedAI = { parseFlyer: armed(args => ai.parseFlyer(args)), readReceipt: armed(args => ai.readReceipt(args)) };

  return {
    state,
    email: capturedEmail,
    ai: capturedAI,
    // Dispara antes de chamar a aplicação, igual ao wrapper do harness.
    before: async ({ pathname, method }) => {
      if (state.failList && method === 'GET' && /\/api\/(members|meetings|events|flyers)$/.test(pathname)) {
        state.failList = false;
        throw new BackendError('database_unavailable', 503);
      }
      if (state.conflict && method === 'PATCH' && /\/api\/meetings\/[0-9a-f-]{36}$/.test(pathname)) {
        state.conflict = false;
        throw new BackendError('write_conflict', 409);
      }
    },
    emails: () => Response.json({ emails: state.sentEmails }),
    async control(body) {
      const action = body?.action;
      if (action === 'clear-emails') state.sentEmails = [];
      else if (action === 'email-fail') state.emailFail = true;
      else if (action === 'email-on') state.emailConfigured = true;
      else if (action === 'email-off') state.emailConfigured = false;
      else if (action === 'ai-fail') state.aiFail = true;
      else if (action === 'fail-list') state.failList = true;
      else if (action === 'conflict') state.conflict = true;
      else if (action === 'reset-limiter') await pool.query(`DELETE FROM ${quote('auth_limiter')}`);
      else if (action === 'semar') {
        if (typeof body.lock_key !== 'string' || !body.record) throw new BackendError('invalid_control', 400);
        const record = JSON.stringify(body.record);
        const updated = await pool.query(
          `UPDATE ${quote('ai_coordination')} SET record = $2::jsonb, fence = fence + 1, updated_at = now() WHERE lock_key = $1 RETURNING id`,
          [body.lock_key, record],
        );
        if (!updated.rowCount) {
          await pool.query(
            `INSERT INTO ${quote('ai_coordination')} (lock_key, record, lease_owner, lease_expires, fence) VALUES ($1, $2::jsonb, NULL, '0', 1)`,
            [body.lock_key, record],
          );
        }
      } else if (action === 'empty') {
        const found = await pool.query('SELECT table_name FROM information_schema.tables WHERE table_schema = $1', [schema]);
        if (found.rowCount) {
          const list = found.rows.map(row => quote(row.table_name)).join(', ');
          await pool.query(`TRUNCATE ${list} RESTART IDENTITY CASCADE`);
        }
        Object.assign(state, { sentEmails: [], emailFail: false, emailConfigured: true, aiFail: false, failList: false, conflict: false });
      } else throw new BackendError('invalid_control', 400);
      return Response.json({ ok: true, action });
    },
  };
}
