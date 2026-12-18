import { BackendError } from './context.mjs';

const b64 = bytes => Buffer.from(bytes).toString('base64');

// Modo offline: mesmas extrações de exemplo do harness local, para a suíte validar banco e arquivos
// sem depender da nuvem. Nunca é o modo de produção.
function fakeAI() {
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  return {
    async parseFlyer({ sessionId, onSession, deadline }) {
      const sid = sessionId || `sess_self_${Math.random().toString(36).slice(2, 10)}`;
      if (!sessionId && onSession) await onSession(sid);
      await wait(300);
      if (Date.now() > deadline) return { sessionId: sid, pending: true };
      const d = new Date();
      d.setDate(d.getDate() + 14);
      return {
        sessionId: sid,
        extraction: {
          title: 'Festa do Panfleto (exemplo offline)', kind: 'Festa',
          location: 'Local identificado no panfleto — exemplo offline', event_date: d.toISOString().slice(0, 10),
          start_time: '21:00', end_time: null,
          description: 'Extração de demonstração do backend auto-hospedado.',
        },
      };
    },
    async readReceipt({ conta, onSession }) {
      const sid = `sess_self_${Math.random().toString(36).slice(2, 10)}`;
      if (onSession) await onSession(sid);
      await wait(250);
      const [categoria, competencia] = String(conta || '').split('/');
      const base = { Aluguel: [185000, 5, 'Imobiliária Sede'], Água: [21480, 10, 'Companhia de Água'], Luz: [43900, 15, 'Concessionária de Energia'], Internet: [15990, 20, 'Provedor de Fibra'] }[categoria] || [10000, 1, 'Fornecedor'];
      const pago_em = `${competencia}-${String(base[1]).padStart(2, '0')}`;
      return {
        sessionId: sid,
        extraction: {
          valor_cents: base[0], vencimento: pago_em, pago: true, pago_em, favorecido: base[2],
          observacao: `Pix de ${categoria} confirmado em ${pago_em} para ${base[2]} (exemplo offline).`,
        },
      };
    },
  };
}

// Ponte com a função publicada na Qoder: a leitura por IA continua lá até existir chave própria de visão.
function bridgeAI({ endpoint, token, timeoutMs = 45_000 }) {
  if (!endpoint || !token) throw new Error('AI_MODE=bridge exige SITES_BRIDGE_URL e SITES_BRIDGE_TOKEN');
  async function call(kind, { sessionId, imageBytes, contentType, onSession, deadline, meta }) {
    const left = Math.min(Math.max(deadline - Date.now(), 2_000), timeoutMs);
    let response;
    try {
      response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
        body: JSON.stringify({
          kind,
          session_id: sessionId ?? null,
          image: imageBytes ? b64(imageBytes) : null,
          content_type: contentType ?? null,
          meta: meta ?? {},
        }),
        signal: AbortSignal.timeout(left),
      });
    } catch (error) {
      if (error?.name === 'TimeoutError') return { sessionId, pending: true };
      throw new BackendError('ai_service_unavailable', 503);
    }
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new BackendError(body?.error ?? 'ai_service_unavailable', response.status >= 500 ? 503 : 502);
    const sid = body?.session_id ?? sessionId ?? null;
    if (sid && !sessionId && onSession) await onSession(sid);
    if (body?.pending) return { sessionId: sid, pending: true };
    if (!body?.extraction) throw new BackendError('ai_service_unavailable', 503);
    return { sessionId: sid, extraction: body.extraction };
  }
  return {
    parseFlyer: ({ flyerId, ...rest }) => call('flyer', { ...rest, meta: { flyer: flyerId } }),
    readReceipt: ({ conta, ...rest }) => call('receipt', { ...rest, meta: { conta } }),
  };
}

export function createRuntimeAI({ mode = 'off', ...rest } = {}) {
  if (mode === 'bridge') return bridgeAI(rest);
  if (mode === 'fake') return fakeAI();
  return {
    async parseFlyer() { throw new BackendError('ai_not_configured', 503); },
    async readReceipt() { throw new BackendError('ai_not_configured', 503); },
  };
}
