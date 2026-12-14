import { createCloudAgentsClient, ensureCloudResources, CloudAgentsError } from './cloud-agents.mjs';

// Escopo histórico do app: manter o valor para que o agente de comprovantes aprove o mesmo
// ambiente já provisionado (trocar a string criaria um segundo ambiente na nuvem).
const APPLICATION_SCOPE = 'carniceiros-central-flyer-v1';
const MODEL_PREFERENCE = ['ultimate'];
const LEASE_MS = 30_000;
const MAX_AI_IMAGE_BYTES = 700_000;

const FLYER_SYSTEM_PROMPT = [
  'Você é o leitor de panfletos do Carniceiros Moto Clube.',
  'Recebe a imagem de um panfleto/divulgação de evento e extrai os dados para a agenda do clube.',
  'Responda SOMENTE com um objeto JSON válido, sem markdown, sem cercas de código e sem texto extra.',
  'Campos do JSON: title (string, nome do evento), kind (string, um de: Festa, Passeio, Reunião, Evento externo, Open House, Outro),',
  'location (string, local/endereço/cidade), event_date (string YYYY-MM-DD), start_time (string HH:MM ou null),',
  'end_time (string HH:MM ou null), description (string, resumo curto em português com atrações/observações).',
  'Use null para qualquer campo que não esteja legível na imagem. Não invente dados. Datas no formato brasileiro devem ser convertidas para YYYY-MM-DD.',
].join(' ');

const FLYER_USER_PROMPT = 'Leia este panfleto e devolva apenas o JSON com os dados do evento para a agenda do clube.';

const RECEIPT_SYSTEM_PROMPT = [
  'Você é o leitor de comprovantes do Carniceiros Moto Clube.',
  'Recebe a imagem de um comprovante de pagamento (Pix, boleto, transferência ou recibo) de uma conta da sede, fotografado ou gerado a partir da primeira página de um PDF, e extrai os dados.',
  'Responda SOMENTE com um objeto JSON válido, sem markdown, sem cercas de código e sem texto extra.',
  'Campos do JSON: valor (número decimal em reais, ex.: 1850.90, ou null), vencimento (string YYYY-MM-DD da data de vencimento ou de pagamento da conta, ou null),',
  'pago (boolean, true apenas se o documento comprovam que o pagamento foi efetuado), pago_em (string YYYY-MM-DD da data do pagamento, ou null),',
  'favorecido (string, quem recebeu o pagamento, ou null), observacao (string curta em português, até 160 caracteres, dizendo o que o comprovante mostra).',
  'Converta datas brasileiras DD/MM/AAAA para YYYY-MM-DD e valores em reais para decimal sem separador de milhar.',
  'Use null para o que não estiver legível. Não invente dados.',
].join(' ');

const RECEIPT_USER_PROMPT = 'Leia este comprovante de pagamento e devolva apenas o JSON com valor, vencimento, pago, pago_em, favorecido e observacao.';

function toBase64(bytes) {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  return btoa(binary);
}
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

