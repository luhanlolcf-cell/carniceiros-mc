// Dependency injection is only for local tests. index.ts retains Deno.serve.
// This module never consumes owner IDs, object paths or DB tokens from clients.

import { meetingAtaMessage, notifyEventCreated, notifyMeetingAta, notifyPresenceChange, notifyRsvpChange, sendAgendaList, agendaJanelaLegenda, sendAgendaJanelaTexto, sendDocument, sendEventRecap, sendImage, sendInviteWhatsApp, sendMeetingAta, sendReminder, normalizePhone, contasGroup, agenda2027Group } from './whatsapp.mjs';
import { isValidEmail, eventEmail, agendaEmail } from './email.mjs';
import { createAuth } from './auth.mjs';
import { sniffImageType } from './receiptImage.mjs';
import { calcularResumo, competenciaHoje, legendaResumo, MENSALIDADE_DESDE, MENSALIDADE_PADRAO_CENTS, renderResumoPng, shiftCompetencia as shiftMes, valoresEmVigor } from './mensalidadeResumo.mjs';
import { calcularRelatorio, legendaRelatorio, nomeRelatorio, renderRelatorioXlsx } from './mensalidadeRelatorio.mjs';
import { bridgeDump } from './bridge.mjs';

const MEETING_KINDS = ['Ordinária', 'Extraordinária', 'Emergencial', 'Diretoria'];
const MEETING_STATUS = ['agendada', 'em_andamento', 'encerrada', 'cancelada'];
const PAUTA_STATUS = ['pendente', 'em_discussao', 'aprovado', 'rejeitado', 'adiado'];
const ATTENDANCE_STATUS = ['pendente', 'presente', 'ausente', 'justificado'];
const EVENT_KINDS = ['Festa', 'Passeio', 'Reunião', 'Evento externo', 'Open House', 'Outro'];
const RSVP_STATUS = ['confirmado', 'ausente'];
// Presença real conferida pela liderança depois do evento: é diferente de "avisou que vai".
const PRESENCA_REAL = ['foi', 'nao_foi'];
// O membro avisa ou se justifica até 1 hora antes do evento; depois disso o RSVP dele trava.
const RSVP_LOCK_MS = 60 * 60 * 1000;
// O membro marca a própria presença na agenda só com estes dois estados.
const PRESENCE_STATUS = ['presente', 'ausente'];
// A janela que o grupo AGENDA 2027 recebe: os próximos compromissos do clube, reeditada quando um deles passa.
const JANELA_AGENDA = 4;
// O runtime é UTC: o "hoje" da agenda é o dia de Brasília, senão o evento do dia sai da janela de madrugada.
const hojeSP = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
// A ausência de reunião é obrigada a trazer o motivo escrito pelo próprio membro.
const JUSTIFICATIVA_MAX = 280;
const MENSALIDADE_STATUS = ['pago', 'pendente', 'atrasado', 'isento'];
const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const CONTAS_CATEGORIAS = ['Aluguel', 'Água', 'Luz', 'Internet'];
const CONTAS_STATUS = ['pendente', 'pago', 'atrasado', 'isento'];
// Comprovante aceita foto do recibo e PDF; o tipo é lido do objeto gravado, nunca do cliente.
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const RECEIPT_TYPES = new Map([['image/jpeg', 'jpg'], ['image/png', 'png'], ['image/webp', 'webp'], ['application/pdf', 'pdf']]);
const RECEIPT_MAX_BYTES = 5 * 1024 * 1024;
// URL do comprovante usa slug sem acento: caminho estável, sem codificação no navegador.
const CONTAS_SLUG = { aluguel: 'Aluguel', agua: 'Água', luz: 'Luz', internet: 'Internet' };
const MEMBER_CARGOS = ['DIRETORIA', 'CONSELHO', 'GERAL'];
const MEMBER_FUNCOES = ['PRESIDENTE', 'VICE PRESIDENTE', 'SECRETARIO', 'FINANCEIRO', 'DISCIPLINA', 'MANUTENÇÃO', 'ESTOQUE', 'MENSALIDADE', 'CHAMADA'];
const MEMBER_PATCHES = ['FULL PATCH', 'HALF PATCH', 'PROSPECT'];
const MEMBER_FIELDS = 'id,name,nickname,cargo,funcao,patch,phone,email,active,mensalidade_cents,pode_fiado,created_at';
// Fiado do bar: quem acerta a conta do mês até a reunião paga só esta fração.
const FIADO_DESCONTO_PCT = 30;
const RSVP_FIELDS = 'id,event_id,member_id,status,justificativa,presenca_real,justificativa_tardia,created_at';

// Evento guarda data/hora literais do clube (Curitiba: UTC-3, sem horário de verão desde 2019).
// Sem hora cadastrada o dia começa à meia-noite, e é esse o instante usado para a trava e a conferência.
function eventInstant(evt) {
  const date = typeof evt?.event_date === 'string' ? evt.event_date : '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const time = String(evt?.start_time ?? '').slice(0, 5);
  const hhmm = /^\d{2}:\d{2}$/.test(time) ? time : '00:00';
  const ms = Date.parse(`${date}T${hhmm}:00-03:00`);
  return Number.isFinite(ms) ? ms : null;
}