// Durable lease coordinator on app.ai_coordination.
// Serialization uses a unique-key insert; every protected write is fenced by
// (lease_owner, fence) so a superseded lease holder can never overwrite a successor.
function createCoordinator(db, BackendError) {
  const fail = (code, status) => { throw new BackendError(code, status); };
  const rows = result => { if (result.error) fail(result.error.code, result.error.status); return result.data; };
  async function readRow(key) {
    const found = rows(await db.from('ai_coordination').select('lock_key,record,lease_owner,lease_expires,fence').eq('lock_key', key).limit(1));
    return found?.[0] ?? null;
  }
  return {
    async withLock(key, callback) {
      const me = crypto.randomUUID();
      const now = Date.now();
      const inserted = rows(await db.from('ai_coordination').insertIfAbsent(
        { lock_key: key, record: null, lease_owner: me, lease_expires: String(now + LEASE_MS), fence: 1 },
        { onConflict: 'lock_key' },
      ).select('lock_key,fence'));
      let fence;
      if (inserted?.length) fence = Number(inserted[0].fence);
      else {
        const row = await readRow(key);
        if (!row) fail('ai_initialization_pending', 202);
        if (row.lease_owner && Number(row.lease_expires) > now) fail('ai_initialization_pending', 202);
        const next = Number(row.fence) + 1;
        const won = rows(await db.from('ai_coordination').update({ lease_owner: me, lease_expires: String(now + LEASE_MS), fence: next })
          .eq('lock_key', key).eq('fence', Number(row.fence)).select('lock_key,fence'));
        if (!won?.length) fail('ai_initialization_pending', 202);
        fence = next;
      }
      const lease = {
        async read() { const row = await readRow(key); return row?.record ?? null; },
        async write(record) {
          const written = rows(await db.from('ai_coordination').update({ record })
            .eq('lock_key', key).eq('lease_owner', me).eq('fence', fence).select('lock_key'));
          if (!written?.length) fail('ai_initialization_conflict', 409);
        },
        async assertHeld() {
          const row = await readRow(key);
          if (!row || row.lease_owner !== me || Number(row.fence) !== fence || Number(row.lease_expires) <= Date.now()) fail('ai_initialization_conflict', 409);
        },
      };
      try { return await callback(lease); }
      finally {
        try {
          await db.from('ai_coordination').update({ lease_owner: null, lease_expires: '0' })
            .eq('lock_key', key).eq('lease_owner', me).eq('fence', fence);
        } catch { /* release is best-effort; the lease also expires on its own */ }
      }
    },
  };
}

function normalizeExtraction(value) {
  if (!value || typeof value !== 'object') return null;
  const str = v => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 500) : null);
  const title = str(value.title);
  if (!title) return null;
  const kinds = ['Festa', 'Passeio', 'Reunião', 'Evento externo', 'Open House', 'Outro'];
  const date = /^\d{4}-\d{2}-\d{2}$/.test(value.event_date ?? '') ? value.event_date : null;
  const time = v => (/^\d{2}:\d{2}$/.test(v ?? '') ? v : null);
  return {
    title,
    kind: kinds.includes(value.kind) ? value.kind : 'Outro',
    location: str(value.location),
    event_date: date,
    start_time: time(value.start_time),
    end_time: time(value.end_time),
    description: str(value.description),
  };
}

const MAX_VALOR_CENTS = 50_000_000;

// O modelo pode devolver "1.850,90", "R$ 1850.90" ou número: tudo vira centavo inteiro.
function toCents(raw) {
  const number = typeof raw === 'number' ? raw
    : typeof raw === 'string' ? Number(raw.replace(/[^\d.,-]/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.'))
    : NaN;
  if (!Number.isFinite(number) || number <= 0) return null;
  const cents = Math.round(number * 100);
  return cents > MAX_VALOR_CENTS ? null : cents;
}

function normalizeReceipt(value) {
  if (!value || typeof value !== 'object') return null;
  const str = v => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 200) : null);
  const date = v => (/^\d{4}-\d{2}-\d{2}$/.test(v ?? '') ? v : null);
  const pago_em = date(value.pago_em);
  const valor_cents = toCents(value.valor);
  const pago = value.pago === true || value.pago === 'true' || value.pago === 1;
  // Sem valor e sem confirmação de pagamento não há o que lançar.
  if (valor_cents === null && !pago) return null;
  return {
    valor_cents,
    vencimento: date(value.vencimento) || pago_em,
    pago,
    pago_em,
    favorecido: str(value.favorecido),
    observacao: str(value.observacao),
  };
}

function extractAgentJson(items, normalize) {
  for (let i = items.length - 1; i >= 0; i--) {
    const event = items[i];
    if (event?.type !== 'agent.message' || !Array.isArray(event.content)) continue;
    const text = event.content.filter(block => block?.type === 'text' && typeof block.text === 'string').map(block => block.text).join('\n').trim();
    if (!text) continue;
    const cleaned = text.replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
    const start = cleaned.indexOf('{'), end = cleaned.lastIndexOf('}');
    if (start < 0 || end <= start) continue;
    try {
      const normalized = normalize(JSON.parse(cleaned.slice(start, end + 1)));
      if (normalized) return normalized;
    } catch { /* not the final JSON reply yet */ }
  }
  return null;
}