export function application({ db, storage, ai, email, apk, requireUser, BackendError }) {
  const uuid = v => typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
  const fail = (code, status) => { throw new BackendError(code, status); };
  const auth = createAuth({ db, fail });
  const rows = result => { if (result.error) fail(result.error.code, result.error.status); return result.data; };
  // O log é consequência da ação, nunca pré-requisito: se o insert falhar, a escrita do clube continua valendo.
  const audit = async (u, action, entity, entityId, detail) => {
    try {
      await db.from('audit_log').insert({
        id: crypto.randomUUID(), owner_id: u.id, actor_id: u.uid, actor_name: u.name,
        action, entity, entity_id: entityId ?? null,
        detail: detail ? JSON.parse(JSON.stringify(detail)) : null,
        created_at: new Date().toISOString(),
      });
    } catch { /* clube sem tabela de auditoria não pode perder a operação */ }
  };
  // Credencial inválida, trava e negação de permissão. Só identificadores: sem senha, token ou texto livre.
  const secLog = async (evt, { email: address, userId, ip, route: via, client, detail } = {}) => {
    try {
      await db.from('security_log').insert({
        id: crypto.randomUUID(), event: evt, email: address ?? null, user_id: userId ?? null,
        ip: ip ?? null, route: via ?? null, client: client ?? null,
        detail: detail ? JSON.parse(JSON.stringify(detail)) : null,
        created_at: new Date().toISOString(),
      });
    } catch { /* a negação já está decidida: o registro é acessórios */ }
  };
  // O gateway nem sempre entrega x-forwarded-for às Functions: tenta as outras cabeças de origem antes de registrar nulo.
  const clientIp = request => request.headers.get('x-forwarded-for')
    || request.headers.get('x-real-ip')
    || request.headers.get('cf-connecting-ip')
    || null;
  // O que mudou, não o valor: controle de versão e carimbo de tempo não são informação de auditoria.
  const fieldNames = patch => Object.keys(patch).filter(k => k !== 'updated_at' && k !== 'version');
  const text = (v, max, required = false) => {
    if (v === null || v === undefined) { if (required) fail('invalid_input', 400); return null; }
    if (typeof v !== 'string') fail('invalid_input', 400);
    const t = v.trim();
    if (required && !t) fail('invalid_input', 400);
    if (t.length > max) fail('invalid_input', 400);
    return t || null;
  };
  const oneOf = (v, list, fallback) => (typeof v === 'string' && list.includes(v) ? v : fallback);
  // Cargo/função/patch vêm de listas fixas: valor inválido é erro, não um cargo silencioso que muda a permissão.
  const pick = (v, list, fallback) => {
    if (v === null || v === undefined || v === '') return fallback;
    if (typeof v !== 'string' || !list.includes(v)) fail('invalid_input', 400);
    return v;
  };
  const memberEmail = v => {
    const t = text(v, 160);
    if (t === null) return null;
    const lower = t.toLowerCase();
    if (!isValidEmail(lower)) fail('invalid_email', 400);
    return lower;
  };
  const isDate = v => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));
  const isCompetencia = v => typeof v === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(v);
  // Valores entram em centavos inteiros: evita arredondamento de ponto flutuante no relatório.
  const cents = v => {
    if (v === null || v === undefined) return null;
    if (!Number.isInteger(v) || v < 0 || v > 50_000_000) fail('invalid_input', 400);
    return v;
  };
  const isTime = v => v === null || v === undefined ? null : (typeof v === 'string' && /^\d{2}:\d{2}$/.test(v) ? v : fail('invalid_input', 400));
  const iso = v => {
    if (typeof v !== 'string' || v.length > 40) fail('invalid_input', 400);
    const d = new Date(v);
    if (Number.isNaN(d.getTime())) fail('invalid_input', 400);
    return d.toISOString();
  };
  async function input(request) {
    if (!request.headers.get('content-type')?.startsWith('application/json')) fail('invalid_input', 400);
    const reader = request.body?.getReader(); if (!reader) fail('invalid_input', 400);
    let size = 0; const chunks = [];
    try { while (true) { const { done, value } = await reader.read(); if (done) break; size += value.length; if (size > 16384) { await reader.cancel(); fail('payload_too_large', 413); } chunks.push(value); } }
    finally { reader.releaseLock(); }
    const bytes = new Uint8Array(size); let offset = 0; for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
    try { return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)); } catch { fail('invalid_input', 400); }
  }
  async function owned(table, id, user, cols = 'id,owner_id') {
    const found = rows(await db.from(table).select(cols).eq('id', id).eq('owner_id', user.id).limit(1));
    if (!found?.length) fail('not_found', 404);
    return found[0];
  }
  async function createIdempotent(table, id, user, fields, cols) {
    if (!uuid(id)) fail('invalid_input', 400);
    const inserted = rows(await db.from(table).insertIfAbsent({ id, owner_id: user.id, ...fields }, { onConflict: 'id' }).select(cols));
    if (inserted?.length) return { row: inserted[0], created: true };
    const existing = rows(await db.from(table).select(cols).eq('id', id).eq('owner_id', user.id).limit(1));
    if (!existing?.length) fail('idempotency_conflict', 409);
    return { row: existing[0], created: false };
  }
  async function readBytes(response, maxBytes) {
    const reader = response.body.getReader(); const chunks = []; let size = 0;
    try {
      while (true) { const { done, value } = await reader.read(); if (done) break; size += value.byteLength; if (size > maxBytes) fail('invalid_upload', 422); chunks.push(value); }
    } finally { reader.releaseLock(); }
    const bytes = new Uint8Array(size); let offset = 0; for (const c of chunks) { bytes.set(c, offset); offset += c.length; }
    return bytes;
  }
  async function verifyImage(response) {
    const type = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
    if (!response.ok || !response.body || !IMAGE_TYPES.includes(type)) {
      await response.body?.cancel().catch(() => {}); fail('invalid_upload', 422);
    }
    const bytes = await readBytes(response, 2 * 1024 * 1024);
    if (bytes.length === 0) fail('invalid_upload', 422);
    return { bytes, type };
  }
  async function verifyReceipt(response) {
    const type = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
    if (!response.ok || !response.body || !RECEIPT_TYPES.has(type)) {
      await response.body?.cancel().catch(() => {}); fail('invalid_receipt', 422);
    }
    const bytes = await readBytes(response, RECEIPT_MAX_BYTES);
    if (bytes.length === 0) fail('invalid_receipt', 422);
    return { bytes, type };
  }

  // Origem do WebView nativo (Capacitor serve o bundle local em https://localhost). Só essas origens recebem CORS.
  const NATIVE_ORIGINS = new Set(['https://localhost', 'http://localhost']);
  const withCors = (request, response) => {
    const origin = request.headers.get('origin');
    if (!origin || !NATIVE_ORIGINS.has(origin)) return response;
    response.headers.set('access-control-allow-origin', origin);
    response.headers.set('access-control-allow-credentials', 'true');
    response.headers.append('vary', 'origin');
    return response;
  };

  const route = async ctx => {
    const request = ctx.request;
    const pathname = new URL(request.url).pathname;
    const match = pathname.match(/^\/(?:functions\/v1\/)?(?:app|app-d[0-9a-f]{32})(\/.*)?$/);
    if (!match) fail('not_found', 404);
    const path = match[1] || '/';
    const method = request.method;
    // O fetch nativo do Capacitor não faz pré-voo; isto cobre o caminho de reserva (fetch do WebView).
    if (method === 'OPTIONS') {
      if (!NATIVE_ORIGINS.has(request.headers.get('origin') ?? '')) fail('forbidden', 403);
      return new Response(null, { status: 204, headers: { 'access-control-allow-headers': 'authorization,content-type', 'access-control-allow-methods': 'GET,POST,PATCH,PUT,DELETE', 'access-control-max-age': '600' } });
    }
    if (path === '/api/health' && method === 'GET') return Response.json({ ok: true });
    // Espelho auto-hospedado: a chave interna substitui a sessão e a rota morre antes do gate de usuário.
    if (path === '/api/bridge/dump' && method === 'POST') return await bridgeDump({ request, db, fail, secLog });
    const photoVersion = a => (a.photo_path && a.updated_at ? Math.floor(Date.parse(a.updated_at) / 1000) || null : null);
    const meOf = a => ({ id: a.id, name: a.name, email: a.email ?? null, level: a.level, member_id: a.member_id ?? null, has_photo: !!a.photo_path, photo_version: photoVersion(a) });
    // O binário sempre sai do photo_path gravado na linha: o cliente nunca informa caminho de objeto.
    const photoResponse = async a => {
      if (!a?.photo_path) return null;
      const downloaded = await storage.download(a.photo_path);
      const type = downloaded.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
      if (!downloaded.ok || !downloaded.body || !IMAGE_TYPES.includes(type)) {
        await downloaded.body?.cancel().catch(() => {}); return null;
      }
      return new Response(downloaded.body, { headers: { 'content-type': type, 'cache-control': 'private, max-age=300', vary: 'cookie' } });
    };
    const cookie = (response, session) => { response.headers.set('set-cookie', auth.sessionCookie(request, session.token, session.maxAge)); return response; };
    // Sessão de aparelho: sem cookie (o WebView não carrega o __Host- de outro site); o token vai no corpo e o app envia no header.
    const issued = (response, session, body) => (session.client === 'apk'
      ? Response.json({ ...body, token: session.token, expires_at: session.expiresAt }, { status: response.status })
      : cookie(response, session));

    // ---- Application auth (public) ----
    if (path === '/api/auth/state' && method === 'GET') {
      const existing = rows(await db.from('users').select('id').limit(1));
      return Response.json({ bootstrap: existing.length === 0 && !!ctx.user });
    }
    if (path === '/api/auth/bootstrap' && method === 'POST') {
      const platform = requireUser(ctx);
      const existing = rows(await db.from('users').select('id').limit(1));
      if (existing.length) fail('bootstrap_closed', 409);
      await auth.consume('bootstrap', auth.clientKey(request));
      const body = await input(request);
      const name = text(body?.name, 120, true);
      const email = auth.email(body?.email);
      const password = auth.password(body?.password);
      if (rows(await db.from('users').select('id').eq('email', email).limit(1)).length) fail('email_taken', 409);
      const hash = await auth.hashPassword(password);
      const id = crypto.randomUUID(); const now = new Date().toISOString();
      rows(await db.from('users').insert({ id, owner_id: platform.id, name, email, level: 'admin', status: 'ativo', password_salt: hash.salt, password_hash: hash.hash, password_iterations: hash.iterations, created_at: now, updated_at: now }));
      const session = await auth.createSession(id, Date.now(), body?.client === 'apk' ? 'apk' : 'web');
      const profile = { id, name, email, level: 'admin', member_id: null, has_photo: false, photo_version: null };
      await audit({ id: platform.id, uid: id, name }, 'login', 'user', id, { first_account: true });
      return issued(Response.json(profile, { status: 201 }), session, profile);
    }
    if (path === '/api/auth/login' && method === 'POST') {
      const body = await input(request);
      const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
      const ip = clientIp(request), client = body?.client === 'apk' ? 'apk' : 'web';
      try { await auth.consume('login', `${auth.clientKey(request)}:${email}`); }
      catch (error) { if (error?.code === 'rate_limited') await secLog('rate_limited', { email, ip, route: path, client }); throw error; }
      const password = typeof body?.password === 'string' ? body.password : '';
      const found = rows(await db.from('users').select('id,owner_id,name,email,level,status,member_id,photo_path,updated_at,password_salt,password_hash,password_iterations').eq('email', email).limit(1));
      const account = found[0];
      const okPassword = account
        ? await auth.verifyPassword(password, { salt: account.password_salt, hash: account.password_hash, iterations: account.password_iterations })
        : await auth.verifyDummy(password);
      // E-mail e senha errados são um só evento: a resposta nunca diz qual dos dois falhou.
      if (!account || !okPassword) { await secLog('login_failed', { email, ip, route: path, client }); fail('invalid_credentials', 401); }
      if (account.status === 'pendente') fail('invite_pending', 403);
      if (account.status !== 'ativo') { await secLog('login_blocked', { email, userId: account.id, ip, route: path, client }); fail('account_blocked', 403); }
      const session = await auth.createSession(account.id, Date.now(), client);
      await audit({ id: account.owner_id, uid: account.id, name: account.name }, 'login', 'user', account.id, null);
      return issued(Response.json(meOf(account)), session, meOf(account));
    }
    if (path === '/api/auth/invite' && method === 'GET') {
      await auth.consume('invite', auth.clientKey(request));
      const token = new URL(request.url).searchParams.get('token') || '';
      if (!/^[A-Za-z0-9_-]{43}$/.test(token)) fail('invite_invalid', 400);
      const found = rows(await db.from('users').select('id,name,email,status,invite_expires').eq('invite_digest', await auth.sha256Hex(token)).limit(1));
      const account = found[0];
      if (!account || account.status !== 'pendente' || Date.parse(account.invite_expires) <= Date.now()) fail('invite_invalid', 400);
      return Response.json({ name: account.name, email: account.email ?? null });
    }
    if (path === '/api/auth/accept-invite' && method === 'POST') {
      const body = await input(request);
      await auth.consume('invite', auth.clientKey(request));
      const token = typeof body?.token === 'string' ? body.token : '';
      if (!/^[A-Za-z0-9_-]{43}$/.test(token)) fail('invite_invalid', 400);
      const digest = await auth.sha256Hex(token);
      const found = rows(await db.from('users').select('id,name,email,level,status,member_id,invite_expires').eq('invite_digest', digest).limit(1));
      const account = found[0];
      if (!account || account.status !== 'pendente' || Date.parse(account.invite_expires) <= Date.now()) fail('invite_invalid', 400);
      const email = account.email ? account.email : auth.email(body?.email);
      if (!account.email && rows(await db.from('users').select('id').eq('email', email).limit(1)).length) fail('email_taken', 409);
      const hash = await auth.hashPassword(auth.password(body?.password));
      const now = new Date().toISOString();
      const updated = rows(await db.from('users').update({ email, password_salt: hash.salt, password_hash: hash.hash, password_iterations: hash.iterations, status: 'ativo', invite_digest: null, invite_expires: null, updated_at: now }).eq('id', account.id).eq('invite_digest', digest).select('id'));
      if (!updated.length) fail('invite_invalid', 400);
      const session = await auth.createSession(account.id);
      return cookie(Response.json(meOf({ ...account, email })), session);
    }
    if (path === '/api/auth/logout' && method === 'POST') {
      const sess = await auth.validateSession(request);
      if (sess.state === 'valid') await auth.revokeSession(sess.session.digest);
      const response = Response.json({ ok: true });
      response.headers.set('set-cookie', auth.clearSessionCookie(request));
      return response;
    }

    // ---- App session: business data stays club-scoped via owner_id ----
    const sess = await auth.validateSession(request);
    if (sess.state !== 'valid') fail('login_required', 401);
    const account = rows(await db.from('users').select('id,owner_id,name,email,level,status,member_id,photo_path,updated_at').eq('id', sess.session.userId).limit(1))[0];
    if (!account || account.status !== 'ativo') fail('login_required', 401);
    const user = { id: account.owner_id, uid: account.id, name: account.name, email: account.email, level: account.level, member_id: account.member_id };
    // Toda negação de permissão é registrada antes do 403: o guard diz qual lista de acesso recusou.
    const deny = async guard => {
      await secLog('forbidden', {
        userId: user.uid, email: user.email, ip: clientIp(request), client: sess.session.client,
        route: path, detail: { guard }
      });
      fail('forbidden', 403);
    };
    const edit = async () => { if (user.level !== 'admin') await deny('edit'); };
    // Um lookup do membro por requisição alimenta todos os guards: /api/me consulta os três de uma vez.
    const factsMemo = { facts: undefined };
    const memberFacts = async () => {
      if (factsMemo.facts === undefined) {
        factsMemo.facts = user.member_id
          ? rows(await db.from('members').select('cargo,funcao,pode_fiado').eq('id', user.member_id).eq('owner_id', user.id).limit(1))[0] ?? null
          : null;
      }
      return factsMemo.facts;
    };
    const cargoOf = async () => (await memberFacts())?.cargo ?? '';
    // Conselho/diretoria podem ADICIONAR eventos e panfletos; o resto segue só admin.
    const agendaAllowed = async () => user.level === 'admin' || ['DIRETORIA', 'CONSELHO'].includes(await cargoOf());
    const agenda = async () => { if (!(await agendaAllowed())) await deny('agenda'); };
    // Mensalidade: todos os logados veem; edita o admin ou quem tem a função de MENSALIDADE.
    const mensalidadeAllowed = async () => user.level === 'admin' || (await memberFacts())?.funcao === 'MENSALIDADE';
    const mensalidadeEdit = async () => { if (!(await mensalidadeAllowed())) await deny('mensalidade'); };
    // Contas do clube (aluguel, água, luz, internet): só a diretoria e a administração.
    const contasAllowed = async () => user.level === 'admin' || (await cargoOf()) === 'DIRETORIA';
    const contas = async () => { if (!(await contasAllowed())) await deny('contas'); };
    // Estoque: qualquer membro logado consulta; cadastram a diretoria, o conselho e a administração.
    const estoqueAllowed = async () => user.level === 'admin' || ['DIRETORIA', 'CONSELHO'].includes(await cargoOf());
    const estoqueEdit = async () => { if (!(await estoqueAllowed())) await deny('estoque'); };
    // Conferir quem realmente foi ao evento: administração, diretoria e quem tem a função CHAMADA.
    const chamadaAllowed = async () => user.level === 'admin' || (await cargoOf()) === 'DIRETORIA' || (await memberFacts())?.funcao === 'CHAMADA';
    const chamada = async () => { if (!(await chamadaAllowed())) await deny('chamada'); };
    // Fiado do bar: o cadastro é da pessoa do bar (marcada no membro), não da diretoria inteira.
    const fiadoAllowed = async () => user.level === 'admin' || (await memberFacts())?.pode_fiado === true;
    const fiado = async () => { if (!(await fiadoAllowed())) await deny('fiado'); };
    // E-mail da agenda: best-effort, opt-in (sem chave/remetente configurados, não envia).
    const emailRecipients = async () => {
      const actives = rows(await db.from('members').select('email').eq('owner_id', user.id).eq('active', true).limit(1000));
      const seen = new Set(), recipients = [];
      for (const m of actives) {
        const addr = typeof m.email === 'string' ? m.email.trim().toLowerCase() : '';
        if (!isValidEmail(addr) || seen.has(addr)) continue;
        seen.add(addr); recipients.push(addr);
      }
      return recipients;
    };
    const notifyMembersByEmail = async event => {
      if (!email || typeof email.configured !== 'function' || !email.configured()) return;
      const recipients = await emailRecipients();
      if (!recipients.length) return;
      const { subject, html, text } = eventEmail(event);
      await email.send(recipients.map(to => ({ to: [to], subject, html, text })));
    };
    // Reuniões agendadas/em andamento entram na agenda como itens "Reunião" (horário de Brasília).
    const meetingAgendaItems = async () => {
      const ms = rows(await db.from('meetings').select('id,title,kind,location,scheduled_at,status').eq('owner_id', user.id).order('scheduled_at', { ascending: true }).limit(200));
      const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
      return ms.filter(m => m.status === 'agendada' || m.status === 'em_andamento').map(m => {
        const p = Object.fromEntries(fmt.formatToParts(new Date(m.scheduled_at)).map(x => [x.type, x.value]));
        return { id: m.id, title: m.title, kind: 'Reunião', location: m.location, event_date: `${p.year}-${p.month}-${p.day}`, start_time: `${p.hour}:${p.minute}`, end_time: null };
      });
    };
    const agendaBroadcastList = async () => {
      const today = hojeSP();
      const evs = rows(await db.from('events').select('id,title,kind,location,meetup_location,meetup_time,event_date,start_time,end_time,fixado').eq('owner_id', user.id).order('event_date', { ascending: true }).limit(400));
      const mts = await meetingAgendaItems();
      return [...evs, ...mts].filter(e => e.event_date >= today)
        .sort((a, b) => a.event_date.localeCompare(b.event_date) || String(a.start_time || '').localeCompare(String(b.start_time || '')));
    };
    // Nomes de quem confirmou por evento: é o que a lista em texto e a imagem do grupo mostram juntos.
    const confirmadosDaAgenda = async () => {
      const confirmed = rows(await db.from('event_rsvp').select('event_id,member_id').eq('owner_id', user.id).eq('status', 'confirmado').limit(1000));
      const nameOf = Object.fromEntries(rows(await db.from('members').select('id,name').eq('owner_id', user.id).limit(300)).map(m => [m.id, m.name]));
      const confirmados = {};
      for (const r of confirmed) (confirmados[r.event_id] ||= []).push(nameOf[r.member_id] || '—');
      return confirmados;
    };
    // Lista + nomes confirmados: o mesmo corpo serve para o envio real e para a prova individual.
    const agendaBroadcast = async () => ({ list: await agendaBroadcastList(), confirmados: await confirmadosDaAgenda() });
    // ATA do grupo: os mesmos blocos que a sala de reunião mostra, montados na hora do encerramento.
    const meetingAta = async meetingId => {
      const m = await owned('meetings', meetingId, user, 'id,title,kind,location,scheduled_at,ata_abertura,ata_encerramento,ata_topicos');
      const [pauta, roster, attendance] = await Promise.all([
        db.from('pauta_items').select('title,description,discussion,decision,status').eq('meeting_id', meetingId).eq('owner_id', user.id).order('sort_order', { ascending: true }).limit(200),
        db.from('members').select('id,name,nickname').eq('owner_id', user.id).eq('active', true).order('name', { ascending: true }).limit(300),
        db.from('attendance').select('member_id,status,justificativa').eq('meeting_id', meetingId).eq('owner_id', user.id).limit(300),
      ]);
      return meetingAtaMessage({ meeting: m, pauta: rows(pauta), roster: rows(roster), attendance: rows(attendance) });
    };
    const flags = async () => ({ can_agenda: await agendaAllowed(), can_mensalidade: await mensalidadeAllowed(), can_contas: await contasAllowed(), can_estoque: await estoqueAllowed(), can_chamada: await chamadaAllowed(), can_fiado: await fiadoAllowed() });

    // Tick: dispara lembretes pendentes vencidos em toda requisição autenticada (o runtime é UTC, scheduled_at também).
    // Nunca bloqueia a resposta: falha de envio marca a linha como 'failed' e segue.
    const flushDueReminders = async () => {
      try {
        const now = new Date().toISOString();
        const pending = rows(await db.from('reminders').select('id,phone,subject,message,scheduled_at').eq('owner_id', user.id).eq('status', 'pending').order('scheduled_at', { ascending: true }).limit(10));
        for (const r of pending.filter(x => x.scheduled_at <= now)) {
          if (!r.phone) { await db.from('reminders').update({ status: 'failed', error: 'sem_telefone' }).eq('id', r.id); continue; }
          try { await sendReminder(r.phone, r.subject, r.message); await db.from('reminders').update({ status: 'sent', sent_at: now }).eq('id', r.id); }
          catch (e) { await db.from('reminders').update({ status: 'failed', error: String(e?.message ?? 'send_error').slice(0, 120) }).eq('id', r.id); }
        }
      } catch { /* o lembrete atrasado tenta na próxima requisição */ }
    };
    await flushDueReminders();
    // ---- Resumo do ano (lógica da planilha): valores, quem pagou, quem deve, imagem e envio ao grupo Contas ----
    // A marca de "já enviado" por competência vive em app.ai_coordination (chave única = envio único).
    const MARCA_RESUMO = 'mensalidade_resumo';
    const marcaResumo = (competencia, sufixo = '') => `${MARCA_RESUMO}:${user.id}${sufixo}:${competencia}`;
    const lerMarca = async chave => rows(await db.from('ai_coordination').select('lock_key,record,fence').eq('lock_key', chave).limit(1))[0] ?? null;
    // Reservar a marca é disputado por inserção de chave única; quem chega depois só assume marca parada.
    const reservarMarca = async (chave, competencia, forcar) => {
      const reservado = { competencia, reservado_em: new Date().toISOString() };
      const inserida = rows(await db.from('ai_coordination').insertIfAbsent(
        { lock_key: chave, record: reservado, lease_owner: null, lease_expires: '0', fence: 1 }, { onConflict: 'lock_key' }).select('lock_key'));
      if (inserida?.length) return { cerca: 1, anterior: null };
      const atual = await lerMarca(chave);
      if (!atual || (!forcar && atual.record?.enviado_em)) return null;
      // Envio em curso há pouco tempo é de outro pedido; falha antiga espera 6 horas para tentar de novo.
      const paradoEm = atual.record?.falhou_em ?? atual.record?.reservado_em;
      if (!forcar && paradoEm && Date.now() - Date.parse(paradoEm) < (atual.record?.falhou_em ? 6 * 60 * 60 * 1000 : 10 * 60 * 1000)) return null;
      const cerca = Number(atual.fence) + 1;
      const assumida = rows(await db.from('ai_coordination').update({ record: reservado, fence: cerca }).eq('lock_key', chave).eq('fence', Number(atual.fence)).select('lock_key'));
      return assumida?.length ? { cerca, anterior: atual.record ?? null } : null;
    };
    const concluirMarca = async (chave, cerca, record) => {
      rows(await db.from('ai_coordination').update({ record }).eq('lock_key', chave).eq('fence', cerca).select('lock_key'));
    };
    // A imagem boa do grupo é desenhada no app (fonte certa, brasão, valores do ano). Quando quem acessa
    // mexe na planilha, o servidor marca uma tarefa e espera: `pedido_app_em` não trava envio nenhum.
    // Se ninguém assumir em 10 minutos, o próximo acesso manda o PNG do servidor para o mês não furar.
    const emCurso = registro => !!registro?.reservado_em && Date.now() - Date.parse(registro.reservado_em) < 10 * 60 * 1000;
    const falhaRecente = registro => !!registro?.falhou_em && Date.now() - Date.parse(registro.falhou_em) < 6 * 60 * 60 * 1000;
    const tarefaLivre = registro => !registro?.enviado_em && !emCurso(registro) && !falhaRecente(registro);
    const tarefaVencida = registro => !!registro?.pedido_app_em && Date.now() - Date.parse(registro.pedido_app_em) > 10 * 60 * 1000;
    const marcarTarefaApp = async (chave, competencia) => {
      const atual = await lerMarca(chave);
      if (!tarefaLivre(atual?.record)) return false;
      if (atual?.record?.pedido_app_em) return true;
      const pedido = { competencia, pedido_app_em: new Date().toISOString() };
      if (!atual) {
        const inserida = rows(await db.from('ai_coordination').insertIfAbsent(
          { lock_key: chave, record: pedido, lease_owner: null, lease_expires: '0', fence: 1 }, { onConflict: 'lock_key' }).select('lock_key'));
        return inserida?.length ? true : !!(await lerMarca(chave))?.record?.pedido_app_em;
      }
      rows(await db.from('ai_coordination').update({ record: pedido, fence: Number(atual.fence) + 1 })
        .eq('lock_key', chave).eq('fence', Number(atual.fence)).select('lock_key'));
      return true;
    };
    // Histórico do valor do clube: cada reajuste vale da competência dele em diante.
    const VALOR_COLS = 'id,competencia,valor_cents,observacao,created_by,created_at,updated_at';
    const valoresDoClube = async () => rows(await db.from('mensalidade_valores').select(VALOR_COLS).eq('owner_id', user.id).order('competencia', { ascending: true }).limit(240));
    const resumoDe = async (ano, mes) => {
      const [membros, lancamentos, valores] = await Promise.all([
        db.from('members').select('id,name,active,mensalidade_cents').eq('owner_id', user.id).eq('active', true).order('name', { ascending: true }).limit(300),
        db.from('mensalidade').select('member_id,competencia,status').eq('owner_id', user.id).order('competencia', { ascending: false }).limit(1000),
        valoresDoClube(),
      ]);
      return calcularResumo(rows(membros), rows(lancamentos), { ano, mes, valores });
    };
    // `imagem` é o JPEG desenhado no navegador (padrão do relatório). Sem ela, o servidor desenha o próprio PNG.
    // `opcoes.sufixo` separa as travas: o retrato parcial da reunião não come o resumo final do dia 1.
    const enviarResumo = async (competencia, automatico, forcar = false, imagem = null, opcoes = {}) => {
      const chave = marcaResumo(competencia, opcoes.sufixo ?? '');
      const reserva = await reservarMarca(chave, competencia, forcar);
      if (!reserva) return null;
      try {
        const resumo = await resumoDe(...competencia.split('-').map(Number));
        const grupoContas = contasGroup();
        if (!grupoContas) throw new Error('whatsapp_not_configured');
        const arquivo = imagem ? { bytes: imagem.bytes, nome: `mensalidades-${competencia}.jpg`, type: imagem.type }
          : { bytes: await renderResumoPng(resumo), nome: `mensalidades-${competencia}.png`, type: 'image/png' };
        await sendImage(grupoContas, arquivo.bytes, legendaResumo(resumo, { parcial: !!opcoes.parcial }), arquivo.nome, arquivo.type);
        const enviado = { competencia, enviado_em: new Date().toISOString(), automatico, por: user.name };
        await concluirMarca(chave, reserva.cerca, { competencia, ...enviado });
        await audit(user, 'mensalidade_resumo_enviado', 'mensalidade', competencia, { automatico, sufixo: opcoes.sufixo ?? null, com_imagem_do_app: !!imagem, pagaram: resumo.pagaram.length + resumo.isentos.length, devem: resumo.devem.length, emAbertoCents: resumo.emAbertoCents });
        // O primeiro envio manual arma o resumo automático do dia 1 dos próximos meses.
        rows(await db.from('ai_coordination').insertIfAbsent(
          { lock_key: marcaResumo('auto', ''), record: { armado_em: enviado.enviado_em, competencia }, lease_owner: null, lease_expires: '0', fence: 1 }, { onConflict: 'lock_key' }).select('lock_key'));
        return enviado;
      } catch (error) {
        await concluirMarca(chave, reserva.cerca, { competencia, enviado_em: reserva.anterior?.enviado_em ?? null, falhou_em: new Date().toISOString() }).catch(() => {});
        throw error;
      }
    };
    // Resumo automático: no primeiro acesso do mês, o grupo Contas recebe o resumo do mês que fechou.
    // Devolve a competência que o app deve desenhar e mandar (null = nada para o app fazer).
    const tickResumoMensal = async () => {
      let pendente = null;
      try {
        const anterior = shiftMes(competenciaHoje(), -1);
        const chave = marcaResumo(anterior);
        const [auto, marca] = await Promise.all([lerMarca(marcaResumo('auto', '')), lerMarca(chave)]);
        if (auto?.record && anterior >= auto.record.competencia && tarefaLivre(marca?.record)) {
          if (await mensalidadeAllowed() && !tarefaVencida(marca?.record) && await marcarTarefaApp(chave, anterior)) pendente = anterior;
          else await enviarResumo(anterior, true);
        }
      } catch { /* sem WhatsApp neste instante: o próximo acesso tenta de novo */ }
      try {
        const atual = competenciaHoje();
        const reuniao = await lerMarca(marcaResumo(atual, ':reuniao'));
        if (reuniao?.record?.pedido_app_em && tarefaVencida(reuniao.record)) {
          await enviarResumo(atual, true, false, null, { sufixo: ':reuniao', parcial: true });
        }
      } catch { /* o retrato tenta no próximo acesso */ }
      return pendente;
    };
    const resumoPendente = method === 'GET' && (path === '/api/me' || path === '/api/mensalidade') ? await tickResumoMensal() : null;

    // ---- Janela de compromissos do grupo AGENDA 2027 ----
    // A imagem é desenhada no app (mesmo modelo da planilha de mensalidades) e a trava é chaveada pela data do
    // primeiro compromisso mostrado: enquanto aquele dia não passa, a janela já está enviada. Passou, nasce outra
    // trava e o grupo recebe a agenda nova com os próximos compromissos.
    const MARCA_AGENDA = 'agenda_imagem';
    const chaveAgendaJanela = desde => `${MARCA_AGENDA}:${user.id}:janela:${desde}`;
    const chaveAgendaAuto = () => `${MARCA_AGENDA}:${user.id}:auto`;
    const agendaJanela = async () => {
      const eventos = (await agendaBroadcastList()).slice(0, JANELA_AGENDA);
      return { eventos, confirmados: await confirmadosDaAgenda(), desde: eventos[0]?.event_date ?? null, ate: eventos[eventos.length - 1]?.event_date ?? null };
    };
    // Sem a imagem do app, o grupo recebe o texto da mesma janela: o compromisso nunca fura por causa de visual.
    const enviarAgenda = async ({ imagem = null, automatico = false, forcar = false } = {}) => {
      const janela = await agendaJanela();
      if (!janela.eventos.length) return null;
      const chave = chaveAgendaJanela(janela.desde);
      const reserva = await reservarMarca(chave, janela.desde, forcar);
      if (!reserva) return null;
      try {
        const grupo = agenda2027Group();
        if (!grupo) throw new Error('whatsapp_not_configured');
        const legenda = agendaJanelaLegenda(janela.eventos);
        if (imagem) await sendImage(grupo, imagem.bytes, legenda, `agenda-${janela.desde}.jpg`, imagem.type);
        else await sendAgendaJanelaTexto(janela.eventos, janela.confirmados, JANELA_AGENDA);
        const enviado = { desde: janela.desde, ate: janela.ate, eventos: janela.eventos.length, imagem: !!imagem, enviado_em: new Date().toISOString(), automatico, por: user.name };
        await concluirMarca(chave, reserva.cerca, enviado);
        await audit(user, 'whatsapp_agenda_enviada', 'agenda', janela.desde, { automatico, imagem: !!imagem, eventos: enviado.eventos, desde: janela.desde, ate: janela.ate });
        // O primeiro envio manual liga a janela automática dos meses seguintes: nada é inscrito sem um botão.
        if (!automatico) rows(await db.from('ai_coordination').insertIfAbsent(
          { lock_key: chaveAgendaAuto(), record: { armado_em: enviado.enviado_em, desde: janela.desde }, lease_owner: null, lease_expires: '0', fence: 1 }, { onConflict: 'lock_key' }).select('lock_key'));
        return enviado;
      } catch (error) {
        await concluirMarca(chave, reserva.cerca, { desde: janela.desde, enviado_em: reserva.anterior?.enviado_em ?? null, falhou_em: new Date().toISOString() }).catch(() => {});
        throw error;
      }
    };
    // Tick: roda em todo /api/me, mas só faz alguma coisa depois de alguém ligar a janela no botão da Agenda.
    const tickAgendaJanela = async () => {
      try {
        if (!(await lerMarca(chaveAgendaAuto()))?.record) return null;
        if (!(await agendaAllowed())) return null;
        const janela = await agendaJanela();
        if (!janela.eventos.length) return null;
        const chave = chaveAgendaJanela(janela.desde);
        const marca = await lerMarca(chave);
        if (marca?.record?.enviado_em || emCurso(marca?.record)) return null;
        if (falhaRecente(marca?.record)) return null;
        // O app desenha enquanto estiver acordado; se a tarefa venceu, o texto cobre a janela.
        if (!tarefaVencida(marca?.record) && await marcarTarefaApp(chave, janela.desde)) return janela.desde;
        await enviarAgenda({ automatico: true });
      } catch { /* sem WhatsApp neste instante: o próximo acesso tenta de novo */ }
      return null;
    };
    const agendaPendente = method === 'GET' && path === '/api/me' ? await tickAgendaJanela() : null;

    const consultaResumo = () => {
      const q = new URL(request.url).searchParams;
      const hoje = competenciaHoje();
      const ano = Number(q.get('ano') ?? hoje.slice(0, 4)), mes = Number(q.get('mes') ?? hoje.slice(5));
      if (!Number.isInteger(ano) || ano < 2000 || ano > 2100 || !Number.isInteger(mes) || mes < 1 || mes > 12) fail('invalid_input', 400);
      return { ano, mes, chave: marcaResumo(`${ano}-${String(mes).padStart(2, '0')}`) };
    };
    if (path === '/api/mensalidade/resumo' && method === 'GET') {
      const { ano, mes, chave } = consultaResumo();
      return Response.json({ ...await resumoDe(ano, mes), enviado: (await lerMarca(chave))?.record?.enviado_em ?? null });
    }
    if (path === '/api/mensalidade/resumo.png' && method === 'GET') {
      const { ano, mes } = consultaResumo();
      return new Response(await renderResumoPng(await resumoDe(ano, mes)), { headers: { 'content-type': 'image/png', 'cache-control': 'no-store' } });
    }
    if (path === '/api/mensalidade/resumo/enviar' && method === 'POST') {
      await mensalidadeEdit();
      // Com content-type de imagem, o corpo é o JPEG cru do app (JSON tem teto de 16 KB) e a competência vai na query.
      const query = new URL(request.url).searchParams;
      const comImagem = (request.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase().startsWith('image/');
      const corpo = comImagem ? {} : await input(request);
      const competencia = comImagem ? query.get('competencia') : corpo?.competencia;
      const confirmar = comImagem ? query.get('confirmar') === '1' : corpo?.confirmar === true;
      // `motivo` diz por que a imagem está sendo mandada: sem motivo é o botão do mês, `auto` é o dia 1 e
      // `reuniao` é o retrato da Ordinária. Só os nomes da lista valem — a trava é montada por sufixo, então
      // um valor livre faria qualquer cliente escrever na marca de outro envio.
      const MOTIVOS = { auto: { sufixo: '', parcial: false }, reuniao: { sufixo: ':reuniao', parcial: true } };
      const motivoBruto = (comImagem ? query.get('motivo') : corpo?.motivo) ?? '';
      if (motivoBruto !== '' && !Object.hasOwn(MOTIVOS, motivoBruto)) fail('invalid_input', 400);
      const motivo = motivoBruto === '' ? null : MOTIVOS[motivoBruto];
      if (!isCompetencia(competencia)) fail('invalid_input', 400);
      const jaEnviado = (await lerMarca(marcaResumo(competencia, motivo?.sufixo ?? '')))?.record?.enviado_em ?? null;
      if (jaEnviado && !confirmar) fail('resumo_ja_enviado', 409);
      let imagem = null;
      if (comImagem) {
        const bytes = await readBytes(request, 2 * 1024 * 1024);
        const type = sniffImageType(bytes);
        if (!bytes.length || !IMAGE_TYPES.includes(type)) fail('invalid_upload', 422);
        imagem = { bytes, type };
      }
      let enviado = null;
      try { enviado = await enviarResumo(competencia, !!motivo, !!jaEnviado, imagem, motivo ?? {}); }
      catch (error) { fail(error?.message === 'whatsapp_not_configured' ? 'whatsapp_not_configured' : 'whatsapp_unavailable', 502); }
      if (!enviado) fail('resumo_enviando', 409);
      return Response.json({ ok: true, enviado, reenvio: !!jaEnviado });
    }
    // ---- Relatório do ano em planilha: download, envio ao grupo Contas e envio automático ao encerrar a reunião ----
    const MARCA_RELATORIO = 'mensalidade_relatorio';
    const marcaRelatorio = (competencia, sufixo = '') => `${MARCA_RELATORIO}:${user.id}${sufixo}:${competencia}`;
    const relatorioDe = async (ano, mes) => {
      const [membros, valores, ...lancamentos] = await Promise.all([
        db.from('members').select('id,name,cargo,funcao,active,mensalidade_cents').eq('owner_id', user.id).eq('active', true).order('name', { ascending: true }).limit(300),
        valoresDoClube(),
        ...Array.from({ length: mes }, (_, i) => db.from('mensalidade').select('member_id,competencia,status').eq('owner_id', user.id).eq('competencia', `${ano}-${String(i + 1).padStart(2, '0')}`).limit(1000)),
      ]);
      return calcularRelatorio(rows(membros), lancamentos.flatMap(rows), { ano, mes, valores });
    };
    // Desligado por padrão: só a diretoria liga, e o envio é sempre para o grupo Contas.
    const relatorioAutomatico = async () => (await lerMarca(marcaRelatorio('auto', '')))?.record?.ativo === true;
    // Outro botão, outra responsabilidade: lançar o atraso mexe no livro-razão, então é opt-in à parte.
    const CHAVE_ATRASADO = `mensalidade_atrasado:${user.id}:auto`;
    const atrasadoAutomatico = async () => (await lerMarca(CHAVE_ATRASADO))?.record?.ativo === true;
    const enviarRelatorio = async (competencia, automatico, forcar = false) => {
      const chave = marcaRelatorio(competencia);
      const reserva = await reservarMarca(chave, competencia, forcar);
      if (!reserva) return null;
      try {
        const relatorio = await relatorioDe(...competencia.split('-').map(Number));
        const grupoContas = contasGroup();
        if (!grupoContas) throw new Error('whatsapp_not_configured');
        await sendDocument(grupoContas, renderRelatorioXlsx(relatorio), legendaRelatorio(relatorio), nomeRelatorio(relatorio), XLSX_TYPE);
        const enviado = { competencia, enviado_em: new Date().toISOString(), automatico, por: user.name };
        await concluirMarca(chave, reserva.cerca, { competencia, ...enviado });
        await audit(user, 'mensalidade_relatorio_enviado', 'mensalidade', competencia, { automatico, membros: relatorio.membros.length, arrecadadoCents: relatorio.total.arrecadadoCents, emAbertoCents: relatorio.total.emAbertoCents });
        return enviado;
      } catch (error) {
        await concluirMarca(chave, reserva.cerca, { competencia, enviado_em: reserva.anterior?.enviado_em ?? null, falhou_em: new Date().toISOString() }).catch(() => {});
        throw error;
      }
    };
    const consultaRelatorio = () => {
      const q = new URL(request.url).searchParams;
      const hoje = competenciaHoje();
      const ano = Number(q.get('ano') ?? hoje.slice(0, 4)), mes = Number(q.get('mes') ?? hoje.slice(5));
      if (!Number.isInteger(ano) || ano < 2000 || ano > 2100 || !Number.isInteger(mes) || mes < 1 || mes > 12) fail('invalid_input', 400);
      return { ano, mes, competencia: `${ano}-${String(mes).padStart(2, '0')}` };
    };
    if (path === '/api/mensalidade/relatorio' && method === 'GET') {
      const { ano, mes, competencia } = consultaRelatorio();
      return Response.json({ ano, mes, automatico: await relatorioAutomatico(), atrasados: await atrasadoAutomatico(), enviado: (await lerMarca(marcaRelatorio(competencia)))?.record?.enviado_em ?? null });
    }

    if (path === '/api/mensalidade/relatorio.xlsx' && method === 'GET') {
      const { ano, mes } = consultaRelatorio();
      const relatorio = await relatorioDe(ano, mes);
      return new Response(renderRelatorioXlsx(relatorio), { headers: { 'content-type': XLSX_TYPE, 'content-disposition': `attachment; filename="${nomeRelatorio(relatorio)}"`, 'cache-control': 'no-store' } });
    }
    if (path === '/api/mensalidade/relatorio/enviar' && method === 'POST') {
      await mensalidadeEdit();
      const body = await input(request);
      if (!isCompetencia(body?.competencia)) fail('invalid_input', 400);
      const jaEnviado = (await lerMarca(marcaRelatorio(body.competencia)))?.record?.enviado_em ?? null;
      if (jaEnviado && body?.confirmar !== true) fail('relatorio_ja_enviado', 409);
      let enviado = null;
      try { enviado = await enviarRelatorio(body.competencia, false, !!jaEnviado); }
      catch (error) { fail(error?.message === 'whatsapp_not_configured' ? 'whatsapp_not_configured' : 'whatsapp_unavailable', 502); }
      if (!enviado) fail('relatorio_enviando', 409);
      return Response.json({ ok: true, enviado, reenvio: !!jaEnviado });
    }
    if (path === '/api/mensalidade/relatorio/automatico' && method === 'PUT') {
      await edit();
      const body = await input(request);
      if (typeof body?.ativo !== 'boolean') fail('invalid_input', 400);
      const chave = marcaRelatorio('auto', '');
      const record = { ativo: body.ativo, alterado_em: new Date().toISOString(), por: user.name };
      const atual = await lerMarca(chave);
      if (atual) await concluirMarca(chave, Number(atual.fence), record);
      else rows(await db.from('ai_coordination').insertIfAbsent(
        { lock_key: chave, record, lease_owner: null, lease_expires: '0', fence: 1 }, { onConflict: 'lock_key' }).select('lock_key'));
      await audit(user, 'mensalidade_relatorio_automatico', 'mensalidade', null, { ativo: body.ativo });
      return Response.json({ ok: true, automatico: body.ativo });
    }

    // ---- Atraso lançado no livro-razão: o encerramento da reunião converte mês fechado sem pagamento em "atrasado" ----
    // Escreve só o que falta: pago e isento não mudam, o mês da reunião ainda está no prazo e nada entra antes do piso do clube.
    const marcarAtrasados = async (corte) => {
      const fechado = shiftMes(competenciaHoje(), -1);
      const ultimo = corte < fechado ? corte : fechado;
      if (ultimo < MENSALIDADE_DESDE) return { corte, ultimo, escritos: 0, inseridos: 0, atualizados: 0, faltando: 0 };
      const [ativos, lancamentos] = await Promise.all([
        db.from('members').select('id').eq('owner_id', user.id).eq('active', true).limit(300),
        db.from('mensalidade').select('id,member_id,competencia,status').eq('owner_id', user.id).order('competencia', { ascending: true }).limit(1000),
      ]);
      const linhaDe = new Map(rows(lancamentos).map(l => [`${l.member_id}|${l.competencia}`, l]));
      const alvos = [];
      for (let c = MENSALIDADE_DESDE; c <= ultimo; c = shiftMes(c, 1)) {
        for (const m of rows(ativos)) {
          const existente = linhaDe.get(`${m.id}|${c}`);
          if (!existente || existente.status === 'pendente') alvos.push({ member_id: m.id, competencia: c, id: existente?.id ?? null });
        }
      }
      // Um encerramento de cada vez: o teto protege a requisição e o resto é escrito na reunião seguinte.
      const MAX_ATRASOS_POR_VEZ = 400;
      const agora = new Date().toISOString();
      let inseridos = 0, atualizados = 0;
      for (const alvo of alvos.slice(0, MAX_ATRASOS_POR_VEZ)) {
        if (alvo.id) {
          if (rows(await db.from('mensalidade').update({ status: 'atrasado', updated_at: agora }).eq('id', alvo.id).eq('owner_id', user.id).select('id')).length) atualizados++;
        } else if (rows(await db.from('mensalidade').insert({
          id: crypto.randomUUID(), owner_id: user.id, member_id: alvo.member_id, competencia: alvo.competencia,
          status: 'atrasado', observacao: null, created_at: agora, updated_at: agora,
        }).select('id')).length) inseridos++;
      }
      const faltando = alvos.length - inseridos - atualizados;
      const escritos = inseridos + atualizados;
      if (escritos) await audit(user, 'mensalidade_atrasados_marcados', 'mensalidade', ultimo, { corte, inseridos, atualizados, faltando });
      return { corte, ultimo, escritos, inseridos, atualizados, faltando };
    };
    if (path === '/api/mensalidade/atrasados/automatico' && method === 'PUT') {
      await mensalidadeEdit();
      const body = await input(request);
      if (typeof body?.ativo !== 'boolean') fail('invalid_input', 400);
      const record = { ativo: body.ativo, alterado_em: new Date().toISOString(), por: user.name };
      const atual = await lerMarca(CHAVE_ATRASADO);
      if (atual) await concluirMarca(CHAVE_ATRASADO, Number(atual.fence), record);
      else rows(await db.from('ai_coordination').insertIfAbsent(
        { lock_key: CHAVE_ATRASADO, record, lease_owner: null, lease_expires: '0', fence: 1 }, { onConflict: 'lock_key' }).select('lock_key'));
      await audit(user, 'mensalidade_atrasados_automatico', 'mensalidade', null, { ativo: body.ativo });
      return Response.json({ ok: true, automatico: body.ativo });
    }
    // Valor da mensalidade por membro (vazio volta ao valor padrão do clube).
    if (path === '/api/mensalidade/valor' && method === 'PUT') {
      await mensalidadeEdit();
      const body = await input(request);
      if (!uuid(body?.member_id)) fail('invalid_input', 400);
      const dono = await owned('members', body.member_id, user, 'id,owner_id,mensalidade_cents');
      const valor = body.mensalidade_cents === null || body.mensalidade_cents === undefined ? null : cents(body.mensalidade_cents);
      if (valor !== null && valor < 100) fail('invalid_input', 400);
      if (dono.mensalidade_cents === valor) return Response.json({ member_id: body.member_id, mensalidade_cents: valor });
      if (!rows(await db.from('members').update({ mensalidade_cents: valor }).eq('id', body.member_id).eq('owner_id', user.id).select('id')).length) fail('not_found', 404);
      await audit(user, 'mensalidade_valor', 'member', body.member_id, { mensalidade_cents: valor });
      return Response.json({ member_id: body.member_id, mensalidade_cents: valor });
    }

    // ---- Valor do clube: reajuste entra com a competência em que passa a valer, o passado fica registrado ----
    if (path === '/api/mensalidade/valores' && method === 'GET') {
      const valores = await valoresDoClube();
      return Response.json({ padraoCents: MENSALIDADE_PADRAO_CENTS, vigenteCents: valoresEmVigor(valores)(competenciaHoje()), valores });
    }
    if (path === '/api/mensalidade/valores' && method === 'PUT') {
      await mensalidadeEdit();
      const body = await input(request);
      if (!isCompetencia(body?.competencia)) fail('invalid_input', 400);
      const valor = cents(body?.valor_cents);
      if (valor === null || valor < 100) fail('invalid_input', 400);
      const observacao = text(body?.observacao, 200);
      const now = new Date().toISOString();
      const existente = rows(await db.from('mensalidade_valores').select('id,valor_cents').eq('owner_id', user.id).eq('competencia', body.competencia).limit(1));
      if (existente.length) {
        const atualizado = rows(await db.from('mensalidade_valores').update({ valor_cents: valor, observacao, updated_at: now }).eq('id', existente[0].id).eq('owner_id', user.id).select(VALOR_COLS));
        if (!atualizado?.length) fail('not_found', 404);
        await audit(user, 'mensalidade_reajuste', 'mensalidade', body.competencia, { valor_cents: valor, corrigiu: existente[0].valor_cents });
        return Response.json(atualizado[0]);
      }
      const criado = rows(await db.from('mensalidade_valores').insert({
        id: crypto.randomUUID(), owner_id: user.id, competencia: body.competencia, valor_cents: valor,
        observacao, created_by: user.name, created_at: now, updated_at: now,
      }).select(VALOR_COLS));
      await audit(user, 'mensalidade_reajuste', 'mensalidade', body.competencia, { valor_cents: valor });
      return Response.json(criado[0], { status: 201 });
    }
    if (path === '/api/mensalidade/valores' && method === 'DELETE') {
      await mensalidadeEdit();
      const competencia = new URL(request.url).searchParams.get('competencia');
      if (!isCompetencia(competencia)) fail('invalid_input', 400);
      const registrada = rows(await db.from('mensalidade_valores').select('id').eq('owner_id', user.id).eq('competencia', competencia).limit(1));
      if (!registrada.length) fail('not_found', 404);
      rows(await db.from('mensalidade_valores').delete().eq('id', registrada[0].id).eq('owner_id', user.id));
      await audit(user, 'mensalidade_reajuste_removido', 'mensalidade', competencia, {});
      return Response.json({ ok: true, competencia });
    }


    if (path === '/api/me' && method === 'GET') {
      // O painel mostra a mensalidade do mês do integrante sem rodada extra de requests: mesma regra do quadro
      // (valor do clube em vigor na competência, valor próprio do cadastro quando existe).
      let minhaMensalidade = null;
      if (user.member_id) {
        const competencia = competenciaHoje();
        const [linhas, fichas, valores] = await Promise.all([
          db.from('mensalidade').select('status,observacao,updated_at').eq('owner_id', user.id).eq('member_id', user.member_id).eq('competencia', competencia).limit(1),
          db.from('members').select('mensalidade_cents').eq('owner_id', user.id).eq('id', user.member_id).limit(1),
          valoresDoClube(),
        ]);
        const lancada = rows(linhas)[0] ?? null;
        const fixo = rows(fichas)[0]?.mensalidade_cents ?? null;
        minhaMensalidade = {
          competencia,
          status: lancada?.status ?? 'pendente',
          valor_cents: fixo && fixo > 0 ? fixo : valoresEmVigor(valores)(competencia),
          observacao: lancada?.observacao ?? null,
          lancada_em: lancada?.updated_at ?? null,
        };
      }
      return Response.json({ ...meOf(account), ...(await flags()), minha_mensalidade: minhaMensalidade, resumo_pendente: resumoPendente, agenda_pendente: agendaPendente });
    }

    // ---- Perfil próprio: cada usuário edita só o seu registro ----
    if (path === '/api/me' && method === 'PATCH') {
      const body = await input(request);
      if (!('name' in body) && !('email' in body)) fail('invalid_input', 400);
      const name = 'name' in body ? text(body.name, 120, true) : account.name;
      let email = account.email;
      if ('email' in body) {
        email = memberEmail(body.email);
        if (!email) fail('invalid_email', 400);
        const taken = rows(await db.from('users').select('id').eq('email', email).limit(1))[0];
        if (taken && taken.id !== user.uid) fail('email_taken', 409);
      }
      const now = new Date().toISOString();
      if (!rows(await db.from('users').update({ name, email, updated_at: now }).eq('id', user.uid).eq('owner_id', user.id).select('id')).length) fail('not_found', 404);
      return Response.json({ ...meOf({ ...account, name, email, updated_at: now }), ...(await flags()) });
    }
    const avatarPath = `avatars/${user.uid}.jpg`;
    if (path === '/api/me/photo' && method === 'POST') {
      // Um objeto fixo por usuário: o caminho nunca vem do cliente, então trocar a foto é sempre um replace.
      try { await storage.remove([avatarPath]); } catch { /* ainda sem foto */ }
      if (account.photo_path) rows(await db.from('users').update({ photo_path: null, updated_at: new Date().toISOString() }).eq('id', user.uid).eq('owner_id', user.id));
      return Response.json(await storage.createSignedUploadUrl(avatarPath, { upsert: false }), { status: 201 });
    }
    if (path === '/api/me/photo/confirm' && method === 'POST') {
      let uploaded;
      try { uploaded = await storage.download(avatarPath); }
      catch (error) { if (error?.code === 'storage_object_not_found') fail('upload_pending', 409); throw error; }
      await verifyImage(uploaded);
      const now = new Date().toISOString();
      if (!rows(await db.from('users').update({ photo_path: avatarPath, updated_at: now }).eq('id', user.uid).eq('owner_id', user.id).select('id')).length) fail('not_found', 404);
      return Response.json({ has_photo: true, photo_version: Math.floor(Date.parse(now) / 1000) });
    }
    if (path === '/api/me/photo' && method === 'DELETE') {
      try { await storage.remove([avatarPath]); } catch { /* já sem foto */ }
      rows(await db.from('users').update({ photo_path: null, updated_at: new Date().toISOString() }).eq('id', user.uid).eq('owner_id', user.id));
      return Response.json({ has_photo: false, photo_version: null });
    }
    if (path === '/api/me/photo' && method === 'GET') {
      const own = await photoResponse(account);
      if (!own) fail('not_found', 404);
      return own;
    }
    // ---- Fotos alheias do mesmo clube (listas de usuários, membros e mensalidades) ----
    const otherPhoto = path.match(/^\/api\/(users|members)\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/photo$/);
    if (otherPhoto && method === 'GET') {
      const column = otherPhoto[1] === 'users' ? 'id' : 'member_id';
      const target = rows(await db.from('users').select('id,photo_path,updated_at').eq(column, otherPhoto[2]).eq('owner_id', user.id).limit(1))[0];
      const served = await photoResponse(target);
      if (!served) fail('not_found', 404);
      return served;
    }

    // ---- Users (admin only) ----
    if (path === '/api/users' && method === 'GET') {
      await edit();
      const list = rows(await db.from('users').select('id,name,email,level,status,member_id,invite_expires,created_at,photo_path,updated_at').eq('owner_id', user.id).order('created_at', { ascending: true }).limit(200));
      return Response.json(list.map(({ photo_path, updated_at, ...u }) => ({ ...u, has_photo: !!photo_path, photo_version: photoVersion({ photo_path, updated_at }) })));
    }
    if (path === '/api/users' && method === 'POST') {
      await edit();
      const body = await input(request);
      if (!uuid(body?.id)) fail('invalid_input', 400);
      const name = text(body?.name, 120, true);
      const member_id = uuid(body?.member_id) ? body.member_id : null;
      if (member_id) await owned('members', member_id, user);
      const invite = await auth.newInvite();
      const now = new Date().toISOString();
      const inserted = rows(await db.from('users').insertIfAbsent({ id: body.id, owner_id: user.id, name, member_id, level: 'membro', status: 'pendente', invite_digest: invite.digest, invite_expires: invite.expires, created_at: now, updated_at: now }, { onConflict: 'id' }).select('id,name,email,level,status,member_id,invite_expires,created_at'));
      if (!inserted.length) fail('idempotency_conflict', 409);
      await audit(user, 'user_create', 'user', inserted[0].id, { name: inserted[0].name });
      return Response.json({ user: inserted[0], invite_token: invite.token }, { status: 201 });
    }
    const userRoute = path.match(/^\/api\/users\/([0-9a-f-]{36})(\/invite)?$/);
    if (userRoute && uuid(userRoute[1]) && userRoute[1] !== user.uid) {
      if (method === 'POST' && userRoute[2]) {
        await edit();
        await owned('users', userRoute[1], user, 'id,status');
        const invite = await auth.newInvite();
        const now = new Date().toISOString();
        rows(await db.from('users').update({ invite_digest: invite.digest, invite_expires: invite.expires, status: 'pendente', updated_at: now }).eq('id', userRoute[1]).eq('owner_id', user.id));
        await auth.revokeUserSessions(userRoute[1]);
        await audit(user, 'user_invite_reset', 'user', userRoute[1], null);
        return Response.json({ invite_token: invite.token, invite_expires: invite.expires });
      }
      if (method === 'PATCH' && !userRoute[2]) {
        await edit();
        const target = await owned('users', userRoute[1], user, 'id,status,password_hash');
        const body = await input(request);
        const patch = { updated_at: new Date().toISOString() };
        if ('name' in body) patch.name = text(body.name, 120, true);
        if ('member_id' in body) {
          patch.member_id = uuid(body.member_id) ? body.member_id : null;
          if (patch.member_id) await owned('members', patch.member_id, user);
        }
        if ('status' in body) {
          const status = oneOf(body.status, ['ativo', 'bloqueado'], null);
          if (!status) fail('invalid_input', 400);
          if (status === 'ativo' && !target.password_hash) fail('invalid_input', 400);
          patch.status = status;
        }
        const updated = rows(await db.from('users').update(patch).eq('id', userRoute[1]).eq('owner_id', user.id).select('id,name,email,level,status,member_id,invite_expires,created_at'));
        if (!updated.length) fail('not_found', 404);
        if (patch.status === 'bloqueado') await auth.revokeUserSessions(userRoute[1]);
        await audit(user, 'user_update', 'user', userRoute[1], { fields: fieldNames(patch) });
        return Response.json(updated[0]);
      }
      if (method === 'DELETE' && !userRoute[2]) {
        await edit();
        await owned('users', userRoute[1], user);
        await auth.deleteUserSessions(userRoute[1]);
        rows(await db.from('users').delete().eq('id', userRoute[1]).eq('owner_id', user.id));
        try { await storage.remove([`avatars/${userRoute[1]}.jpg`]); } catch { /* conta nunca teve foto */ }
        await audit(user, 'user_delete', 'user', userRoute[1], null);
        return Response.json({ ok: true });
      }
    }

    // ---- Members ----
    if (path === '/api/members' && method === 'GET') {
      const list = rows(await db.from('members').select(MEMBER_FIELDS).eq('owner_id', user.id).order('name', { ascending: true }).limit(300));
      const linked = rows(await db.from('users').select('member_id,photo_path,updated_at').eq('owner_id', user.id).limit(300));
      const version = new Map();
      for (const u of linked) if (u.member_id && u.photo_path && !version.has(u.member_id)) version.set(u.member_id, photoVersion(u));
      return Response.json(list.map(m => ({ ...m, photo_version: version.get(m.id) ?? null })));
    }
    if (path === '/api/members' && method === 'POST') {
      await edit();
      const body = await input(request);
      const fields = {
        name: text(body?.name, 120, true), nickname: text(body?.nickname, 60),
        cargo: pick(body?.cargo, MEMBER_CARGOS, 'GERAL'),
        funcao: pick(body?.funcao, MEMBER_FUNCOES, null),
        patch: pick(body?.patch, MEMBER_PATCHES, null),
        phone: text(body?.phone, 30),
        email: memberEmail(body?.email),
        active: body?.active === false ? false : true,
        pode_fiado: body?.pode_fiado === true,
      };
      const { row, created } = await createIdempotent('members', body?.id, user, fields, MEMBER_FIELDS);
      if (created) await audit(user, 'member_create', 'member', row.id, { name: row.name, cargo: row.cargo });
      return Response.json(row, { status: created ? 201 : 200 });
    }
    const member = path.match(/^\/api\/members\/([0-9a-f-]{36})$/);
    if (member && uuid(member[1]) && method === 'PATCH') {
      await edit();
      await owned('members', member[1], user);
      const body = await input(request);
      const patch = {};
      if ('name' in body) patch.name = text(body.name, 120, true);
      if ('nickname' in body) patch.nickname = text(body.nickname, 60);
      if ('cargo' in body) patch.cargo = pick(body.cargo, MEMBER_CARGOS, 'GERAL');
      if ('funcao' in body) patch.funcao = pick(body.funcao, MEMBER_FUNCOES, null);
      if ('patch' in body) patch.patch = pick(body.patch, MEMBER_PATCHES, null);
      if ('phone' in body) patch.phone = text(body.phone, 30);
      if ('email' in body) patch.email = memberEmail(body.email);
      if ('active' in body) patch.active = body.active === true;
      if ('pode_fiado' in body) patch.pode_fiado = body.pode_fiado === true;
      if (!Object.keys(patch).length) fail('invalid_input', 400);
      const updated = rows(await db.from('members').update(patch).eq('id', member[1]).eq('owner_id', user.id).select(MEMBER_FIELDS));
      if (!updated?.length) fail('not_found', 404);
      // Cargo e função mudam quem edita o clube: o log marca quando isso aconteceu.
      await audit(user, 'member_update', 'member', member[1], { fields: fieldNames(patch) });
      return Response.json(updated[0]);
    }
    if (member && uuid(member[1]) && method === 'DELETE') {
      await edit();
      await owned('members', member[1], user);
      rows(await db.from('attendance').delete().eq('member_id', member[1]).eq('owner_id', user.id));
      rows(await db.from('event_rsvp').delete().eq('member_id', member[1]).eq('owner_id', user.id));
      rows(await db.from('mensalidade').delete().eq('member_id', member[1]).eq('owner_id', user.id));
      rows(await db.from('fiado_lancamentos').delete().eq('member_id', member[1]).eq('owner_id', user.id));
      rows(await db.from('fiado_acertos').delete().eq('member_id', member[1]).eq('owner_id', user.id));
      rows(await db.from('members').delete().eq('id', member[1]).eq('owner_id', user.id));
      await audit(user, 'member_delete', 'member', member[1], null);
      return Response.json({ ok: true });
    }

    // ---- Meetings ----
    if (path === '/api/meetings' && method === 'GET') {
      return Response.json(rows(await db.from('meetings').select('id,title,kind,location,scheduled_at,status,started_at,ended_at,version,created_at').eq('owner_id', user.id).order('scheduled_at', { ascending: false }).limit(200)));
    }
    if (path === '/api/meetings' && method === 'POST') {
      await edit();
      const body = await input(request);
      const fields = {
        title: text(body?.title, 160, true), kind: oneOf(body?.kind, MEETING_KINDS, 'Ordinária'),
        location: text(body?.location, 160), scheduled_at: iso(body?.scheduled_at), status: 'agendada',
      };
      const { row, created } = await createIdempotent('meetings', body?.id, user, fields, 'id,title,kind,location,scheduled_at,status,started_at,ended_at,version,created_at');
      if (created) await audit(user, 'meeting_create', 'meeting', row.id, { title: row.title, kind: row.kind });
      return Response.json(row, { status: created ? 201 : 200 });
    }
    const meeting = path.match(/^\/api\/meetings\/([0-9a-f-]{36})$/);
    if (meeting && uuid(meeting[1]) && method === 'GET') {
      const row = await owned('meetings', meeting[1], user, 'id,title,kind,location,scheduled_at,status,started_at,ended_at,ata_abertura,ata_encerramento,ata_topicos,version,created_at');
      const pauta = rows(await db.from('pauta_items').select('id,meeting_id,sort_order,title,description,status,discussion,decision,created_at').eq('meeting_id', meeting[1]).eq('owner_id', user.id).order('sort_order', { ascending: true }).limit(200));
      const attendance = rows(await db.from('attendance').select('id,meeting_id,member_id,status,justificativa,created_at').eq('meeting_id', meeting[1]).eq('owner_id', user.id).limit(300));
      return Response.json({ meeting: row, pauta, attendance });
    }
    if (meeting && uuid(meeting[1]) && method === 'PATCH') {
      await edit();
      const current = await owned('meetings', meeting[1], user, 'id,owner_id,version,status');
      const body = await input(request);
      if (!Number.isInteger(body?.version) || body.version < 1 || body.version >= 2147483647) fail('invalid_input', 400);
      const patch = {};
      if ('title' in body) patch.title = text(body.title, 160, true);
      if ('kind' in body) patch.kind = oneOf(body.kind, MEETING_KINDS, 'Ordinária');
      if ('location' in body) patch.location = text(body.location, 160);
      if ('scheduled_at' in body) patch.scheduled_at = iso(body.scheduled_at);
      if ('ata_abertura' in body) patch.ata_abertura = text(body.ata_abertura, 8000);
      if ('ata_encerramento' in body) patch.ata_encerramento = text(body.ata_encerramento, 8000);
      if ('ata_topicos' in body) {
        if (body.ata_topicos !== null && !Array.isArray(body.ata_topicos)) fail('invalid_input', 400);
        patch.ata_topicos = (body.ata_topicos ?? []).slice(0, 60).map(t => ({ titulo: text(t?.titulo, 200) ?? '', texto: text(t?.texto, 8000) ?? '' }));
      }
      if ('status' in body) patch.status = oneOf(body.status, MEETING_STATUS, current.status);
      if (!Object.keys(patch).length) fail('invalid_input', 400);
      patch.version = body.version + 1;
      const updated = rows(await db.from('meetings').update(patch).eq('id', meeting[1]).eq('owner_id', user.id).eq('version', body.version).select('id,title,kind,location,scheduled_at,status,started_at,ended_at,ata_abertura,ata_encerramento,ata_topicos,version,created_at'));
      if (!updated?.length) fail('write_conflict', 409);
      await audit(user, 'meeting_update', 'meeting', meeting[1], { fields: fieldNames(patch) });
      return Response.json(updated[0]);
    }
    if (meeting && uuid(meeting[1]) && method === 'DELETE') {
      await edit();
      await owned('meetings', meeting[1], user);
      rows(await db.from('pauta_items').delete().eq('meeting_id', meeting[1]).eq('owner_id', user.id));
      rows(await db.from('attendance').delete().eq('meeting_id', meeting[1]).eq('owner_id', user.id));
      rows(await db.from('meetings').delete().eq('id', meeting[1]).eq('owner_id', user.id));
      await audit(user, 'meeting_delete', 'meeting', meeting[1], null);
      return Response.json({ ok: true });
    }
    const meetingAction = path.match(/^\/api\/meetings\/([0-9a-f-]{36})\/(start|end)$/);
    if (meetingAction && uuid(meetingAction[1]) && method === 'POST') {
      await edit();
      const current = await owned('meetings', meetingAction[1], user, 'id,owner_id,status,version,kind,scheduled_at');
      const now = new Date().toISOString();
      if (meetingAction[2] === 'start') {
        if (current.status !== 'agendada') fail('invalid_transition', 409);
        const updated = rows(await db.from('meetings').update({ status: 'em_andamento', started_at: now, version: current.version + 1 }).eq('id', meetingAction[1]).eq('owner_id', user.id).eq('status', 'agendada').select('id,status,started_at,ended_at,version'));
        if (!updated?.length) fail('write_conflict', 409);
        return Response.json(updated[0]);
      }
      if (current.status !== 'em_andamento') fail('invalid_transition', 409);
      const updated = rows(await db.from('meetings').update({ status: 'encerrada', ended_at: now, version: current.version + 1 }).eq('id', meetingAction[1]).eq('owner_id', user.id).eq('status', 'em_andamento').select('id,status,started_at,ended_at,version'));
      if (!updated?.length) fail('write_conflict', 409);
      // Primeiro o registro do encontro no grupo: a ata é o que a reunião deixa para quem não estava lá.
      let ata = null;
      try {
        if (await notifyMeetingAta(await meetingAta(current.id))) {
          ata = 'enviada';
          await audit(user, 'whatsapp_send', 'meeting', current.id, { ata: true });
        }
      } catch { ata = 'falhou'; }
      // A reunião já está encerrada: o relatório é consequência, e um erro nele não desfaz o fim da reunião.
      let relatorio = null, atrasados = null, retrato = null, retratoCompetencia = null;
      if (current.kind === 'Ordinária') {
        const partes = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit' }).formatToParts(new Date(current.scheduled_at)).map(p => [p.type, p.value]));
        const competencia = `${partes.year}-${partes.month}`;
        // Primeiro o livro-razão fica honesto, depois a planilha sai: quem lê o grupo vê o atraso lançado.
        try { if (await atrasadoAutomatico()) atrasados = await marcarAtrasados(competencia); } catch { atrasados = null; }
        // O retrato do mês ao fechar a reunião vale uma vez por competência e não atrapalha o resumo final do dia 1.
        // Quem encerrou mexe na planilha? Então a imagem sai do app (o padrão do grupo); senão é o PNG na hora.
        try {
          if (await lerMarca(marcaResumo('auto', ''))) {
            const chave = marcaResumo(competencia, ':reuniao');
            if ((await lerMarca(chave))?.record?.enviado_em) retrato = 'ja_enviado';
            else if (await mensalidadeAllowed() && await marcarTarefaApp(chave, competencia)) { retrato = 'pelo_app'; retratoCompetencia = competencia; }
            else retrato = (await enviarResumo(competencia, true, false, null, { sufixo: ':reuniao', parcial: true })) ? 'enviado' : 'enviando';
          }
        } catch { retrato = 'falhou'; }
        try {
          if (await relatorioAutomatico()) {
            relatorio = (await lerMarca(marcaRelatorio(competencia)))?.record?.enviado_em ? 'ja_enviado'
              : (await enviarRelatorio(competencia, true)) ? 'enviado' : 'enviando';
          }
        } catch { relatorio = 'falhou'; }
      }
      return Response.json({ ...updated[0], ata, relatorio, atrasados, retrato, retrato_competencia: retratoCompetencia });
    }

    // ---- Pauta items ----
    const pautaCreate = path.match(/^\/api\/meetings\/([0-9a-f-]{36})\/pauta$/);
    if (pautaCreate && uuid(pautaCreate[1]) && method === 'POST') {
      await edit();
      await owned('meetings', pautaCreate[1], user);
      const body = await input(request);
      const existingItems = rows(await db.from('pauta_items').select('id').eq('meeting_id', pautaCreate[1]).eq('owner_id', user.id).limit(200));
      const sort_order = Number.isInteger(body?.sort_order) ? body.sort_order : existingItems.length;
      const fields = { meeting_id: pautaCreate[1], sort_order, title: text(body?.title, 200, true), description: text(body?.description, 2000), status: 'pendente' };
      const { row, created } = await createIdempotent('pauta_items', body?.id, user, fields, 'id,meeting_id,sort_order,title,description,status,discussion,decision,created_at');
      return Response.json(row, { status: created ? 201 : 200 });
    }
    const pautaReorder = path.match(/^\/api\/meetings\/([0-9a-f-]{36})\/pauta\/reorder$/);
    if (pautaReorder && uuid(pautaReorder[1]) && method === 'POST') {
      await edit();
      await owned('meetings', pautaReorder[1], user);
      const body = await input(request);
      if (!Array.isArray(body?.order) || body.order.length > 200 || !body.order.every(uuid)) fail('invalid_input', 400);
      for (let i = 0; i < body.order.length; i++) {
        rows(await db.from('pauta_items').update({ sort_order: i }).eq('id', body.order[i]).eq('meeting_id', pautaReorder[1]).eq('owner_id', user.id));
      }
      return Response.json({ ok: true });
    }
    const pautaItem = path.match(/^\/api\/pauta\/([0-9a-f-]{36})$/);
    if (pautaItem && uuid(pautaItem[1]) && method === 'PATCH') {
      await edit();
      const current = await owned('pauta_items', pautaItem[1], user, 'id,owner_id,meeting_id');
      const body = await input(request);
      const patch = {};
      if ('title' in body) patch.title = text(body.title, 200, true);
      if ('description' in body) patch.description = text(body.description, 2000);
      if ('status' in body) patch.status = oneOf(body.status, PAUTA_STATUS, 'pendente');
      if ('discussion' in body) patch.discussion = text(body.discussion, 8000);
      if ('decision' in body) patch.decision = text(body.decision, 8000);
      if ('sort_order' in body && Number.isInteger(body.sort_order)) patch.sort_order = body.sort_order;
      if (!Object.keys(patch).length) fail('invalid_input', 400);
      const updated = rows(await db.from('pauta_items').update(patch).eq('id', pautaItem[1]).eq('owner_id', user.id).select('id,meeting_id,sort_order,title,description,status,discussion,decision,created_at'));
      if (!updated?.length) fail('not_found', 404);
      return Response.json(updated[0]);
    }
    if (pautaItem && uuid(pautaItem[1]) && method === 'DELETE') {
      await edit();
      await owned('pauta_items', pautaItem[1], user);
      rows(await db.from('pauta_items').delete().eq('id', pautaItem[1]).eq('owner_id', user.id));
      return Response.json({ ok: true });
    }

    // ---- Attendance ----
    const attendanceSet = path.match(/^\/api\/meetings\/([0-9a-f-]{36})\/attendance$/);
    if (attendanceSet && uuid(attendanceSet[1]) && method === 'POST') {
      await edit();
      await owned('meetings', attendanceSet[1], user);
      const body = await input(request);
      if (!uuid(body?.member_id)) fail('invalid_input', 400);
      await owned('members', body.member_id, user);
      const status = oneOf(body?.status, ATTENDANCE_STATUS, 'presente');
      const existing = rows(await db.from('attendance').select('id,status').eq('meeting_id', attendanceSet[1]).eq('member_id', body.member_id).eq('owner_id', user.id).limit(1));
      if (existing?.length) {
        const updated = rows(await db.from('attendance').update({ status }).eq('id', existing[0].id).eq('owner_id', user.id).select('id,meeting_id,member_id,status,justificativa,created_at'));
        await audit(user, 'attendance_update', 'attendance', body.member_id, { meeting_id: attendanceSet[1], status });
        return Response.json(updated[0]);
      }
      const inserted = rows(await db.from('attendance').insert({ id: crypto.randomUUID(), meeting_id: attendanceSet[1], member_id: body.member_id, owner_id: user.id, status }).select('id,meeting_id,member_id,status,justificativa,created_at'));
      await audit(user, 'attendance_update', 'attendance', body.member_id, { meeting_id: attendanceSet[1], status });
      return Response.json(inserted[0], { status: 201 });
    }
    const attendanceBulk = path.match(/^\/api\/meetings\/([0-9a-f-]{36})\/attendance\/bulk$/);
    if (attendanceBulk && uuid(attendanceBulk[1]) && method === 'POST') {
      await edit();
      await owned('meetings', attendanceBulk[1], user);
      const body = await input(request);
      const status = oneOf(body?.status, ATTENDANCE_STATUS, 'presente');
      const members = rows(await db.from('members').select('id').eq('owner_id', user.id).eq('active', true).limit(300));
      const existing = rows(await db.from('attendance').select('id,member_id').eq('meeting_id', attendanceBulk[1]).eq('owner_id', user.id).limit(300));
      const have = new Set(existing.map(a => a.member_id));
      for (const m of members) {
        if (have.has(m.id)) rows(await db.from('attendance').update({ status }).eq('meeting_id', attendanceBulk[1]).eq('member_id', m.id).eq('owner_id', user.id));
        else rows(await db.from('attendance').insert({ id: crypto.randomUUID(), meeting_id: attendanceBulk[1], member_id: m.id, owner_id: user.id, status }));
      }
      const all = rows(await db.from('attendance').select('id,meeting_id,member_id,status,justificativa,created_at').eq('meeting_id', attendanceBulk[1]).eq('owner_id', user.id).limit(300));
      await audit(user, 'attendance_bulk', 'attendance', attendanceBulk[1], { status, count: all.length });
      return Response.json(all);
    }

    // ---- Presença do próprio membro (agenda) ----
    if (path === '/api/attendance' && method === 'GET') {
      if (!user.member_id) return Response.json([]);
      return Response.json(rows(await db.from('attendance').select('id,meeting_id,member_id,status,justificativa,created_at').eq('owner_id', user.id).eq('member_id', user.member_id).limit(1000)));
    }
    const attendanceSelf = path.match(/^\/api\/meetings\/([0-9a-f-]{36})\/attendance\/self$/);
    if (attendanceSelf && uuid(attendanceSelf[1]) && method === 'POST') {
      const meetingId = attendanceSelf[1];
      if (!user.member_id) fail('no_member_link', 403);
      const meeting = await owned('meetings', meetingId, user, 'id,title,kind,location,scheduled_at');
      const self = await owned('members', user.member_id, user, 'id,name');
      const body = await input(request);
      const status = oneOf(body?.status, PRESENCE_STATUS, 'presente');
      // O texto vem sempre do membro logado (a rota é self), nunca de outro id.
      const justificativa = typeof body?.justificativa === 'string' ? body.justificativa.trim().slice(0, JUSTIFICATIVA_MAX) : '';
      if (status === 'ausente' && !justificativa) fail('justificativa_required', 400);
      const fields = status === 'ausente' ? { status, justificativa } : { status, justificativa: null };
      const existing = rows(await db.from('attendance').select('id,status').eq('meeting_id', meetingId).eq('member_id', user.member_id).eq('owner_id', user.id).limit(1));
      const row = existing.length
        ? rows(await db.from('attendance').update(fields).eq('id', existing[0].id).eq('owner_id', user.id).select('id,meeting_id,member_id,status,justificativa,created_at'))[0]
        : rows(await db.from('attendance').insert({ id: crypto.randomUUID(), meeting_id: meetingId, member_id: user.member_id, owner_id: user.id, ...fields }).select('id,meeting_id,member_id,status,justificativa,created_at'))[0];
      await audit(user, 'attendance_self', 'attendance', user.member_id, { meeting_id: meetingId, status });
      // Como no RSVP de evento: só avisa quando o status mudou e o envio nunca bloqueia a gravação.
      if (existing.length !== 1 || existing[0].status !== status) {
        try {
          const tally = rows(await db.from('attendance').select('status').eq('meeting_id', meetingId).eq('owner_id', user.id).limit(1000));
          await notifyPresenceChange({
            memberName: self.name,
            meeting,
            status,
            justificativa,
            counts: {
              presente: tally.filter(r => r.status === 'presente').length,
              ausente: tally.filter(r => r.status === 'ausente').length,
            },
          });
        } catch { /* alerta de presença é best-effort */ }
      }
      return Response.json(row);
    }

    // ---- Events ----
    // Festa o grupo sempre precisa saber; os outros tipos só quando a data é marcada como fixada.
    const announceToGroup = e => e?.kind === 'Festa' || e?.fixado === true;
    const announce = async event => {
      try { await notifyEventCreated(event); } catch { /* resumo WhatsApp é best-effort */ }
      try { await notifyMembersByEmail(event); } catch { /* e-mail da agenda é best-effort */ }
    };
    if (path === '/api/events' && method === 'GET') {
      const url = new URL(request.url);
      const from = url.searchParams.get('from'), to = url.searchParams.get('to');
      let list = rows(await db.from('events').select('id,title,kind,fixado,location,meetup_location,meetup_time,event_date,start_time,end_time,description,source,flyer_id,created_at').eq('owner_id', user.id).order('event_date', { ascending: true }).limit(400));
      if (isDate(from)) list = list.filter(e => e.event_date >= from);
      if (isDate(to)) list = list.filter(e => e.event_date <= to);
      return Response.json(list);
    }
    if (path === '/api/events' && method === 'POST') {
      const body = await input(request);
      // Conselho/diretoria/admin criam qualquer evento (manual ou de panfleto). Membro comum só cria evento vindo de panfleto válido do clube.
      if (!(await agendaAllowed())) {
        if (!(body?.source === 'ia' && uuid(body?.flyer_id))) await deny('agenda');
        await owned('flyers', body.flyer_id, user, 'id');
      }
      if (!isDate(body?.event_date)) fail('invalid_input', 400);
      const fields = {
        title: text(body?.title, 160, true), kind: oneOf(body?.kind, EVENT_KINDS, 'Outro'),
        fixado: body?.fixado === true,
        location: text(body?.location, 200), event_date: body.event_date,
        meetup_location: text(body?.meetup_location, 200), meetup_time: isTime(body?.meetup_time),
        start_time: isTime(body?.start_time), end_time: isTime(body?.end_time),
        description: text(body?.description, 2000), source: oneOf(body?.source, ['manual', 'ia'], 'manual'),
        flyer_id: uuid(body?.flyer_id) ? body.flyer_id : null,
      };
      const eventCols = 'id,title,kind,fixado,location,meetup_location,meetup_time,event_date,start_time,end_time,description,source,flyer_id,created_at';
      const normTitle = s => String(s ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
      const sameDay = rows(await db.from('events').select(eventCols).eq('owner_id', user.id).eq('event_date', fields.event_date).limit(400));
      const dup = sameDay.find(e => normTitle(e.title) === normTitle(fields.title));
      if (dup && dup.id !== body?.id) return Response.json({ ...dup, duplicate: true }, { status: 200 });
      const { row, created } = await createIdempotent('events', body?.id, user, fields, eventCols);
      if (created) {
        await audit(user, 'event_create', 'event', row.id, { title: row.title, kind: row.kind, source: row.source, fixado: row.fixado === true });
        if (announceToGroup(row)) await announce(row);
      }
      return Response.json(row, { status: created ? 201 : 200 });
    }
    const event = path.match(/^\/api\/events\/([0-9a-f-]{36})$/);
    if (event && uuid(event[1]) && method === 'PATCH') {
      await edit();
      const before = await owned('events', event[1], user, 'id,kind,fixado');
      const body = await input(request);
      const patch = {};
      if ('title' in body) patch.title = text(body.title, 160, true);
      if ('kind' in body) patch.kind = oneOf(body.kind, EVENT_KINDS, 'Outro');
      if ('fixado' in body) patch.fixado = body.fixado === true;
      if ('location' in body) patch.location = text(body.location, 200);
      if ('meetup_location' in body) patch.meetup_location = text(body.meetup_location, 200);
      if ('meetup_time' in body) patch.meetup_time = isTime(body.meetup_time);
      if ('event_date' in body) { if (!isDate(body.event_date)) fail('invalid_input', 400); patch.event_date = body.event_date; }
      if ('start_time' in body) patch.start_time = isTime(body.start_time);
      if ('end_time' in body) patch.end_time = isTime(body.end_time);
      if ('description' in body) patch.description = text(body.description, 2000);
      if (!Object.keys(patch).length) fail('invalid_input', 400);
      const updated = rows(await db.from('events').update(patch).eq('id', event[1]).eq('owner_id', user.id).select('id,title,kind,fixado,location,meetup_location,meetup_time,event_date,start_time,end_time,description,source,flyer_id,created_at'));
      if (!updated?.length) fail('not_found', 404);
      await audit(user, 'event_update', 'event', event[1], { fields: Object.keys(patch) });
      // Marcar a data como fixada é justamente o momento em que o grupo precisa saber: avisa na virada, uma vez só.
      if (!announceToGroup(before) && announceToGroup(updated[0])) await announce(updated[0]);
      return Response.json(updated[0]);
    }
    if (event && uuid(event[1]) && method === 'DELETE') {
      await edit();
      const evt = await owned('events', event[1], user, 'id,title');
      rows(await db.from('event_rsvp').delete().eq('event_id', event[1]).eq('owner_id', user.id));
      rows(await db.from('events').delete().eq('id', event[1]).eq('owner_id', user.id));
      await audit(user, 'event_delete', 'event', event[1], { title: evt.title });
      return Response.json({ ok: true });
    }

    // ---- Event RSVP (presence confirmation) ----
    if (path === '/api/rsvp' && method === 'GET') {
      return Response.json(rows(await db.from('event_rsvp').select(RSVP_FIELDS).eq('owner_id', user.id).limit(1000)));
    }
    const rsvpRoute = path.match(/^\/api\/events\/([0-9a-f-]{36})\/rsvp$/);
    if (rsvpRoute && uuid(rsvpRoute[1])) {
      const eventId = rsvpRoute[1];
      const evt = await owned('events', eventId, user, 'id,title,kind,location,meetup_location,meetup_time,event_date,start_time,end_time');
      const instant = eventInstant(evt);
      const locked = instant !== null && Date.now() >= instant - RSVP_LOCK_MS;
      // Só avisa quando o status mudou: regravar o mesmo valor não inunda o grupo.
      const alertRsvp = async (memberName, status, previous) => {
        if (!memberName || previous === status) return;
        try {
          const tally = rows(await db.from('event_rsvp').select('status').eq('event_id', eventId).eq('owner_id', user.id).limit(1000));
          await notifyRsvpChange({
            memberName,
            event: evt,
            status,
            counts: {
              confirmado: tally.filter(r => r.status === 'confirmado').length,
              ausente: tally.filter(r => r.status === 'ausente').length,
            },
          });
        } catch { /* alerta de presença é best-effort */ }
      };
      const upsert = async (memberId, status, memberName, extra = {}) => {
        const existing = rows(await db.from('event_rsvp').select('id,status').eq('event_id', eventId).eq('member_id', memberId).eq('owner_id', user.id).limit(1));
        const fields = { status, ...extra };
        const row = existing.length
          ? rows(await db.from('event_rsvp').update(fields).eq('id', existing[0].id).eq('owner_id', user.id).select(RSVP_FIELDS))[0]
          : rows(await db.from('event_rsvp').insert({ id: crypto.randomUUID(), event_id: eventId, member_id: memberId, owner_id: user.id, ...fields }).select(RSVP_FIELDS))[0];
        await alertRsvp(memberName, status, existing.length ? existing[0].status : null);
        return row;
      };
      if (method === 'POST') {
        if (!user.member_id) fail('no_member_link', 403);
        // Passou de 1 hora antes do evento: o membro não muda mais o RSVP, só se justifica.
        if (locked) fail('rsvp_locked', 409);
        const self = await owned('members', user.member_id, user, 'id,name');
        const body = await input(request);
        const status = oneOf(body?.status, RSVP_STATUS, 'confirmado');
        const motivo = typeof body?.justificativa === 'string' ? body.justificativa.trim().slice(0, JUSTIFICATIVA_MAX) : '';
        // No evento o motivo é opcional; confirmar de novo apaga o motivo de uma falta anterior.
        const extra = status === 'ausente' ? { justificativa: motivo || null } : { justificativa: null, justificativa_tardia: false };
        const row = await upsert(user.member_id, status, self.name, extra);
        await audit(user, 'rsvp_self', 'rsvp', user.member_id, { event_id: eventId, status });
        return Response.json(row);
      }
      if (method === 'PUT') {
        await edit();
        const body = await input(request);
        const memberId = uuid(body?.member_id) ? body.member_id : null;
        if (!memberId) fail('invalid_input', 400);
        const member = await owned('members', memberId, user, 'id,name');
        const status = oneOf(body?.status, [...RSVP_STATUS, 'remover'], null);
        if (!status) fail('invalid_input', 400);
        if (status === 'remover') {
          rows(await db.from('event_rsvp').delete().eq('event_id', eventId).eq('member_id', memberId).eq('owner_id', user.id));
          await audit(user, 'rsvp_override', 'rsvp', memberId, { event_id: eventId, status: 'remover' });
          return Response.json({ ok: true, removed: true });
        }
        const row = await upsert(memberId, status, member.name);
        await audit(user, 'rsvp_override', 'rsvp', memberId, { event_id: eventId, status });
        return Response.json(row);
      }
    }

    // ---- Justificativa do próprio membro: vale antes e depois do evento (a tardia fica marcada) ----
    const rsvpReason = path.match(/^\/api\/events\/([0-9a-f-]{36})\/rsvp\/justificativa$/);
    if (rsvpReason && uuid(rsvpReason[1]) && method === 'POST') {
      if (!user.member_id) fail('no_member_link', 403);
      const eventId = rsvpReason[1];
      const evt = await owned('events', eventId, user, 'id,event_date,start_time');
      const body = await input(request);
      const motivo = typeof body?.justificativa === 'string' ? body.justificativa.trim().slice(0, JUSTIFICATIVA_MAX) : '';
      if (!motivo) fail('justificativa_required', 400);
      const existing = rows(await db.from('event_rsvp').select('id').eq('event_id', eventId).eq('member_id', user.member_id).eq('owner_id', user.id).limit(1));
      if (!existing.length) fail('rsvp_not_found', 404);
      const instant = eventInstant(evt);
      const tardia = instant !== null && Date.now() >= instant - RSVP_LOCK_MS;
      const updated = rows(await db.from('event_rsvp').update({ justificativa: motivo, justificativa_tardia: tardia }).eq('id', existing[0].id).eq('owner_id', user.id).select(RSVP_FIELDS));
      return Response.json(updated[0]);
    }

    // ---- Presença real: depois do evento, a liderança confere quem foi e quem confirmou mas faltou ----
    const rsvpConfer = path.match(/^\/api\/events\/([0-9a-f-]{36})\/rsvp\/conferir$/);
    if (rsvpConfer && uuid(rsvpConfer[1]) && method === 'POST') {
      await chamada();
      const eventId = rsvpConfer[1];
      const evt = await owned('events', eventId, user, 'id,event_date,start_time');
      const instant = eventInstant(evt);
      if (instant !== null && Date.now() < instant) fail('event_not_started', 409);
      const body = await input(request);
      if (!uuid(body?.member_id)) fail('invalid_input', 400);
      await owned('members', body.member_id, user, 'id');
      const real = oneOf(body?.presenca_real, [...PRESENCA_REAL, 'limpar'], null);
      if (!real) fail('invalid_input', 400);
      const existing = rows(await db.from('event_rsvp').select('id').eq('event_id', eventId).eq('member_id', body.member_id).eq('owner_id', user.id).limit(1));
      if (!existing.length) {
        if (real === 'limpar') fail('rsvp_not_found', 404);
        // Sem marcação prévia a presença real é o próprio registro: foi = confirmado, não foi = ausente.
        const inserted = rows(await db.from('event_rsvp').insert({ id: crypto.randomUUID(), event_id: eventId, member_id: body.member_id, owner_id: user.id, status: real === 'foi' ? 'confirmado' : 'ausente', presenca_real: real }).select(RSVP_FIELDS));
        await audit(user, 'rsvp_conferir', 'rsvp', body.member_id, { event_id: eventId, presenca_real: real });
        return Response.json(inserted[0], { status: 201 });
      }
      const updated = rows(await db.from('event_rsvp').update({ presenca_real: real === 'limpar' ? null : real }).eq('id', existing[0].id).eq('owner_id', user.id).select(RSVP_FIELDS));
      await audit(user, 'rsvp_conferir', 'rsvp', body.member_id, { event_id: eventId, presenca_real: real });
      return Response.json(updated[0]);
    }

    // ---- Botão da tela de conferência: manda só este evento ao grupo, com a lista conferida ----
    const rsvpBroadcast = path.match(/^\/api\/events\/([0-9a-f-]{36})\/whatsapp$/);
    if (rsvpBroadcast && uuid(rsvpBroadcast[1]) && method === 'POST') {
      await chamada();
      await input(request);
      const eventId = rsvpBroadcast[1];
      const evt = await owned('events', eventId, user, 'id,title,kind,event_date,start_time,end_time,location,meetup_time,meetup_location,description');
      const instant = eventInstant(evt);
      if (instant !== null && Date.now() < instant) fail('event_not_started', 409);
      const marks = rows(await db.from('event_rsvp').select('member_id,status,presenca_real,justificativa,justificativa_tardia').eq('event_id', eventId).eq('owner_id', user.id).limit(500));
      const nameOf = Object.fromEntries(rows(await db.from('members').select('id,name').eq('owner_id', user.id).limit(300)).map(m => [m.id, m.name]));
      const conferida = marks.some(m => m.presenca_real);
      const picked = (conferida ? marks.filter(m => m.presenca_real === 'foi') : marks.filter(m => m.status === 'confirmado'))
        .map(m => nameOf[m.member_id] || '—');
      const absent = conferida ? marks.filter(m => m.presenca_real === 'nao_foi').map(m => ({
        name: nameOf[m.member_id] || '—',
        justificativa: m.justificativa || null,
        tardia: !!m.justificativa_tardia,
      })) : [];
      try {
        const count = await sendEventRecap(evt, picked, conferida ? 'Esteve presente' : 'Confirmados', absent);
        await audit(user, 'whatsapp_send', 'event', eventId, { count, conferida });
        return Response.json({ ok: true, count, conferida });
      } catch (error) {
        fail(error?.message === 'whatsapp_not_configured' ? 'whatsapp_not_configured' : 'whatsapp_unavailable', 502);
      }
    }

    // ---- Mensalidade: livro-razão por competência (sem registrar valores) ----
    const MENSALIDADE_COLS = 'id,member_id,competencia,status,observacao,created_at,updated_at';
    if (path === '/api/mensalidade' && method === 'GET') {
      return Response.json(rows(await db.from('mensalidade').select(MENSALIDADE_COLS).eq('owner_id', user.id).order('competencia', { ascending: true }).limit(1000)));
    }
    if (path === '/api/mensalidade' && method === 'PUT') {
      await mensalidadeEdit();
      const body = await input(request);
      if (!uuid(body?.member_id)) fail('invalid_input', 400);
      await owned('members', body.member_id, user);
      if (!isCompetencia(body?.competencia)) fail('invalid_input', 400);
      const status = oneOf(body?.status, MENSALIDADE_STATUS, null);
      if (!status) fail('invalid_input', 400);
      const observacao = text(body?.observacao, 300);
      const existing = rows(await db.from('mensalidade').select('id').eq('owner_id', user.id).eq('member_id', body.member_id).eq('competencia', body.competencia).limit(1));
      const now = new Date().toISOString();
      // Pendente sem observação é o estado padrão do mês: a linha deixa de existir.
      if (status === 'pendente' && !observacao) {
        if (existing.length) {
          rows(await db.from('mensalidade').delete().eq('id', existing[0].id).eq('owner_id', user.id));
          await audit(user, 'mensalidade_update', 'mensalidade', body.competencia, { member_id: body.member_id, status, removed: true });
        }
        return Response.json({ member_id: body.member_id, competencia: body.competencia, status: 'pendente', observacao: null, removed: true });
      }
      if (existing.length) {
        const updated = rows(await db.from('mensalidade').update({ status, observacao, updated_at: now }).eq('id', existing[0].id).eq('owner_id', user.id).select(MENSALIDADE_COLS));
        if (!updated?.length) fail('not_found', 404);
        await audit(user, 'mensalidade_update', 'mensalidade', body.competencia, { member_id: body.member_id, status, fields: Object.keys(body) });
        return Response.json(updated[0]);
      }
      const inserted = rows(await db.from('mensalidade').insert({ id: crypto.randomUUID(), owner_id: user.id, member_id: body.member_id, competencia: body.competencia, status, observacao, created_at: now, updated_at: now }).select(MENSALIDADE_COLS));
      await audit(user, 'mensalidade_update', 'mensalidade', body.competencia, { member_id: body.member_id, status, fields: Object.keys(body) });
      return Response.json(inserted[0], { status: 201 });
    }

    // ---- Contas mensais do clube: aluguel, água, luz e internet (só diretoria) ----
    // Núcleo da leitura por IA, usado pelo comprovante fixo e pelo anexo das notas: a prévia em JPEG
    // (primeira página do PDF, renderizada no aparelho) tem prioridade sobre o anexo, que pode ser PDF.
    async function extrairLeitura(conta, arquivoPath, previewKey) {
      let fonte = null;
      try {
        const previa = await storage.download(previewKey);
        const declarado = previa.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
        // A prévia sobe pelo URL assinado: o tipo declarado vem do aparelho, a assinatura do arquivo não.
        const bytes = previa.ok && previa.body && IMAGE_TYPES.includes(declarado) ? await readBytes(previa, RECEIPT_MAX_BYTES) : null;
        const real = bytes && sniffImageType(bytes);
        if (bytes && real) fonte = { bytes, contentType: real, proprio: false };
        else await previa.body?.cancel().catch(() => {});
      } catch { /* sem prévia: o PDF anexado continua servindo para consulta */ }
      if (!fonte) {
        const downloaded = await storage.download(arquivoPath);
        const type = downloaded.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
        // A visão lê imagem; PDF sem prévia renderizada no aparelho fica só como anexo de consulta.
        if (!downloaded.ok || !downloaded.body || !IMAGE_TYPES.includes(type)) {
          await downloaded.body?.cancel().catch(() => {}); fail('ai_receipt_unsupported', 422);
        }
        fonte = { bytes: await readBytes(downloaded, RECEIPT_MAX_BYTES), contentType: type, proprio: true };
      }
      if (fonte.bytes.length === 0) fail('ai_receipt_unsupported', 422);
      try {
        return await ai.readReceipt({
          conta, imageBytes: fonte.bytes, contentType: fonte.contentType,
          onSession: async () => { /* sessão efêmera: a leitura é confirmada no corpo da resposta */ },
          deadline: Date.now() + 50000,
        });
      } catch (error) {
        if (error instanceof BackendError) throw error;
        // A prévia é descartável: sem ela a próxima leitura renderiza o PDF de novo.
        if (!fonte.proprio) { try { await storage.remove([previewKey]); } catch { /* melhor sorte na próxima */ } }
        fail(error?.code || 'ai_service_unavailable', error?.status || 503);
      }
    }
    const CONTAS_COLS = 'id,categoria,competencia,valor_cents,vencimento,status,observacao,comprovante_path,created_at,updated_at';
    const contaOut = r => {
      const { comprovante_path, updated_at, ...c } = r;
      return { ...c, has_comprovante: !!comprovante_path, comprovante_version: photoVersion({ photo_path: comprovante_path, updated_at }) };
    };
    const loadConta = async (categoria, competencia) => {
      const r = rows(await db.from('contas').select(CONTAS_COLS).eq('owner_id', user.id).eq('categoria', categoria).eq('competencia', competencia).limit(1))[0];
      return r ? contaOut(r) : { categoria, competencia, valor_cents: null, vencimento: null, status: 'pendente', observacao: null, has_comprovante: false, comprovante_version: null };
    };
    if (path === '/api/contas' && method === 'GET') {
      await contas();
      const list = rows(await db.from('contas').select(CONTAS_COLS).eq('owner_id', user.id).order('competencia', { ascending: true }).limit(1000));
      return Response.json(list.map(contaOut));
    }
    if (path === '/api/contas' && method === 'PUT') {
      await contas();
      const body = await input(request);
      const categoria = oneOf(body?.categoria, CONTAS_CATEGORIAS, null);
      if (!categoria) fail('invalid_input', 400);
      if (!isCompetencia(body?.competencia)) fail('invalid_input', 400);
      const status = oneOf(body?.status, CONTAS_STATUS, null);
      if (!status) fail('invalid_input', 400);
      const valor_cents = cents(body?.valor_cents);
      const vencimento = body?.vencimento ? (isDate(body.vencimento) ? body.vencimento : fail('invalid_input', 400)) : null;
      const observacao = text(body?.observacao, 300);
      const existing = rows(await db.from('contas').select('id,comprovante_path').eq('owner_id', user.id).eq('categoria', categoria).eq('competencia', body.competencia).limit(1));
      const now = new Date().toISOString();
      const contaId = `${categoria}/${body.competencia}`;
      // Mês totalmente vazio (e sem comprovante) deixa de existir: a grade volta ao padrão pendente.
      if (status === 'pendente' && valor_cents === null && !vencimento && !observacao && !existing[0]?.comprovante_path) {
        if (existing.length) {
          rows(await db.from('contas').delete().eq('id', existing[0].id).eq('owner_id', user.id));
          await audit(user, 'contas_update', 'conta', contaId, { status, removed: true });
        }
        return Response.json({ categoria, competencia: body.competencia, status: 'pendente', valor_cents: null, vencimento: null, observacao: null, has_comprovante: false, comprovante_version: null, removed: true });
      }
      if (existing.length) {
        const updated = rows(await db.from('contas').update({ valor_cents, vencimento, status, observacao, updated_at: now }).eq('id', existing[0].id).eq('owner_id', user.id).select(CONTAS_COLS));
        if (!updated?.length) fail('not_found', 404);
        await audit(user, 'contas_update', 'conta', contaId, { status, fields: Object.keys(body) });
        return Response.json(contaOut(updated[0]));
      }
      const inserted = rows(await db.from('contas').insert({ id: crypto.randomUUID(), owner_id: user.id, categoria, competencia: body.competencia, valor_cents, vencimento, status, observacao, created_at: now, updated_at: now }).select(CONTAS_COLS));
      await audit(user, 'contas_update', 'conta', contaId, { status, fields: Object.keys(body) });
      return Response.json(contaOut(inserted[0]), { status: 201 });
    }
    const receiptRoute = path.match(/^\/api\/contas\/([a-z]+)\/([0-9]{4}-[0-9]{2})\/comprovante(\/confirm|\/parse|\/leitura)?$/);
    if (receiptRoute) {
      await contas();
      const categoria = CONTAS_SLUG[receiptRoute[1]];
      if (!categoria || !isCompetencia(receiptRoute[2])) fail('invalid_input', 400);
      const competencia = receiptRoute[2];
      // A chave é derivada do clube + conta + competência: o cliente nunca informa caminho de objeto.
      const base = `contas/${user.id}/${receiptRoute[1]}-${competencia}`;
      const key = `${base}.bin`;
      // Pré-visualização do PDF, gerada no aparelho: a visão da nuvem só recebe imagem.
      const previewKey = `${base}.leitura.bin`;
      const row = rows(await db.from('contas').select('id,valor_cents,vencimento,status,observacao,comprovante_path').eq('owner_id', user.id).eq('categoria', categoria).eq('competencia', competencia).limit(1))[0] ?? null;
      if (method === 'POST' && !receiptRoute[3]) {
        try { await storage.remove([key, previewKey]); } catch { /* ainda sem comprovante */ }
        return Response.json(await storage.createSignedUploadUrl(key, { upsert: false }), { status: 201 });
      }
      if (receiptRoute[3] === '/leitura') {
        if (method !== 'POST') fail('not_found', 404);
        if (!row?.comprovante_path) fail('receipt_missing', 409);
        // Cada leitura reescreve a prévia: remover antes deixa o objeto novo, não o anterior.
        try { await storage.remove([previewKey]); } catch { /* ainda sem prévia */ }
        return Response.json(await storage.createSignedUploadUrl(previewKey, { upsert: true }), { status: 201 });
      }
      if (receiptRoute[3] === '/parse') {
        if (method !== 'POST') fail('not_found', 404);
        if (!row?.comprovante_path) fail('receipt_missing', 409);
        // O anexo continua o PDF original; para a leitura usa-se a prévia em JPEG quando existe.
        const result = await extrairLeitura(`${categoria}/${competencia}`, row.comprovante_path, previewKey);
        if (result.pending) return Response.json({ status: 'pending' }, { status: 202 });
        const leitura = result.extraction;
        const now = new Date().toISOString();
        // Relê a linha: a diretoria pode ter editado enquanto a IA respondia.
        const atual = rows(await db.from('contas').select('id,valor_cents,vencimento,status,observacao').eq('id', row.id).eq('owner_id', user.id).limit(1))[0] ?? row;
        // Preenchimento não destrutivo: nunca apaga o que a diretoria já digitou e só marca pago
        // quando o próprio documento comprova o pagamento.
        const patch = { updated_at: now };
        if (leitura.valor_cents !== null && atual.valor_cents === null) patch.valor_cents = leitura.valor_cents;
        if (leitura.vencimento && !atual.vencimento) patch.vencimento = leitura.vencimento;
        if (leitura.observacao && !atual.observacao) patch.observacao = leitura.observacao;
        if (leitura.pago && atual.status !== 'pago' && atual.status !== 'isento') patch.status = 'pago';
        const updated = rows(await db.from('contas').update(patch).eq('id', row.id).eq('owner_id', user.id).select(CONTAS_COLS));
        if (!updated?.length) fail('not_found', 404);
        return Response.json({ conta: contaOut(updated[0]), leitura });
      }
      if (method === 'POST') {
        let uploaded;
        try { uploaded = await storage.download(key); }
        catch (error) { if (error?.code === 'storage_object_not_found') fail('upload_pending', 409); throw error; }
        await verifyReceipt(uploaded);
        const now = new Date().toISOString();
        if (row) rows(await db.from('contas').update({ comprovante_path: key, updated_at: now }).eq('id', row.id).eq('owner_id', user.id));
        else rows(await db.from('contas').insert({ id: crypto.randomUUID(), owner_id: user.id, categoria, competencia, valor_cents: null, vencimento: null, status: 'pendente', observacao: null, comprovante_path: key, created_at: now, updated_at: now }));
        return Response.json(await loadConta(categoria, competencia));
      }
      if (method === 'DELETE') {
        if (row?.comprovante_path) { try { await storage.remove([row.comprovante_path, previewKey]); } catch { /* arquivo já se foi */ } }
        if (row) rows(await db.from('contas').update({ comprovante_path: null, updated_at: new Date().toISOString() }).eq('id', row.id).eq('owner_id', user.id));
        return Response.json(await loadConta(categoria, competencia));
      }
      if (method === 'GET') {
        if (!row?.comprovante_path) fail('not_found', 404);
        const downloaded = await storage.download(row.comprovante_path);
        const type = downloaded.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
        if (!downloaded.ok || !downloaded.body || !RECEIPT_TYPES.has(type)) {
          await downloaded.body?.cancel().catch(() => {}); fail('not_found', 404);
        }
        return new Response(downloaded.body, {
          headers: {
            'content-type': type, 'cache-control': 'private, max-age=300', vary: 'cookie',
            'content-disposition': `inline; filename="comprovante-${receiptRoute[1]}-${competencia}.${RECEIPT_TYPES.get(type)}"`,
          },
        });
      }
      fail('not_found', 404);
    }

    // ---- Notas avulsas do mês (bebida do rolê e outras despesas): título livre, sem limite de linhas ----
    const NOTAS_COLS = 'id,competencia,titulo,valor_cents,data,status,observacao,arquivo_path,created_at,updated_at';
    const notaOut = r => {
      const { arquivo_path, updated_at, ...n } = r;
      return { ...n, has_arquivo: !!arquivo_path, arquivo_version: photoVersion({ photo_path: arquivo_path, updated_at }) };
    };
    const notaTitulo = v => text(v, 80, true);
    const notaData = v => (v === null || v === undefined || v === '' ? null : (isDate(v) ? v : fail('invalid_input', 400)));
    if (path === '/api/contas/notas' && method === 'GET') {
      await contas();
      const list = rows(await db.from('conta_notas').select(NOTAS_COLS).eq('owner_id', user.id).order('created_at', { ascending: true }).limit(1000));
      return Response.json(list.map(notaOut));
    }
    if (path === '/api/contas/notas' && method === 'POST') {
      await contas();
      const body = await input(request);
      if (!isCompetencia(body?.competencia)) fail('invalid_input', 400);
      const status = oneOf(body?.status, CONTAS_STATUS, body?.status === undefined ? 'pendente' : null);
      if (!status) fail('invalid_input', 400);
      const { row, created } = await createIdempotent('conta_notas', body?.id, user, {
        competencia: body.competencia, titulo: notaTitulo(body?.titulo), valor_cents: cents(body?.valor_cents),
        data: notaData(body?.data), status,
        observacao: text(body?.observacao, 300), updated_at: new Date().toISOString(),
      }, NOTAS_COLS);
      if (created) await audit(user, 'nota_create', 'nota', row.id, { titulo: row.titulo, competencia: row.competencia });
      return Response.json(notaOut(row), { status: created ? 201 : 200 });
    }
    const notaRota = path.match(/^\/api\/contas\/notas\/([0-9a-f-]{36})(?:\/(arquivo)(?:\/(confirm|parse|leitura))?)?$/);
    if (notaRota) {
      await contas();
      const id = notaRota[1];
      const nota = await owned('conta_notas', id, user, NOTAS_COLS);
      if (!notaRota[2]) {
        if (method === 'PATCH') {
          const body = await input(request);
          const patch = { updated_at: new Date().toISOString() };
          if (body?.titulo !== undefined) patch.titulo = notaTitulo(body.titulo);
          if (body?.competencia !== undefined) {
            if (!isCompetencia(body.competencia)) fail('invalid_input', 400);
            patch.competencia = body.competencia;
          }
          if (body?.valor_cents !== undefined) patch.valor_cents = cents(body.valor_cents);
          if (body?.data !== undefined) patch.data = notaData(body.data);
          if (body?.status !== undefined) {
            const status = oneOf(body.status, CONTAS_STATUS, null);
            if (!status) fail('invalid_input', 400);
            patch.status = status;
          }
          if (body?.observacao !== undefined) patch.observacao = text(body.observacao, 300);
          if (Object.keys(patch).length === 1) fail('invalid_input', 400);
          const updated = rows(await db.from('conta_notas').update(patch).eq('id', id).eq('owner_id', user.id).select(NOTAS_COLS));
          if (!updated?.length) fail('not_found', 404);
          await audit(user, 'nota_update', 'nota', id, { fields: fieldNames(patch) });
          return Response.json(notaOut(updated[0]));
        }
        if (method === 'DELETE') {
          // Apagar a nota leva o arquivo junto: a chave é derivada do id, nunca vem do cliente.
          try { await storage.remove([nota.arquivo_path || `contas/${user.id}/nota-${id}.bin`, `contas/${user.id}/nota-${id}.leitura.bin`]); } catch { /* nota nunca teve anexo */ }
          rows(await db.from('conta_notas').delete().eq('id', id).eq('owner_id', user.id));
          await audit(user, 'nota_delete', 'nota', id, null);
          return Response.json({ ok: true, removed: true });
        }
        fail('not_found', 404);
      }
      const key = `contas/${user.id}/nota-${id}.bin`;
      const previewKey = `contas/${user.id}/nota-${id}.leitura.bin`;
      const recarregar = async () => notaOut(rows(await db.from('conta_notas').select(NOTAS_COLS).eq('id', id).eq('owner_id', user.id).limit(1))[0]);
      if (method === 'POST' && !notaRota[3]) {
        try { await storage.remove([key, previewKey]); } catch { /* nota ainda sem anexo */ }
        return Response.json(await storage.createSignedUploadUrl(key, { upsert: false }), { status: 201 });
      }
      if (notaRota[3] === 'leitura') {
        if (method !== 'POST') fail('not_found', 404);
        if (!nota.arquivo_path) fail('receipt_missing', 409);
        // Cada leitura reescreve a prévia: remover antes deixa o objeto novo, não o anterior.
        try { await storage.remove([previewKey]); } catch { /* ainda sem prévia */ }
        return Response.json(await storage.createSignedUploadUrl(previewKey, { upsert: true }), { status: 201 });
      }
      if (notaRota[3] === 'parse') {
        if (method !== 'POST') fail('not_found', 404);
        if (!nota.arquivo_path) fail('receipt_missing', 409);
        const result = await extrairLeitura(`nota/${nota.competencia}`, nota.arquivo_path, previewKey);
        if (result.pending) return Response.json({ status: 'pending' }, { status: 202 });
        const leitura = result.extraction;
        // Relê a linha: a diretoria pode ter editado enquanto a IA respondia.
        const atual = rows(await db.from('conta_notas').select('id,valor_cents,data,status,observacao').eq('id', id).eq('owner_id', user.id).limit(1))[0] ?? nota;
        // Preenchimento não destrutivo: o que a diretoria digitou fica, e só marca pago se o documento comprova.
        const patch = { updated_at: new Date().toISOString() };
        if (leitura.valor_cents !== null && atual.valor_cents === null) patch.valor_cents = leitura.valor_cents;
        if (leitura.vencimento && !atual.data) patch.data = leitura.vencimento;
        if (leitura.observacao && !atual.observacao) patch.observacao = leitura.observacao;
        if (leitura.pago && atual.status !== 'pago' && atual.status !== 'isento') patch.status = 'pago';
        const updated = rows(await db.from('conta_notas').update(patch).eq('id', id).eq('owner_id', user.id).select(NOTAS_COLS));
        if (!updated?.length) fail('not_found', 404);
        return Response.json({ nota: notaOut(updated[0]), leitura });
      }
      if (notaRota[3] === 'confirm') {
        if (method !== 'POST') fail('not_found', 404);
        let uploaded;
        try { uploaded = await storage.download(key); }
        catch (error) { if (error?.code === 'storage_object_not_found') fail('upload_pending', 409); throw error; }
        await verifyReceipt(uploaded);
        rows(await db.from('conta_notas').update({ arquivo_path: key, updated_at: new Date().toISOString() }).eq('id', id).eq('owner_id', user.id));
        return Response.json(await recarregar());
      }
      if (method === 'DELETE') {
        if (nota.arquivo_path) { try { await storage.remove([nota.arquivo_path, previewKey]); } catch { /* arquivo já se foi */ } }
        rows(await db.from('conta_notas').update({ arquivo_path: null, updated_at: new Date().toISOString() }).eq('id', id).eq('owner_id', user.id));
        return Response.json(await recarregar());
      }
      if (method === 'GET') {
        if (!nota.arquivo_path) fail('not_found', 404);
        const downloaded = await storage.download(nota.arquivo_path);
        const type = downloaded.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
        if (!downloaded.ok || !downloaded.body || !RECEIPT_TYPES.has(type)) {
          await downloaded.body?.cancel().catch(() => {}); fail('not_found', 404);
        }
        return new Response(downloaded.body, {
          headers: {
            'content-type': type, 'cache-control': 'private, max-age=300', vary: 'cookie',
            'content-disposition': `inline; filename="nota-${id}.${RECEIPT_TYPES.get(type)}"`,
          },
        });
      }
      fail('not_found', 404);
    }

    // ---- Caderno de fiados do bar: o bar lança o mês inteiro e quem acerta até a reunião paga 70% ----
    const FIADO_L_COLS = 'id,member_id,competencia,descricao,valor_cents,data,created_at,updated_at';
    const FIADO_A_COLS = 'id,member_id,competencia,valor_total_cents,desconto_cents,valor_devido_cents,valor_pago_cents,pago_em,observacao,updated_at';
    const fiadoDescricao = v => text(v, 60, true);
    // Fiado é dívida: lançamento sem valor não existe. Centavos inteiros, como no resto do financeiro.
    const fiadoReais = v => { if (!Number.isInteger(v) || v <= 0 || v > 50_000_000) fail('invalid_input', 400); return v; };
    const fiadoData = v => (v === null || v === undefined || v === '' ? null : (isDate(v) ? v : fail('invalid_input', 400)));
    const diaBRT = value => {
      const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(value)).map(x => [x.type, x.value]));
      return `${p.year}-${p.month}-${p.day}`;
    };
    const fiadoDevido = total => Math.round((total * (100 - FIADO_DESCONTO_PCT)) / 100);
    // Corte do mês = a última Reunião Ordinária da competência (cancelada não vale). Sem reunião não há prazo,
    // então o desconto continua de pé em vez de sumir por um cadastro que a diretoria ainda não fez.
    const fiadoPrazo = async competencia => {
      const ms = rows(await db.from('meetings').select('id,title,scheduled_at,status').eq('owner_id', user.id).eq('kind', 'Ordinária').order('scheduled_at', { ascending: true }).limit(200));
      const doMes = ms.filter(m => m.status !== 'cancelada' && diaBRT(m.scheduled_at).slice(0, 7) === competencia);
      const ultimo = doMes[doMes.length - 1] ?? null;
      return ultimo ? { meeting_id: ultimo.id, title: ultimo.title, scheduled_at: ultimo.scheduled_at, dia: diaBRT(ultimo.scheduled_at) } : null;
    };
    const fiadoTotalDoMes = async (memberId, competencia) => rows(await db.from('fiado_lancamentos').select('valor_cents')
      .eq('owner_id', user.id).eq('member_id', memberId).eq('competencia', competencia).limit(1000)).reduce((a, l) => a + (l.valor_cents ?? 0), 0);

    if (path === '/api/fiado' && method === 'GET') {
      const asked = new URL(request.url).searchParams.get('competencia');
      const competencia = asked ?? diaBRT(new Date().toISOString()).slice(0, 7);
      if (!isCompetencia(competencia)) fail('invalid_input', 400);
      const hoje = diaBRT(new Date().toISOString());
      const podeLancar = await fiadoAllowed();
      // Fora do cadastro do bar cada um vê só o próprio fiado; sem membro vinculado não há caderno.
      const alvo = podeLancar ? null : user.member_id;
      if (!podeLancar && !alvo) return Response.json({ competencia, prazo: null, pode_lancar: false, desconto_pct: FIADO_DESCONTO_PCT, hoje, membros: [] });
      const [lanc, acertos, roster] = await Promise.all([
        db.from('fiado_lancamentos').select(FIADO_L_COLS).eq('owner_id', user.id).eq('competencia', competencia).order('data', { ascending: true }).limit(1000),
        db.from('fiado_acertos').select(FIADO_A_COLS).eq('owner_id', user.id).eq('competencia', competencia).limit(500),
        db.from('members').select('id,name').eq('owner_id', user.id).order('name', { ascending: true }).limit(300),
      ]);
      const prazo = await fiadoPrazo(competencia);
      const nomes = Object.fromEntries(rows(roster).map(m => [m.id, m.name]));
      const acertoDe = Object.fromEntries(rows(acertos).filter(a => !alvo || a.member_id === alvo).map(a => [a.member_id, a]));
      const grupos = {};
      for (const l of rows(lanc)) {
        if (alvo && l.member_id !== alvo) continue;
        (grupos[l.member_id] ||= []).push(l);
      }
      const membros = [...new Set([...Object.keys(grupos), ...Object.keys(acertoDe)])].map(member_id => {
        const linhas = grupos[member_id] ?? [];
        const total_cents = linhas.reduce((a, l) => a + (l.valor_cents ?? 0), 0);
        const acerto = acertoDe[member_id] ?? null;
        // A data do acerto decide o desconto do mês inteiro; antes de acertar, a prévia é o dia de hoje.
        const referencia = acerto?.pago_em ?? hoje;
        const comDesconto = !prazo || referencia <= prazo.dia;
        const devido_cents = comDesconto ? fiadoDevido(total_cents) : total_cents;
        const pago_cents = acerto?.valor_pago_cents ?? 0;
        return {
          member_id, nome: nomes[member_id] ?? '—', lancamentos: linhas,
          total_cents, desconto_cents: total_cents - devido_cents, devido_cents, pago_cents,
          saldo_cents: Math.max(devido_cents - pago_cents, 0),
          pago_em: acerto?.pago_em ?? null, desconto_aplicado: !!acerto && comDesconto,
          vencido: !acerto && !!prazo && hoje > prazo.dia,
        };
      }).sort((a, b) => a.nome.localeCompare(b.nome));
      return Response.json({ competencia, prazo, pode_lancar: podeLancar, desconto_pct: FIADO_DESCONTO_PCT, hoje, membros });
    }
    if (path === '/api/fiado' && method === 'POST') {
      await fiado();
      const body = await input(request);
      if (!uuid(body?.member_id) || !isCompetencia(body?.competencia)) fail('invalid_input', 400);
      await owned('members', body.member_id, user, 'id,name');
      const { row, created } = await createIdempotent('fiado_lancamentos', body?.id, user, {
        member_id: body.member_id, competencia: body.competencia, descricao: fiadoDescricao(body?.descricao),
        valor_cents: fiadoReais(body?.valor_cents), data: fiadoData(body?.data), updated_at: new Date().toISOString(),
      }, FIADO_L_COLS);
      if (created) await audit(user, 'fiado_create', 'fiado', row.id, { member_id: row.member_id, competencia: row.competencia, valor_cents: row.valor_cents });
      return Response.json(row, { status: created ? 201 : 200 });
    }
    if (path === '/api/fiado/acerto' && method === 'PUT') {
      await fiado();
      const body = await input(request);
      if (!uuid(body?.member_id) || !isCompetencia(body?.competencia)) fail('invalid_input', 400);
      await owned('members', body.member_id, user, 'id,name');
      const existente = rows(await db.from('fiado_acertos').select(FIADO_A_COLS).eq('owner_id', user.id).eq('member_id', body.member_id).eq('competencia', body.competencia).limit(1))[0] ?? null;
      const pagoEm = body?.pago_em ? (isDate(body.pago_em) ? body.pago_em : fail('invalid_input', 400)) : null;
      // Acerto sem data é o "desfazer": o mês volta a aberto e o desconto vira prévia de novo.
      if (!pagoEm) {
        if (existente) {
          rows(await db.from('fiado_acertos').delete().eq('id', existente.id).eq('owner_id', user.id));
          await audit(user, 'fiado_acerto', 'fiado', existente.id, { member_id: body.member_id, competencia: body.competencia, removido: true });
        }
        return Response.json({ ok: true, removed: true });
      }
      const valor_total_cents = await fiadoTotalDoMes(body.member_id, body.competencia);
      if (!valor_total_cents) fail('invalid_input', 400);
      const prazo = await fiadoPrazo(body.competencia);
      const comDesconto = !prazo || pagoEm <= prazo.dia;
      const valor_devido_cents = comDesconto ? fiadoDevido(valor_total_cents) : valor_total_cents;
      // O desconto congela na linha do acerto: remarcar a reunião depois não reescreve o recibo do mês.
      const valores = {
        member_id: body.member_id, competencia: body.competencia, valor_total_cents,
        desconto_cents: valor_total_cents - valor_devido_cents, valor_devido_cents,
        valor_pago_cents: cents(body?.valor_pago_cents) ?? valor_devido_cents, pago_em: pagoEm,
        observacao: text(body?.observacao, 200), updated_at: new Date().toISOString(),
      };
      const row = existente
        ? rows(await db.from('fiado_acertos').update(valores).eq('id', existente.id).eq('owner_id', user.id).select(FIADO_A_COLS))[0]
        : rows(await db.from('fiado_acertos').insert({ id: uuid(body?.id) ? body.id : crypto.randomUUID(), owner_id: user.id, ...valores, created_at: new Date().toISOString() }).select(FIADO_A_COLS))[0];
      if (!row) fail('not_found', 404);
      await audit(user, 'fiado_acerto', 'fiado', row.id, { member_id: row.member_id, competencia: row.competencia, desconto: comDesconto, valor_pago_cents: row.valor_pago_cents });
      return Response.json(row, { status: existente ? 200 : 201 });
    }
    const fiadoLinha = path.match(/^\/api\/fiado\/([0-9a-f-]{36})$/);
    if (fiadoLinha && uuid(fiadoLinha[1])) {
      await fiado();
      const id = fiadoLinha[1];
      const linha = await owned('fiado_lancamentos', id, user, FIADO_L_COLS);
      if (method === 'PATCH') {
        const body = await input(request);
        const patch = { updated_at: new Date().toISOString() };
        if (body?.descricao !== undefined) patch.descricao = fiadoDescricao(body.descricao);
        if (body?.valor_cents !== undefined) patch.valor_cents = fiadoReais(body.valor_cents);
        if (body?.data !== undefined) patch.data = fiadoData(body.data);
        if (body?.competencia !== undefined) {
          if (!isCompetencia(body.competencia)) fail('invalid_input', 400);
          patch.competencia = body.competencia;
        }
        if (Object.keys(patch).length === 1) fail('invalid_input', 400);
        const updated = rows(await db.from('fiado_lancamentos').update(patch).eq('id', id).eq('owner_id', user.id).select(FIADO_L_COLS));
        if (!updated?.length) fail('not_found', 404);
        await audit(user, 'fiado_update', 'fiado', id, { fields: fieldNames(patch) });
        return Response.json(updated[0]);
      }
      if (method === 'DELETE') {
        rows(await db.from('fiado_lancamentos').delete().eq('id', id).eq('owner_id', user.id));
        await audit(user, 'fiado_delete', 'fiado', id, { member_id: linha.member_id, competencia: linha.competencia });
        return Response.json({ ok: true, removed: true });
      }
      fail('not_found', 404);
    }

    // ---- Estoque do clube: todos os membros consultam, diretoria e conselho cadastram ----
    const ESTOQUE_COLS = 'id,produto,quantidade,created_at,updated_at';
    const normProduto = s => String(s ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
    // Espaços repetidos no meio do nome não são escrita padrão: entram já colapsados.
    const textoProduto = (v) => text(v, 120, true).replace(/\s+/g, ' ');
    const qtdEstoque = v => { if (!Number.isInteger(v) || v < 0 || v > 1_000_000) fail('invalid_input', 400); return v; };
    if (path === '/api/estoque' && method === 'GET') {
      return Response.json(rows(await db.from('estoque').select(ESTOQUE_COLS).eq('owner_id', user.id).order('produto', { ascending: true }).limit(1000)));
    }
    if (path === '/api/estoque' && method === 'POST') {
      await estoqueEdit();
      const body = await input(request);
      const produto = textoProduto(body?.produto);
      const quantidade = qtdEstoque(body?.quantidade);
      const todos = rows(await db.from('estoque').select(ESTOQUE_COLS).eq('owner_id', user.id).limit(1000));
      const dup = todos.find(e => normProduto(e.produto) === normProduto(produto));
      if (dup && dup.id !== body?.id) return Response.json({ ...dup, duplicate: true });
      const { row, created } = await createIdempotent('estoque', body?.id, user, { produto, quantidade, updated_at: new Date().toISOString() }, ESTOQUE_COLS);
      if (created) await audit(user, 'estoque_create', 'estoque', row.id, { produto: row.produto });
      return Response.json(row, { status: created ? 201 : 200 });
    }
    const estoqueRota = path.match(/^\/api\/estoque\/([0-9a-f-]{36})$/);
    if (estoqueRota && uuid(estoqueRota[1])) {
      const id = estoqueRota[1];
      if (method === 'PATCH') {
        await estoqueEdit();
        const body = await input(request);
        const patch = {};
        if (body?.produto !== undefined) patch.produto = textoProduto(body.produto);
        if (body?.quantidade !== undefined) patch.quantidade = qtdEstoque(body.quantidade);
        if (!Object.keys(patch).length) fail('invalid_input', 400);
        await owned('estoque', id, user);
        if (patch.produto) {
          const todos = rows(await db.from('estoque').select('id,produto').eq('owner_id', user.id).limit(1000));
          if (todos.some(e => e.id !== id && normProduto(e.produto) === normProduto(patch.produto))) fail('duplicate_produto', 409);
        }
        const updated = rows(await db.from('estoque').update({ ...patch, updated_at: new Date().toISOString() }).eq('id', id).eq('owner_id', user.id).select(ESTOQUE_COLS));
        if (!updated?.length) fail('not_found', 404);
        await audit(user, 'estoque_update', 'estoque', id, { fields: fieldNames(patch) });
        return Response.json(updated[0]);
      }
      if (method === 'DELETE') {
        await estoqueEdit();
        await owned('estoque', id, user);
        rows(await db.from('estoque').delete().eq('id', id).eq('owner_id', user.id));
        await audit(user, 'estoque_delete', 'estoque', id, null);
        return Response.json({ ok: true, removed: true });
      }
    }

    // ---- Pacote do APK: o bundle embutido se atualiza pelo zip publicado neste site ----
    const RELEASE_COLS = 'id,build,version_name,zip_path,zip_sha256,zip_bytes,notes,created_at';
    const latestRelease = async () => rows(await db.from('app_releases').select(RELEASE_COLS).eq('owner_id', user.id).order('build', { ascending: false }).limit(1))[0] ?? null;
    if (path === '/api/app/version' && method === 'GET') {
      const latest = await latestRelease();
      if (!latest) return Response.json({ available: false, build: null });
      // build do bundle embutido vem do header (o APK também aceita comparar pelo corpo, mas o header não quebra cache).
      const current = Number.parseInt(request.headers.get('x-bundle-build') ?? new URL(request.url).searchParams.get('build') ?? '0', 10);
      return Response.json({
        available: Number.isSafeInteger(current) && current < latest.build,
        build: latest.build, version_name: latest.version_name, sha256: latest.zip_sha256,
        size_bytes: latest.zip_bytes, notes: latest.notes ?? null, published_at: latest.created_at,
        download: latest.zip_path ? await storage.createSignedUrl(latest.zip_path, 600) : null,
      });
    }
    if (path === '/api/app/releases' && method === 'GET') {
      await edit();
      return Response.json(rows(await db.from('app_releases').select(RELEASE_COLS).eq('owner_id', user.id).order('build', { ascending: false }).limit(50)));
    }

    // ---- APK em si: a tela Instalar baixa o instalador que o CI publica, sem link gravado na compilação ----
    if (path === '/api/app/apk' && method === 'GET') {
      // Falha fechado: sem o resolvedor (ou sem resposta dele) o instalador não inventa um endereço para o sócio.
      const release = await Promise.resolve(apk?.latest?.()).catch(() => null);
      if (!release?.url) fail('apk_unavailable', 503);
      return Response.json({ available: true, version_name: release.version_name ?? null, size_bytes: release.size_bytes ?? 0, published_at: release.published_at ?? null, url: release.url });
    }

    // A janela que o app desenha: os mesmos compromissos que o servidor manda ao grupo AGENDA 2027, com quem confirmou.
    if (path === '/api/whatsapp/agenda' && method === 'GET') {
      await agenda();
      return Response.json({ ...(await agendaJanela()), limite: JANELA_AGENDA });
    }
    if (path === '/api/whatsapp/agenda' && method === 'POST') {
      await edit();
      await input(request);
      const { list, confirmados } = await agendaBroadcast();
      try {
        const count = await sendAgendaList(list, confirmados);
        await audit(user, 'whatsapp_send', 'agenda', null, { count });
        return Response.json({ ok: true, count });
      } catch (error) {
        fail(error?.message === 'whatsapp_not_configured' ? 'whatsapp_not_configured' : 'whatsapp_unavailable', 502);
      }
    }
    // O JPEG da janela chega desenhado no navegador, cru no corpo (JSON tem teto de 16 KB). `motivo` separa o
    // reenvio manual — que força, porque foi pedido — do disparo automático, que só vale com tarefa marcada.
    if (path === '/api/whatsapp/agenda/imagem' && method === 'POST') {
      await agenda();
      const q = new URL(request.url).searchParams;
      const motivo = q.get('motivo') ?? 'botao';
      if (motivo !== 'botao' && motivo !== 'auto') fail('invalid_input', 400);
      const bytes = await readBytes(request, 2 * 1024 * 1024);
      const type = sniffImageType(bytes);
      if (!bytes.length || !IMAGE_TYPES.includes(type)) fail('invalid_upload', 422);
      const janela = await agendaJanela();
      if (!janela.eventos.length) fail('agenda_vazia', 409);
      if (motivo === 'auto') {
        const marca = await lerMarca(chaveAgendaJanela(janela.desde));
        if (marca?.record?.enviado_em || !marca?.record?.pedido_app_em) fail('agenda_sem_tarefa', 409);
      }
      let enviado = null;
      try { enviado = await enviarAgenda({ imagem: { bytes, type }, automatico: motivo === 'auto', forcar: motivo === 'botao' }); }
      catch (error) { fail(error?.message === 'whatsapp_not_configured' ? 'whatsapp_not_configured' : 'whatsapp_unavailable', 502); }
      if (!enviado) fail('agenda_enviando', 409);
      return Response.json({ ok: true, enviado });
    }
    // Botão "Enviar ata ao grupo" na sala: aqui o erro de envio chega ao usuário em vez de virar silêncio.
    if (path === '/api/whatsapp/ata' && method === 'POST') {
      await edit();
      const body = await input(request);
      const meetingId = String(body?.meeting_id ?? '');
      if (!uuid(meetingId)) fail('invalid_input', 400);
      await owned('meetings', meetingId, user, 'id,title');
      try {
        const chars = await sendMeetingAta(await meetingAta(meetingId));
        await audit(user, 'whatsapp_send', 'meeting', meetingId, { ata: true, manual: true });
        return Response.json({ ok: true, chars });
      } catch (error) {
        fail(error?.message === 'whatsapp_not_configured' ? 'whatsapp_not_configured' : 'whatsapp_unavailable', 502);
      }
    }
    if (path === '/api/email/agenda' && method === 'POST') {
      await edit();
      await input(request);
      if (!email || typeof email.configured !== 'function' || !email.configured()) fail('email_not_configured', 502);
      const { list, confirmados } = await agendaBroadcast();
      const recipients = await emailRecipients();
      if (!recipients.length) fail('no_recipients', 400);
      const { subject, html, text } = agendaEmail(list, confirmados);
      try {
        const sent = await email.send(recipients.map(to => ({ to: [to], subject, html, text })));
        await audit(user, 'email_send', 'agenda', null, { count: list.length, recipients: sent });
        return Response.json({ ok: true, count: list.length, recipients: sent });
      } catch (error) {
        fail(error?.message === 'email_not_configured' ? 'email_not_configured' : 'email_unavailable', 502);
      }
    }
    // Prova do transporte sem tocar em mais ninguém: a mesma mensagem vai só para o e-mail da própria conta.
    if (path === '/api/email/teste' && method === 'POST') {
      await edit();
      if (!email || typeof email.configured !== 'function' || !email.configured()) fail('email_not_configured', 502);
      const to = String(user.email).toLowerCase();
      const { list, confirmados } = await agendaBroadcast();
      const { subject, html, text } = agendaEmail(list, confirmados);
      try {
        await email.send([{ to: [to], subject: `[teste] ${subject}`, html, text }]);
        await audit(user, 'email_send', 'teste', null, { count: list.length });
        return Response.json({ ok: true, count: list.length });
      } catch (error) {
        fail(error?.message === 'email_not_configured' ? 'email_not_configured' : 'email_unavailable', 502);
      }
    }
    if (path === '/api/whatsapp/invite' && method === 'POST') {
      await edit();
      const body = await input(request);
      const memberId = uuid(body?.member_id) ? body.member_id : null;
      if (!memberId) fail('invalid_input', 400);
      const m = await owned('members', memberId, user, 'id,name,phone');
      const number = normalizePhone(m.phone);
      if (!number) fail('phone_required', 400);
      const url = typeof body?.url === 'string' ? body.url.trim() : '';
      if (!/^https:\/\/[^\s]+\/\?convite=[A-Za-z0-9_-]{43}$/.test(url)) fail('invalid_input', 400);
      try {
        await sendInviteWhatsApp(number, m.name, url);
        await audit(user, 'whatsapp_send', 'member', memberId, { invite: true });
        return Response.json({ ok: true, sent: true, number });
      } catch (error) {
        fail(error?.message === 'whatsapp_not_configured' ? 'whatsapp_not_configured' : 'whatsapp_unavailable', 502);
      }
    }

    // ---- Flyers / AI ----
    if (path === '/api/flyers' && method === 'GET') {
      return Response.json(rows(await db.from('flyers').select('id,status,extraction,error,created_at').eq('owner_id', user.id).order('created_at', { ascending: false }).limit(50)));
    }
    if (path === '/api/flyers' && method === 'POST') {
      // Qualquer membro autenticado pode enviar um panfleto (só adicionar; exclusão continua só admin).
      const id = crypto.randomUUID(); const objectPath = `flyers/${id}`;
      rows(await db.from('flyers').insert({ id, owner_id: user.id, object_path: objectPath, status: 'pending' }));
      const signed = await storage.createSignedUploadUrl(objectPath, { upsert: false });
      return Response.json({ id, ...signed }, { status: 201 });
    }
    const flyer = path.match(/^\/api\/flyers\/([0-9a-f-]{36})$/);
    if (flyer && uuid(flyer[1]) && method === 'GET') {
      const row = await owned('flyers', flyer[1], user, 'id,status,extraction,error,created_at');
      return Response.json(row);
    }
    if (flyer && uuid(flyer[1]) && method === 'DELETE') {
      await edit();
      const row = await owned('flyers', flyer[1], user, 'id,owner_id,object_path');
      try { await storage.remove([row.object_path]); } catch { /* object may already be gone */ }
      rows(await db.from('flyers').delete().eq('id', flyer[1]).eq('owner_id', user.id));
      await audit(user, 'flyer_delete', 'flyer', flyer[1], null);
      return Response.json({ ok: true });
    }
    const flyerAction = path.match(/^\/api\/flyers\/([0-9a-f-]{36})\/(complete|parse|download)$/);
    if (flyerAction && uuid(flyerAction[1]) && method === 'POST') {
      // complete/parse/download operam sobre o próprio panfleto do membro (owned abaixo garante a posse).
      const row = await owned('flyers', flyerAction[1], user, 'id,owner_id,object_path,status,session_id,extraction');
      const action = flyerAction[2];
      if (action === 'download') {
        if (row.status === 'pending') fail('upload_pending', 409);
        return Response.json(await storage.createSignedUrl(row.object_path, 120));
      }
      if (action === 'complete') {
        let uploaded;
        try { uploaded = await storage.download(row.object_path); }
        catch (error) { if (error?.code === 'storage_object_not_found') fail('upload_pending', 409); throw error; }
        await verifyImage(uploaded);
        rows(await db.from('flyers').update({ status: 'ready' }).eq('id', row.id).eq('owner_id', user.id).eq('status', 'pending'));
        return Response.json({ id: row.id, status: 'ready' });
      }
      // parse
      if (row.status === 'pending') fail('upload_pending', 409);
      if (row.status === 'parsed') return Response.json({ status: 'parsed', extraction: row.extraction });
      if (row.status === 'ready' || row.status === 'failed') {
        rows(await db.from('flyers').update({ status: 'parsing', error: null }).eq('id', row.id).eq('owner_id', user.id).eq('status', row.status));
      }
      let imageBytes = null, contentType = 'image/jpeg';
      if (!row.session_id) {
        let downloaded;
        try { downloaded = await storage.download(row.object_path); }
        catch (error) { if (error?.code === 'storage_object_not_found') fail('upload_pending', 409); throw error; }
        contentType = downloaded.headers.get('content-type')?.split(';')[0].trim().toLowerCase() || 'image/jpeg';
        if (!IMAGE_TYPES.includes(contentType)) { await downloaded.body?.cancel().catch(() => {}); fail('invalid_upload', 422); }
        imageBytes = await readBytes(downloaded, 2 * 1024 * 1024);
        if (imageBytes.length === 0) fail('invalid_upload', 422);
      }
      try {
        const result = await ai.parseFlyer({
          flyerId: row.id, sessionId: row.session_id, imageBytes, contentType,
          onSession: async sid => { rows(await db.from('flyers').update({ session_id: sid }).eq('id', row.id).eq('owner_id', user.id)); },
          deadline: Date.now() + 45000,
        });
        if (result.pending) return Response.json({ status: 'parsing' }, { status: 202 });
        rows(await db.from('flyers').update({ status: 'parsed', extraction: result.extraction, error: null }).eq('id', row.id).eq('owner_id', user.id));
        return Response.json({ status: 'parsed', extraction: result.extraction });
      } catch (error) {
        const code = error instanceof BackendError ? error.code : (error?.code || 'ai_service_unavailable');
        rows(await db.from('flyers').update({ status: 'failed', error: code }).eq('id', row.id).eq('owner_id', user.id));
        if (error instanceof BackendError) throw error;
        fail(code, error?.status || 503);
      }
    }

    // ---- Ranking de presença ----
    // Duas chamadas alimentam o ranking: a da reunião (attendance) e a conferida no evento (presenca_real).
    if (path === '/api/ranking' && method === 'GET') {
      const [chamadas, conferidas, roster] = await Promise.all([
        db.from('attendance').select('meeting_id,member_id,status').eq('owner_id', user.id).limit(1000),
        db.from('event_rsvp').select('event_id,member_id,presenca_real').eq('owner_id', user.id).limit(1000),
        db.from('members').select('id,name,nickname,active').eq('owner_id', user.id).order('name', { ascending: true }).limit(300),
      ]);
      const presentes = rows(chamadas).filter(r => r.status === 'presente');
      // Só conta o que a liderança conferiu na chamada do evento ('foi'); confirmação de agenda não é presença.
      const noEvento = rows(conferidas).filter(r => r.presenca_real === 'foi');
      const somar = (lista, chave) => lista.reduce((m, r) => m.set(r[chave], (m.get(r[chave]) ?? 0) + 1), new Map());
      const emReuniao = somar(presentes, 'member_id');
      const emEvento = somar(noEvento, 'member_id');
      const itens = rows(roster).filter(m => m.active !== false).map(m => {
        const reunioes = emReuniao.get(m.id) ?? 0;
        const eventos = emEvento.get(m.id) ?? 0;
        return { member_id: m.id, nome: m.name, apelido: m.nickname ?? null, reunioes, eventos, total: reunioes + eventos };
      }).sort((a, b) => b.total - a.total || a.nome.localeCompare(b.nome));
      const meu = user.member_id ? itens.findIndex(i => i.member_id === user.member_id) : -1;
      return Response.json({
        itens,
        base: { reunioes: new Set(presentes.map(r => r.meeting_id)).size, eventos: new Set(noEvento.map(r => r.event_id)).size },
        eu: meu >= 0 ? { posicao: meu + 1, ...itens[meu] } : null,
      });
    }

    // ---- Summary ----
    if (path === '/api/summary' && method === 'GET') {
      const activeMembers = rows(await db.from('members').select('id').eq('owner_id', user.id).eq('active', true).limit(300));
      const meetings = rows(await db.from('meetings').select('id,title,kind,scheduled_at,status').eq('owner_id', user.id).order('scheduled_at', { ascending: false }).limit(200));
      const today = new Date().toISOString().slice(0, 10);
      const allEvents = rows(await db.from('events').select('id,title,kind,location,event_date,start_time').eq('owner_id', user.id).order('event_date', { ascending: true }).limit(400));
      const events = allEvents.filter(e => e.event_date >= today);
      const nextMeeting = meetings.filter(m => m.status === 'agendada' || m.status === 'em_andamento').sort((a, b) => a.scheduled_at.localeCompare(b.scheduled_at))[0] || null;
      return Response.json({
        activeMembers: activeMembers.length,
        meetingsTotal: meetings.length,
        meetingsLive: meetings.filter(m => m.status === 'em_andamento').length,
        meetingsScheduled: meetings.filter(m => m.status === 'agendada').length,
        meetingsDone: meetings.filter(m => m.status === 'encerrada').length,
        upcomingEvents: events.length,
        nextMeeting,
        nextEvents: events.slice(0, 5),
      });
    }

    // ---- Seed (owner-triggered sample data, only when empty) ----
    if (path === '/api/seed' && method === 'POST') {
      await edit();
      const existing = rows(await db.from('members').select('id').eq('owner_id', user.id).limit(1));
      if (existing.length > 0) return Response.json({ seeded: false, reason: 'already_populated' });
      const now = new Date();
      const iso_ = d => d.toISOString();
      const day = (offset, h = 19, m = 0) => { const d = new Date(now); d.setDate(d.getDate() + offset); d.setHours(h, m, 0, 0); return d; };
      const dateStr = offset => { const d = new Date(now); d.setDate(d.getDate() + offset); return d.toISOString().slice(0, 10); };
      const roster = [
        ['ARTUR', null, 'DIRETORIA', 'PRESIDENTE', 'FULL PATCH', null],
        ['BIFF', null, 'GERAL', null, 'FULL PATCH', null],
        ['BINHO', null, 'GERAL', 'MENSALIDADE', 'FULL PATCH', null],
        ['BOB', null, 'CONSELHO', 'SECRETARIO', 'FULL PATCH', null],
        ['DANIEL', null, 'DIRETORIA', 'DISCIPLINA', 'FULL PATCH', null],
        ['DILSON', null, 'GERAL', null, 'FULL PATCH', null],
        ['EDUARDO', null, 'GERAL', null, 'PROSPECT', null],
        ['GIBA', null, 'CONSELHO', 'MANUTENÇÃO', 'FULL PATCH', null],
        ['GUILHERME', null, 'CONSELHO', 'ESTOQUE', 'FULL PATCH', null],
        ['MARCELO', null, 'GERAL', null, 'PROSPECT', null],
        ['MARCINHO', null, 'GERAL', null, 'PROSPECT', null],
        ['NAMIR', null, 'DIRETORIA', 'FINANCEIRO', 'FULL PATCH', null],
        ['NEGO', null, 'GERAL', null, 'FULL PATCH', null],
        ['POYO', null, 'GERAL', null, 'HALF PATCH', null],
        ['RATO', null, 'GERAL', null, 'FULL PATCH', null],
        ['TONY', null, 'DIRETORIA', 'VICE PRESIDENTE', 'FULL PATCH', null],
        ['TUTTY', null, 'GERAL', null, 'FULL PATCH', null],
        ['ZEQUINHA', null, 'GERAL', null, 'FULL PATCH', null],
      ];
      const memberIds = [];
      for (const [name, nickname, cargo, funcao, patch, phone] of roster) {
        const id = crypto.randomUUID(); memberIds.push(id);
        rows(await db.from('members').insert({ id, owner_id: user.id, name, nickname, cargo, funcao, patch, phone, active: true }));
      }
      const liveId = crypto.randomUUID();
      rows(await db.from('meetings').insert({ id: liveId, owner_id: user.id, title: 'Reunião Ordinária de Novembro', kind: 'Ordinária', location: 'Sede do Clube — Galpão principal', scheduled_at: iso_(day(2, 20, 0)), status: 'agendada' }));
      const pautaSeed = [
        ['Abertura e conferência de quórum', 'Verificar presença mínima regimental.'],
        ['Aprovação da ata anterior', 'Leitura e votação da ata da reunião passada.'],
        ['Passeio de fim de ano — rota e comboio', 'Definir percurso, pontos de parada e road captains.'],
        ['Festa de aniversário do clube', 'Orçamento, local e atrações da celebração.'],
        ['Tesouraria e mensalidades', 'Prestação de contas e inadimplência.'],
      ];
      for (let i = 0; i < pautaSeed.length; i++) {
        rows(await db.from('pauta_items').insert({ id: crypto.randomUUID(), meeting_id: liveId, owner_id: user.id, sort_order: i, title: pautaSeed[i][0], description: pautaSeed[i][1], status: 'pendente' }));
      }
      for (const mid of memberIds) rows(await db.from('attendance').insert({ id: crypto.randomUUID(), meeting_id: liveId, member_id: mid, owner_id: user.id, status: 'pendente' }));
      // Livro-razão de exemplo: sem linha o mês do membro conta como pendente.
      const competencia = offset => { const d = new Date(now); d.setMonth(d.getMonth() + offset); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
      const cur = competencia(0), prev = competencia(-1);
      const mark = async (mid, mes, status, observacao = null) => rows(await db.from('mensalidade').insert({ id: crypto.randomUUID(), owner_id: user.id, member_id: mid, competencia: mes, status, observacao }));
      for (let i = 0; i < memberIds.length; i++) {
        if (i < 9) await mark(memberIds[i], cur, 'pago');
        else if (i === 9 || i === 10) await mark(memberIds[i], cur, 'atrasado', 'Combinou regularizar até o dia 15.');
        else if (i === 11) await mark(memberIds[i], cur, 'isento', 'Isento por colaboração na sede.');
        if (i < 14) await mark(memberIds[i], prev, 'pago');
      }
      const pastId = crypto.randomUUID();
      rows(await db.from('meetings').insert({ id: pastId, owner_id: user.id, title: 'Reunião Ordinária de Outubro', kind: 'Ordinária', location: 'Sede do Clube', scheduled_at: iso_(day(-26, 20, 0)), status: 'encerrada', started_at: iso_(day(-26, 20, 5)), ended_at: iso_(day(-26, 21, 40)), ata_abertura: 'Aos vinte e seis dias do mês, reuniu-se a diretoria e membros do Carniceiros Moto Clube na sede, com quórum regimental confirmado.', ata_encerramento: 'Nada mais havendo a tratar, a reunião foi encerrada às 21h40, lavrando-se a presente ata que segue assinada pela secretaria.' }));
      rows(await db.from('pauta_items').insert({ id: crypto.randomUUID(), meeting_id: pastId, owner_id: user.id, sort_order: 0, title: 'Balanço do último passeio', description: 'Avaliação da rota e comboio.', status: 'aprovado', decision: 'Rota aprovada por unanimidade; repetir no próximo trimestre.' }));
      const eventsSeed = [
        ['Aniversário Carniceiros MC — 12 anos', 'Festa', 'Sede do Clube', 9, '20:00', '04:00', 'Celebração de 12 anos do clube. Banda ao vivo, churrasco e área coberta. Entrada com colete.', 'manual'],
        ['Passeio Serra da Mantiqueira', 'Passeio', 'Saída: Posto Rodovia — km 42', 16, '07:30', '17:00', 'Comboio de 180 km. Parada para almoço em Gonçalves. Road captain: Estrada.', 'manual'],
        ['Encontro de Motoclubes — Vale do Aço', 'Evento externo', 'Parque de Exposições', 23, '10:00', '18:00', 'Encontro regional com mais de 30 clubes. Inscrição no portão.', 'manual'],
        ['Noite do Rock & Couro', 'Festa', 'Bar do Tonho', 30, '21:00', null, 'Noite de rock clássico com bandas convidadas. Couro obrigatório.', 'manual'],
        ['Café da Manhã dos Prospects', 'Outro', 'Sede do Clube', 5, '09:00', '11:00', 'Integração e avaliação dos prospects do semestre.', 'manual'],
      ];
      for (const [title, kind, location, off, st, et, desc, source] of eventsSeed) {
        rows(await db.from('events').insert({ id: crypto.randomUUID(), owner_id: user.id, title, kind, location, event_date: dateStr(off), start_time: st, end_time: et, description: desc, source }));
      }
      await audit(user, 'data_seed', 'system', null, { members: memberIds.length, meetings: 2, events: eventsSeed.length });
      return Response.json({ seeded: true, members: memberIds.length, meetings: 2, events: eventsSeed.length }, { status: 201 });
    }

    // ---- Logs: só o administrador consulta, e a resposta é sempre limitada e paginada ----
    if (path === '/api/admin/audit' && method === 'GET') {
      await edit();
      const url = new URL(request.url);
      const limit = Math.min(Number(url.searchParams.get('limit')) || 100, 500);
      const before = url.searchParams.get('before');
      const action = url.searchParams.get('action');
      let list = rows(await db.from('audit_log').select('id,actor_id,actor_name,action,entity,entity_id,detail,created_at').eq('owner_id', user.id).order('created_at', { ascending: false }).limit(500));
      if (before) list = list.filter(r => r.created_at < before);
      if (action) list = list.filter(r => r.action === action);
      return Response.json({ items: list.slice(0, limit), has_more: list.length > limit });
    }

    if (path === '/api/admin/security' && method === 'GET') {
      await edit();
      const url = new URL(request.url);
      const limit = Math.min(Number(url.searchParams.get('limit')) || 100, 500);
      const before = url.searchParams.get('before');
      const event = url.searchParams.get('event');
      let list = rows(await db.from('security_log').select('id,event,email,user_id,ip,route,client,detail,created_at').order('created_at', { ascending: false }).limit(500));
      if (before) list = list.filter(r => r.created_at < before);
      if (event) list = list.filter(r => r.event === event);
      return Response.json({ items: list.slice(0, limit), has_more: list.length > limit });
    }

    // 90 dias é a retenção: acima disso o registro perde valor operacional e vira peso de consulta.
    if (path === '/api/admin/logs/prune' && method === 'POST') {
      await edit();
      const cutoff = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString();
      const auditOld = rows(await db.from('audit_log').select('id,created_at').eq('owner_id', user.id).order('created_at', { ascending: true }).limit(500));
      const secOld = rows(await db.from('security_log').select('id,created_at').order('created_at', { ascending: true }).limit(500));
      let purged = 0;
      for (const r of auditOld.filter(r => r.created_at < cutoff)) { await db.from('audit_log').delete().eq('id', r.id); purged++; }
      for (const r of secOld.filter(r => r.created_at < cutoff)) { await db.from('security_log').delete().eq('id', r.id); purged++; }
      await audit(user, 'logs_prune', 'system', null, { purged });
      return Response.json({ ok: true, purged });
    }

    // ---- Lembretes WhatsApp agendados (só admin) ----
    if (path === '/api/admin/reminders' && method === 'GET') {
      await edit();
      return Response.json(rows(await db.from('reminders').select('id,member_id,member_name,phone,subject,message,scheduled_at,status,sent_at,error,created_at').eq('owner_id', user.id).order('scheduled_at', { ascending: true }).limit(200)));
    }

    if (path === '/api/admin/reminders' && method === 'POST') {
      await edit();
      const body = await input(request);
      const member = rows(await db.from('members').select('id,name,phone').eq('id', body.member_id).eq('owner_id', user.id).limit(1))[0];
      if (!member) fail('member_not_found', 404);
      if (!body.subject || !String(body.subject).trim()) fail('missing_subject', 400);
      if (!body.message || !String(body.message).trim()) fail('missing_message', 400);
      const when = new Date(body.scheduled_at);
      if (Number.isNaN(when.getTime())) fail('invalid_date', 400);
      const id = crypto.randomUUID();
      await db.from('reminders').insert({
        id, owner_id: user.id, member_id: member.id, member_name: member.name, phone: normalizePhone(member.phone),
        subject: String(body.subject).trim(), message: String(body.message).trim(),
        scheduled_at: when.toISOString(), status: 'pending', sent_at: null, error: null,
        created_by: user.uid, created_at: new Date().toISOString(),
      });
      await audit(user, 'reminder_create', 'reminder', id, { subject: body.subject, member_name: member.name });
      return Response.json({ ok: true, id }, { status: 201 });
    }

    const remindDel = path.match(/^\/api\/admin\/reminders\/([0-9a-f-]{36})$/);
    if (remindDel && uuid(remindDel[1]) && method === 'DELETE') {
      await edit();
      const r = rows(await db.from('reminders').select('id,status,subject').eq('id', remindDel[1]).eq('owner_id', user.id).limit(1))[0];
      if (!r) fail('not_found', 404);
      if (r.status !== 'pending') fail('already_sent', 409);
      await db.from('reminders').delete().eq('id', r.id).eq('owner_id', user.id);
      await audit(user, 'reminder_delete', 'reminder', r.id, { subject: r.subject });
      return Response.json({ ok: true });
    }

    fail('not_found', 404);
  };

  return async ctx => withCors(ctx.request, await route(ctx));
}