export function createClubAI({ db, BackendError, origin, getToken }) {
  const fail = (code, status) => { throw new BackendError(code, status); };
  const client = createCloudAgentsClient({ origin, getToken, timeoutMs: 30_000 });
  const coordinator = createCoordinator(db, BackendError);
  const bindings = new Map();

  async function selectModel() {
    const result = await client.request('/api/v1/cloud/models');
    const list = Array.isArray(result?.data) ? result.data : [];
    const enabled = list.filter(model => model && model.is_enabled !== false && typeof model.id === 'string');
    for (const preferred of MODEL_PREFERENCE) { const hit = enabled.find(model => model.id === preferred); if (hit) return hit.id; }
    if (enabled.length) return enabled[0].id;
    throw new CloudAgentsError('ai_model_unavailable', 503, 'not_sent');
  }

  async function ensureBinding({ purpose, name, system }) {
    const cached = bindings.get(purpose);
    if (cached) return cached;
    const model = await selectModel();
    const binding = await ensureCloudResources({
      client, coordinator, applicationScope: APPLICATION_SCOPE,
      agent: { name, model, system, tools: [], metadata: { app: 'carniceiros-central', purpose } },
      environment: { name: 'Carniceiros Central Ambiente', config: { type: 'cloud' } },
    });
    bindings.set(purpose, binding);
    return binding;
  }

  // One-shot extraction. When sessionId is provided the message is NOT resent;
  // the existing turn is reconciled by reading events (durable intent recovery).
  async function readImage({ agent, userPrompt, normalize, title, meta, sessionId, imageBytes, contentType, onSession, deadline }) {
    if (!sessionId && (!imageBytes || imageBytes.length === 0)) fail('invalid_input', 400);
    if (!sessionId && imageBytes.length > MAX_AI_IMAGE_BYTES) fail('ai_image_too_large', 413);
    const binding = await ensureBinding(agent);
    let sid = sessionId;
    if (!sid) {
      const session = await client.request('/api/v1/cloud/sessions', {
        method: 'POST',
        body: { agent: { type: 'agent', id: binding.agent.id }, environment_id: binding.environment_id, title, metadata: { app: 'carniceiros-central', ...meta } },
      });
      sid = session?.id;
      if (typeof sid !== 'string' || !sid) throw new CloudAgentsError('ai_response_invalid');
      await onSession(sid);
      await client.request(`/api/v1/cloud/sessions/${sid}/events`, {
        method: 'POST',
        body: { events: [{ type: 'user.message', content: [
          { type: 'text', text: userPrompt },
          { type: 'image', source: { type: 'base64', media_type: contentType, data: toBase64(imageBytes) },
        }] }] },
      });
    }
    while (Date.now() < deadline) {
      const result = await client.request(`/api/v1/cloud/sessions/${sid}/events?order=asc&limit=100`);
      const items = Array.isArray(result?.data) ? result.data : [];
      const extraction = extractAgentJson(items, normalize);
      if (extraction) return { sessionId: sid, extraction };
      await sleep(1500);
    }
    return { sessionId: sid, pending: true };
  }

  return {
    parseFlyer: ({ flyerId, ...rest }) => readImage({
      agent: { purpose: 'flyer-extraction', name: 'Carniceiros Leitor de Panfletos', system: FLYER_SYSTEM_PROMPT },
      userPrompt: FLYER_USER_PROMPT, normalize: normalizeExtraction,
      title: 'Leitura de panfleto', meta: { flyer: flyerId }, ...rest,
    }),
    readReceipt: ({ conta, ...rest }) => readImage({
      agent: { purpose: 'receipt-extraction', name: 'Carniceiros Leitor de Comprovantes', system: RECEIPT_SYSTEM_PROMPT },
      userPrompt: RECEIPT_USER_PROMPT, normalize: normalizeReceipt,
      title: 'Leitura de comprovante', meta: { conta }, ...rest,
    }),
  };
}
