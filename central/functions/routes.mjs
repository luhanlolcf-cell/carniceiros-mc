// Dependency injection is only for local tests. index.ts retains Deno.serve.
// This module never consumes owner IDs, object paths or DB tokens from clients.

import { notifyEventCreated, sendAgendaList, sendInviteWhatsApp, normalizePhone } from './whatsapp.mjs';
import { isValidEmail, eventEmail, agendaEmail } from './email.mjs';
import { createAuth } from './auth.mjs';
import { sniffImageType } from './receiptImage.mjs';

const MEETING_KINDS = ['Ordinária', 'Extraordinária', 'Emergencial', 'Diretoria'];
const MEETING_STATUS = ['agendada', 'em_andamento', 'encerrada', 'cancelada'];
const PAUTA_STATUS = ['pendente', 'em_discussao', 'aprovado', 'rejeitado', 'adiado'];
const ATTENDANCE_STATUS = ['pendente', 'presente', 'ausente', 'justificado'];
const EVENT_KINDS = ['Festa', 'Passeio', 'Reunião', 'Evento externo', 'Outro'];
const RSVP_STATUS = ['confirmado', 'ausente'];
const MENSALIDADE_STATUS = ['pago', 'pendente', 'atrasado', 'isento'];
const CONTAS_CATEGORIAS = ['Aluguel', 'Água', 'Luz', 'Internet'];
const CONTAS_STATUS = ['pendente', 'pago', 'atrasado', 'isento'];
// Comprovante aceita foto do recibo e PDF; o tipo é lido do objeto gravado, nunca do cliente.
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const RECEIPT_TYPES = new Map([['image/jpeg', 'jpg'], ['image/png', 'png'], ['image/webp', 'webp'], ['application/pdf', 'pdf']]);
const RECEIPT_MAX_BYTES = 5 * 1024 * 1024;
// URL do comprovante usa slug sem acento: caminho estável, sem codificação no navegador.
const CONTAS_SLUG = { aluguel: 'Aluguel', agua: 'Água', luz: 'Luz', internet: 'Internet' };
const MEMBER_ROLES = ['DIRETORIA/PRESIDENTE', 'DIRETOR/VICE-PRESIDENTE', 'CONSELHO/SECRETARIO', 'DIRETORIA/FINANCEIRO', 'DIRETORIA/DISCIPLINA', 'CONSELHO/MANUTENÇÃO', 'CONSELHO/ESTOQUE', 'FULL PATCH/MENSALIDADE', 'FULL PATCH', 'HALF PATCH', 'PROSPECT'];

export function application({ db, storage, ai, email, requireUser, BackendError }) {
  const uuid = v => typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
  const fail = (code, status) => { throw new BackendError(code, status); };
  const auth = createAuth({ db, fail });
  const rows = result => { if (result.error) fail(result.error.code, result.error.status); return result.data; };
  const text = (v, max, required = false) => {
    if (v === null || v === undefined) { if (required) fail('invalid_input', 400); return null; }
    if (typeof v !== 'string') fail('invalid_input', 400);
    const t = v.trim();
    if (required && !t) fail('invalid_input', 400);
    if (t.length > max) fail('invalid_input', 400);
    return t || null;
  };
  const oneOf = (v, list, fallback) => (typeof v === 'string' && list.includes(v) ? v : fallback);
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
      return issued(Response.json(profile, { status: 201 }), session, profile);
    }
    if (path === '/api/auth/login' && method === 'POST') {
      const body = await input(request);
      const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
      await auth.consume('login', `${auth.clientKey(request)}:${email}`);
      const password = typeof body?.password === 'string' ? body.password : '';
      const found = rows(await db.from('users').select('id,name,email,level,status,member_id,photo_path,updated_at,password_salt,password_hash,password_iterations').eq('email', email).limit(1));
      const account = found[0];
      const okPassword = account
        ? await auth.verifyPassword(password, { salt: account.password_salt, hash: account.password_hash, iterations: account.password_iterations })
        : await auth.verifyDummy(password);
      if (!account || !okPassword) fail('invalid_credentials', 401);
      if (account.status === 'pendente') fail('invite_pending', 403);
      if (account.status !== 'ativo') fail('account_blocked', 403);
      const session = await auth.createSession(account.id, Date.now(), body?.client === 'apk' ? 'apk' : 'web');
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
    const edit = () => { if (user.level !== 'admin') fail('forbidden', 403); };
    // Um lookup de cargo por requisição alimenta todos os guards: /api/me consulta os três de uma vez.
    const roleMemo = { role: undefined };
    const memberRole = async () => {
      if (roleMemo.role === undefined) {
        roleMemo.role = user.member_id
          ? rows(await db.from('members').select('role').eq('id', user.member_id).eq('owner_id', user.id).limit(1))[0]?.role ?? null
          : null;
      }
      return roleMemo.role;
    };
    // Conselho/diretoria podem ADICIONAR eventos e panfletos; o resto segue só admin.
    const agendaAllowed = async () => user.level === 'admin' || /^(CONSELHO|DIRETORIA|DIRETOR)\//.test(await memberRole() || '');
    const agenda = async () => { if (!(await agendaAllowed())) fail('forbidden', 403); };
    // Mensalidade: todos os logados veem; edita o admin ou quem tem MENSALIDADE no cargo.
    const mensalidadeAllowed = async () => user.level === 'admin' || /MENSALIDADE/.test(await memberRole() || '');
    const mensalidadeEdit = async () => { if (!(await mensalidadeAllowed())) fail('forbidden', 403); };
    // Contas do clube (aluguel, água, luz, internet): só a diretoria e a administração.
    const contasAllowed = async () => user.level === 'admin' || /^(DIRETORIA|DIRETOR)\//.test(await memberRole() || '');
    const contas = async () => { if (!(await contasAllowed())) fail('forbidden', 403); };
    // Estoque: qualquer membro logado consulta; cadastram a diretoria, o conselho e a administração.
    const estoqueAllowed = async () => user.level === 'admin' || /^(DIRETORIA|DIRETOR|CONSELHO)\//.test(await memberRole() || '');
    const estoqueEdit = async () => { if (!(await estoqueAllowed())) fail('forbidden', 403); };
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
      const today = new Date().toISOString().slice(0, 10);
      const evs = rows(await db.from('events').select('id,title,kind,location,event_date,start_time,end_time').eq('owner_id', user.id).order('event_date', { ascending: true }).limit(400));
      const mts = await meetingAgendaItems();
      return [...evs, ...mts].filter(e => e.event_date >= today)
        .sort((a, b) => a.event_date.localeCompare(b.event_date) || String(a.start_time || '').localeCompare(String(b.start_time || '')));
    };
    const flags = async () => ({ can_agenda: await agendaAllowed(), can_mensalidade: await mensalidadeAllowed(), can_contas: await contasAllowed(), can_estoque: await estoqueAllowed() });
    if (path === '/api/me' && method === 'GET') return Response.json({ ...meOf(account), ...(await flags()) });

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
      edit();
      const list = rows(await db.from('users').select('id,name,email,level,status,member_id,invite_expires,created_at,photo_path,updated_at').eq('owner_id', user.id).order('created_at', { ascending: true }).limit(200));
      return Response.json(list.map(({ photo_path, updated_at, ...u }) => ({ ...u, has_photo: !!photo_path, photo_version: photoVersion({ photo_path, updated_at }) })));
    }
    if (path === '/api/users' && method === 'POST') {
      edit();
      const body = await input(request);
      if (!uuid(body?.id)) fail('invalid_input', 400);
      const name = text(body?.name, 120, true);
      const member_id = uuid(body?.member_id) ? body.member_id : null;
      if (member_id) await owned('members', member_id, user);
      const invite = await auth.newInvite();
      const now = new Date().toISOString();
      const inserted = rows(await db.from('users').insertIfAbsent({ id: body.id, owner_id: user.id, name, member_id, level: 'membro', status: 'pendente', invite_digest: invite.digest, invite_expires: invite.expires, created_at: now, updated_at: now }, { onConflict: 'id' }).select('id,name,email,level,status,member_id,invite_expires,created_at'));
      if (!inserted.length) fail('idempotency_conflict', 409);
      return Response.json({ user: inserted[0], invite_token: invite.token }, { status: 201 });
    }
    const userRoute = path.match(/^\/api\/users\/([0-9a-f-]{36})(\/invite)?$/);
    if (userRoute && uuid(userRoute[1]) && userRoute[1] !== user.uid) {
      if (method === 'POST' && userRoute[2]) {
        edit();
        await owned('users', userRoute[1], user, 'id,status');
        const invite = await auth.newInvite();
        const now = new Date().toISOString();
        rows(await db.from('users').update({ invite_digest: invite.digest, invite_expires: invite.expires, status: 'pendente', updated_at: now }).eq('id', userRoute[1]).eq('owner_id', user.id));
        await auth.revokeUserSessions(userRoute[1]);
        return Response.json({ invite_token: invite.token, invite_expires: invite.expires });
      }
      if (method === 'PATCH' && !userRoute[2]) {
        edit();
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
        return Response.json(updated[0]);
      }
      if (method === 'DELETE' && !userRoute[2]) {
        edit();
        await owned('users', userRoute[1], user);
        await auth.deleteUserSessions(userRoute[1]);
        rows(await db.from('users').delete().eq('id', userRoute[1]).eq('owner_id', user.id));
        try { await storage.remove([`avatars/${userRoute[1]}.jpg`]); } catch { /* conta nunca teve foto */ }
        return Response.json({ ok: true });
      }
    }

    // ---- Members ----
    if (path === '/api/members' && method === 'GET') {
      const list = rows(await db.from('members').select('id,name,nickname,role,phone,email,active,created_at').eq('owner_id', user.id).order('name', { ascending: true }).limit(300));
      const linked = rows(await db.from('users').select('member_id,photo_path,updated_at').eq('owner_id', user.id).limit(300));
      const version = new Map();
      for (const u of linked) if (u.member_id && u.photo_path && !version.has(u.member_id)) version.set(u.member_id, photoVersion(u));
      return Response.json(list.map(m => ({ ...m, photo_version: version.get(m.id) ?? null })));
    }
    if (path === '/api/members' && method === 'POST') {
      edit();
      const body = await input(request);
      const fields = {
        name: text(body?.name, 120, true), nickname: text(body?.nickname, 60),
        role: oneOf(body?.role, MEMBER_ROLES, 'FULL PATCH'), phone: text(body?.phone, 30),
        email: memberEmail(body?.email),
        active: body?.active === false ? false : true,
      };
      const { row, created } = await createIdempotent('members', body?.id, user, fields, 'id,name,nickname,role,phone,email,active,created_at');
      return Response.json(row, { status: created ? 201 : 200 });
    }
    const member = path.match(/^\/api\/members\/([0-9a-f-]{36})$/);
    if (member && uuid(member[1]) && method === 'PATCH') {
      edit();
      await owned('members', member[1], user);
      const body = await input(request);
      const patch = {};
      if ('name' in body) patch.name = text(body.name, 120, true);
      if ('nickname' in body) patch.nickname = text(body.nickname, 60);
      if ('role' in body) patch.role = oneOf(body.role, MEMBER_ROLES, 'FULL PATCH');
      if ('phone' in body) patch.phone = text(body.phone, 30);
      if ('email' in body) patch.email = memberEmail(body.email);
      if ('active' in body) patch.active = body.active === true;
      if (!Object.keys(patch).length) fail('invalid_input', 400);
      const updated = rows(await db.from('members').update(patch).eq('id', member[1]).eq('owner_id', user.id).select('id,name,nickname,role,phone,email,active,created_at'));
      if (!updated?.length) fail('not_found', 404);
      return Response.json(updated[0]);
    }
    if (member && uuid(member[1]) && method === 'DELETE') {
      edit();
      await owned('members', member[1], user);
      rows(await db.from('attendance').delete().eq('member_id', member[1]).eq('owner_id', user.id));
      rows(await db.from('event_rsvp').delete().eq('member_id', member[1]).eq('owner_id', user.id));
      rows(await db.from('mensalidade').delete().eq('member_id', member[1]).eq('owner_id', user.id));
      rows(await db.from('members').delete().eq('id', member[1]).eq('owner_id', user.id));
      return Response.json({ ok: true });
    }

    // ---- Meetings ----
    if (path === '/api/meetings' && method === 'GET') {
      return Response.json(rows(await db.from('meetings').select('id,title,kind,location,scheduled_at,status,started_at,ended_at,version,created_at').eq('owner_id', user.id).order('scheduled_at', { ascending: false }).limit(200)));
    }
    if (path === '/api/meetings' && method === 'POST') {
      edit();
      const body = await input(request);
      const fields = {
        title: text(body?.title, 160, true), kind: oneOf(body?.kind, MEETING_KINDS, 'Ordinária'),
        location: text(body?.location, 160), scheduled_at: iso(body?.scheduled_at), status: 'agendada',
      };
      const { row, created } = await createIdempotent('meetings', body?.id, user, fields, 'id,title,kind,location,scheduled_at,status,started_at,ended_at,version,created_at');
      return Response.json(row, { status: created ? 201 : 200 });
    }
    const meeting = path.match(/^\/api\/meetings\/([0-9a-f-]{36})$/);
    if (meeting && uuid(meeting[1]) && method === 'GET') {
      const row = await owned('meetings', meeting[1], user, 'id,title,kind,location,scheduled_at,status,started_at,ended_at,ata_abertura,ata_encerramento,version,created_at');
      const pauta = rows(await db.from('pauta_items').select('id,meeting_id,sort_order,title,description,status,discussion,decision,created_at').eq('meeting_id', meeting[1]).eq('owner_id', user.id).order('sort_order', { ascending: true }).limit(200));
      const attendance = rows(await db.from('attendance').select('id,meeting_id,member_id,status,created_at').eq('meeting_id', meeting[1]).eq('owner_id', user.id).limit(300));
      return Response.json({ meeting: row, pauta, attendance });
    }
    if (meeting && uuid(meeting[1]) && method === 'PATCH') {
      edit();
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
      if ('status' in body) patch.status = oneOf(body.status, MEETING_STATUS, current.status);
      if (!Object.keys(patch).length) fail('invalid_input', 400);
      patch.version = body.version + 1;
      const updated = rows(await db.from('meetings').update(patch).eq('id', meeting[1]).eq('owner_id', user.id).eq('version', body.version).select('id,title,kind,location,scheduled_at,status,started_at,ended_at,ata_abertura,ata_encerramento,version,created_at'));
      if (!updated?.length) fail('write_conflict', 409);
      return Response.json(updated[0]);
    }
    if (meeting && uuid(meeting[1]) && method === 'DELETE') {
      edit();
      await owned('meetings', meeting[1], user);
      rows(await db.from('pauta_items').delete().eq('meeting_id', meeting[1]).eq('owner_id', user.id));
      rows(await db.from('attendance').delete().eq('meeting_id', meeting[1]).eq('owner_id', user.id));
      rows(await db.from('meetings').delete().eq('id', meeting[1]).eq('owner_id', user.id));
      return Response.json({ ok: true });
    }
    const meetingAction = path.match(/^\/api\/meetings\/([0-9a-f-]{36})\/(start|end)$/);
    if (meetingAction && uuid(meetingAction[1]) && method === 'POST') {
      edit();
      const current = await owned('meetings', meetingAction[1], user, 'id,owner_id,status,version');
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
      return Response.json(updated[0]);
    }

    // ---- Pauta items ----
    const pautaCreate = path.match(/^\/api\/meetings\/([0-9a-f-]{36})\/pauta$/);
    if (pautaCreate && uuid(pautaCreate[1]) && method === 'POST') {
      edit();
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
      edit();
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
      edit();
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
      edit();
      await owned('pauta_items', pautaItem[1], user);
      rows(await db.from('pauta_items').delete().eq('id', pautaItem[1]).eq('owner_id', user.id));
      return Response.json({ ok: true });
    }

    // ---- Attendance ----
    const attendanceSet = path.match(/^\/api\/meetings\/([0-9a-f-]{36})\/attendance$/);
    if (attendanceSet && uuid(attendanceSet[1]) && method === 'POST') {
      edit();
      await owned('meetings', attendanceSet[1], user);
      const body = await input(request);
      if (!uuid(body?.member_id)) fail('invalid_input', 400);
      await owned('members', body.member_id, user);
      const status = oneOf(body?.status, ATTENDANCE_STATUS, 'presente');
      const existing = rows(await db.from('attendance').select('id,status').eq('meeting_id', attendanceSet[1]).eq('member_id', body.member_id).eq('owner_id', user.id).limit(1));
      if (existing?.length) {
        const updated = rows(await db.from('attendance').update({ status }).eq('id', existing[0].id).eq('owner_id', user.id).select('id,meeting_id,member_id,status,created_at'));
        return Response.json(updated[0]);
      }
      const inserted = rows(await db.from('attendance').insert({ id: crypto.randomUUID(), meeting_id: attendanceSet[1], member_id: body.member_id, owner_id: user.id, status }).select('id,meeting_id,member_id,status,created_at'));
      return Response.json(inserted[0], { status: 201 });
    }
    const attendanceBulk = path.match(/^\/api\/meetings\/([0-9a-f-]{36})\/attendance\/bulk$/);
    if (attendanceBulk && uuid(attendanceBulk[1]) && method === 'POST') {
      edit();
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
      const all = rows(await db.from('attendance').select('id,meeting_id,member_id,status,created_at').eq('meeting_id', attendanceBulk[1]).eq('owner_id', user.id).limit(300));
      return Response.json(all);
    }

    // ---- Events ----
    if (path === '/api/events' && method === 'GET') {
      const url = new URL(request.url);
      const from = url.searchParams.get('from'), to = url.searchParams.get('to');
      let list = rows(await db.from('events').select('id,title,kind,location,event_date,start_time,end_time,description,source,flyer_id,created_at').eq('owner_id', user.id).order('event_date', { ascending: true }).limit(400));
      if (isDate(from)) list = list.filter(e => e.event_date >= from);
      if (isDate(to)) list = list.filter(e => e.event_date <= to);
      return Response.json(list);
    }
    if (path === '/api/events' && method === 'POST') {
      const body = await input(request);
      // Conselho/diretoria/admin criam qualquer evento (manual ou de panfleto). Membro comum só cria evento vindo de panfleto válido do clube.
      if (!(await agendaAllowed())) {
        if (!(body?.source === 'ia' && uuid(body?.flyer_id))) fail('forbidden', 403);
        await owned('flyers', body.flyer_id, user, 'id');
      }
      if (!isDate(body?.event_date)) fail('invalid_input', 400);
      const fields = {
        title: text(body?.title, 160, true), kind: oneOf(body?.kind, EVENT_KINDS, 'Outro'),
        location: text(body?.location, 200), event_date: body.event_date,
        start_time: isTime(body?.start_time), end_time: isTime(body?.end_time),
        description: text(body?.description, 2000), source: oneOf(body?.source, ['manual', 'ia'], 'manual'),
        flyer_id: uuid(body?.flyer_id) ? body.flyer_id : null,
      };
      const eventCols = 'id,title,kind,location,event_date,start_time,end_time,description,source,flyer_id,created_at';
      const normTitle = s => String(s ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
      const sameDay = rows(await db.from('events').select(eventCols).eq('owner_id', user.id).eq('event_date', fields.event_date).limit(400));
      const dup = sameDay.find(e => normTitle(e.title) === normTitle(fields.title));
      if (dup && dup.id !== body?.id) return Response.json({ ...dup, duplicate: true }, { status: 200 });
      const { row, created } = await createIdempotent('events', body?.id, user, fields, eventCols);
      if (created) {
        try { await notifyEventCreated(row); } catch { /* resumo WhatsApp é best-effort */ }
        try { await notifyMembersByEmail(row); } catch { /* e-mail da agenda é best-effort */ }
      }
      return Response.json(row, { status: created ? 201 : 200 });
    }
    const event = path.match(/^\/api\/events\/([0-9a-f-]{36})$/);
    if (event && uuid(event[1]) && method === 'PATCH') {
      edit();
      await owned('events', event[1], user);
      const body = await input(request);
      const patch = {};
      if ('title' in body) patch.title = text(body.title, 160, true);
      if ('kind' in body) patch.kind = oneOf(body.kind, EVENT_KINDS, 'Outro');
      if ('location' in body) patch.location = text(body.location, 200);
      if ('event_date' in body) { if (!isDate(body.event_date)) fail('invalid_input', 400); patch.event_date = body.event_date; }
      if ('start_time' in body) patch.start_time = isTime(body.start_time);
      if ('end_time' in body) patch.end_time = isTime(body.end_time);
      if ('description' in body) patch.description = text(body.description, 2000);
      if (!Object.keys(patch).length) fail('invalid_input', 400);
      const updated = rows(await db.from('events').update(patch).eq('id', event[1]).eq('owner_id', user.id).select('id,title,kind,location,event_date,start_time,end_time,description,source,flyer_id,created_at'));
      if (!updated?.length) fail('not_found', 404);
      return Response.json(updated[0]);
    }
    if (event && uuid(event[1]) && method === 'DELETE') {
      edit();
      await owned('events', event[1], user);
      rows(await db.from('event_rsvp').delete().eq('event_id', event[1]).eq('owner_id', user.id));
      rows(await db.from('events').delete().eq('id', event[1]).eq('owner_id', user.id));
      return Response.json({ ok: true });
    }

    // ---- Event RSVP (presence confirmation) ----
    if (path === '/api/rsvp' && method === 'GET') {
      return Response.json(rows(await db.from('event_rsvp').select('id,event_id,member_id,status,created_at').eq('owner_id', user.id).limit(1000)));
    }
    const rsvpRoute = path.match(/^\/api\/events\/([0-9a-f-]{36})\/rsvp$/);
    if (rsvpRoute && uuid(rsvpRoute[1])) {
      const eventId = rsvpRoute[1];
      await owned('events', eventId, user);
      const upsert = async (memberId, status) => {
        const existing = rows(await db.from('event_rsvp').select('id').eq('event_id', eventId).eq('member_id', memberId).eq('owner_id', user.id).limit(1));
        if (existing.length) return rows(await db.from('event_rsvp').update({ status }).eq('id', existing[0].id).eq('owner_id', user.id).select('id,event_id,member_id,status,created_at'))[0];
        return rows(await db.from('event_rsvp').insert({ id: crypto.randomUUID(), event_id: eventId, member_id: memberId, owner_id: user.id, status }).select('id,event_id,member_id,status,created_at'))[0];
      };
      if (method === 'POST') {
        if (!user.member_id) fail('no_member_link', 403);
        await owned('members', user.member_id, user);
        const body = await input(request);
        return Response.json(await upsert(user.member_id, oneOf(body?.status, RSVP_STATUS, 'confirmado')));
      }
      if (method === 'PUT') {
        edit();
        const body = await input(request);
        const memberId = uuid(body?.member_id) ? body.member_id : null;
        if (!memberId) fail('invalid_input', 400);
        await owned('members', memberId, user);
        const status = oneOf(body?.status, [...RSVP_STATUS, 'remover'], null);
        if (!status) fail('invalid_input', 400);
        if (status === 'remover') {
          rows(await db.from('event_rsvp').delete().eq('event_id', eventId).eq('member_id', memberId).eq('owner_id', user.id));
          return Response.json({ ok: true, removed: true });
        }
        return Response.json(await upsert(memberId, status));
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
        if (existing.length) rows(await db.from('mensalidade').delete().eq('id', existing[0].id).eq('owner_id', user.id));
        return Response.json({ member_id: body.member_id, competencia: body.competencia, status: 'pendente', observacao: null, removed: true });
      }
      if (existing.length) {
        const updated = rows(await db.from('mensalidade').update({ status, observacao, updated_at: now }).eq('id', existing[0].id).eq('owner_id', user.id).select(MENSALIDADE_COLS));
        if (!updated?.length) fail('not_found', 404);
        return Response.json(updated[0]);
      }
      const inserted = rows(await db.from('mensalidade').insert({ id: crypto.randomUUID(), owner_id: user.id, member_id: body.member_id, competencia: body.competencia, status, observacao, created_at: now, updated_at: now }).select(MENSALIDADE_COLS));
      return Response.json(inserted[0], { status: 201 });
    }

    // ---- Contas mensais do clube: aluguel, água, luz e internet (só diretoria) ----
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
      // Mês totalmente vazio (e sem comprovante) deixa de existir: a grade volta ao padrão pendente.
      if (status === 'pendente' && valor_cents === null && !vencimento && !observacao && !existing[0]?.comprovante_path) {
        if (existing.length) rows(await db.from('contas').delete().eq('id', existing[0].id).eq('owner_id', user.id));
        return Response.json({ categoria, competencia: body.competencia, status: 'pendente', valor_cents: null, vencimento: null, observacao: null, has_comprovante: false, comprovante_version: null, removed: true });
      }
      if (existing.length) {
        const updated = rows(await db.from('contas').update({ valor_cents, vencimento, status, observacao, updated_at: now }).eq('id', existing[0].id).eq('owner_id', user.id).select(CONTAS_COLS));
        if (!updated?.length) fail('not_found', 404);
        return Response.json(contaOut(updated[0]));
      }
      const inserted = rows(await db.from('contas').insert({ id: crypto.randomUUID(), owner_id: user.id, categoria, competencia: body.competencia, valor_cents, vencimento, status, observacao, created_at: now, updated_at: now }).select(CONTAS_COLS));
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
        let leituraFonte = null;
        try {
          const previa = await storage.download(previewKey);
          const declarado = previa.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
          // A prévia sobe pelo URL assinado: o tipo declarado vem do aparelho, a assinatura do arquivo não.
          const bytes = previa.ok && previa.body && IMAGE_TYPES.includes(declarado) ? await readBytes(previa, RECEIPT_MAX_BYTES) : null;
          const real = bytes && sniffImageType(bytes);
          if (bytes && real) leituraFonte = { bytes, contentType: real, proprio: false };
          else await previa.body?.cancel().catch(() => {});
        } catch { /* sem prévia: o PDF anexado continua servindo para consulta */ }
        if (!leituraFonte) {
          const downloaded = await storage.download(row.comprovante_path);
          const type = downloaded.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
          // A visão lê imagem; PDF sem prévia renderizada no aparelho fica só como anexo de consulta.
          if (!downloaded.ok || !downloaded.body || !IMAGE_TYPES.includes(type)) {
            await downloaded.body?.cancel().catch(() => {}); fail('ai_receipt_unsupported', 422);
          }
          leituraFonte = { bytes: await readBytes(downloaded, RECEIPT_MAX_BYTES), contentType: type, proprio: true };
        }
        const { bytes: imageBytes, contentType, proprio } = leituraFonte;
        if (imageBytes.length === 0) fail('ai_receipt_unsupported', 422);
        let result;
        try {
          result = await ai.readReceipt({
            conta: `${categoria}/${competencia}`, imageBytes, contentType,
            onSession: async () => { /* sessão efêmera: a leitura é confirmada no corpo da resposta */ },
            deadline: Date.now() + 50000,
          });
        } catch (error) {
          if (error instanceof BackendError) throw error;
          // A prévia é descartável: sem ela a próxima leitura renderiza o PDF de novo.
          if (!proprio) { try { await storage.remove([previewKey]); } catch { /* melhor sorte na próxima */ } }
          fail(error?.code || 'ai_service_unavailable', error?.status || 503);
        }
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

    // ---- Estoque do clube: todos os membros consultam, diretoria e conselho cadastram ----
    const ESTOQUE_COLS = 'id,produto,quantidade,created_at,updated_at';
    const normProduto = s => String(s ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
    const qtdEstoque = v => { if (!Number.isInteger(v) || v < 0 || v > 1_000_000) fail('invalid_input', 400); return v; };
    if (path === '/api/estoque' && method === 'GET') {
      return Response.json(rows(await db.from('estoque').select(ESTOQUE_COLS).eq('owner_id', user.id).order('produto', { ascending: true }).limit(1000)));
    }
    if (path === '/api/estoque' && method === 'POST') {
      await estoqueEdit();
      const body = await input(request);
      const produto = text(body?.produto, 120, true);
      const quantidade = qtdEstoque(body?.quantidade);
      const todos = rows(await db.from('estoque').select(ESTOQUE_COLS).eq('owner_id', user.id).limit(1000));
      const dup = todos.find(e => normProduto(e.produto) === normProduto(produto));
      if (dup && dup.id !== body?.id) return Response.json({ ...dup, duplicate: true });
      const { row, created } = await createIdempotent('estoque', body?.id, user, { produto, quantidade, updated_at: new Date().toISOString() }, ESTOQUE_COLS);
      return Response.json(row, { status: created ? 201 : 200 });
    }
    const estoqueRota = path.match(/^\/api\/estoque\/([0-9a-f-]{36})$/);
    if (estoqueRota && uuid(estoqueRota[1])) {
      const id = estoqueRota[1];
      if (method === 'PATCH') {
        await estoqueEdit();
        const body = await input(request);
        const patch = {};
        if (body?.produto !== undefined) patch.produto = text(body.produto, 120, true);
        if (body?.quantidade !== undefined) patch.quantidade = qtdEstoque(body.quantidade);
        if (!Object.keys(patch).length) fail('invalid_input', 400);
        await owned('estoque', id, user);
        if (patch.produto) {
          const todos = rows(await db.from('estoque').select('id,produto').eq('owner_id', user.id).limit(1000));
          if (todos.some(e => e.id !== id && normProduto(e.produto) === normProduto(patch.produto))) fail('duplicate_produto', 409);
        }
        const updated = rows(await db.from('estoque').update({ ...patch, updated_at: new Date().toISOString() }).eq('id', id).eq('owner_id', user.id).select(ESTOQUE_COLS));
        if (!updated?.length) fail('not_found', 404);
        return Response.json(updated[0]);
      }
      if (method === 'DELETE') {
        await estoqueEdit();
        await owned('estoque', id, user);
        rows(await db.from('estoque').delete().eq('id', id).eq('owner_id', user.id));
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
      edit();
      return Response.json(rows(await db.from('app_releases').select(RELEASE_COLS).eq('owner_id', user.id).order('build', { ascending: false }).limit(50)));
    }

    if (path === '/api/whatsapp/agenda' && method === 'POST') {
      edit();
      await input(request);
      const list = await agendaBroadcastList();
      const confirmed = rows(await db.from('event_rsvp').select('event_id,member_id').eq('owner_id', user.id).eq('status', 'confirmado').limit(1000));
      const nameOf = Object.fromEntries(rows(await db.from('members').select('id,name').eq('owner_id', user.id).limit(300)).map(m => [m.id, m.name]));
      const confirmados = {};
      for (const r of confirmed) (confirmados[r.event_id] ||= []).push(nameOf[r.member_id] || '—');
      try {
        const count = await sendAgendaList(list, confirmados);
        return Response.json({ ok: true, count });
      } catch (error) {
        fail(error?.message === 'whatsapp_not_configured' ? 'whatsapp_not_configured' : 'whatsapp_unavailable', 502);
      }
    }
    if (path === '/api/email/agenda' && method === 'POST') {
      edit();
      await input(request);
      if (!email || typeof email.configured !== 'function' || !email.configured()) fail('email_not_configured', 502);
      const list = await agendaBroadcastList();
      const confirmed = rows(await db.from('event_rsvp').select('event_id,member_id').eq('owner_id', user.id).eq('status', 'confirmado').limit(1000));
      const nameOf = Object.fromEntries(rows(await db.from('members').select('id,name').eq('owner_id', user.id).limit(300)).map(m => [m.id, m.name]));
      const confirmados = {};
      for (const r of confirmed) (confirmados[r.event_id] ||= []).push(nameOf[r.member_id] || '—');
      const recipients = await emailRecipients();
      if (!recipients.length) fail('no_recipients', 400);
      const { subject, html, text } = agendaEmail(list, confirmados);
      try {
        const sent = await email.send(recipients.map(to => ({ to: [to], subject, html, text })));
        return Response.json({ ok: true, count: list.length, recipients: sent });
      } catch (error) {
        fail(error?.message === 'email_not_configured' ? 'email_not_configured' : 'email_unavailable', 502);
      }
    }
    if (path === '/api/whatsapp/invite' && method === 'POST') {
      edit();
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
      edit();
      const row = await owned('flyers', flyer[1], user, 'id,owner_id,object_path');
      try { await storage.remove([row.object_path]); } catch { /* object may already be gone */ }
      rows(await db.from('flyers').delete().eq('id', flyer[1]).eq('owner_id', user.id));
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
      edit();
      const existing = rows(await db.from('members').select('id').eq('owner_id', user.id).limit(1));
      if (existing.length > 0) return Response.json({ seeded: false, reason: 'already_populated' });
      const now = new Date();
      const iso_ = d => d.toISOString();
      const day = (offset, h = 19, m = 0) => { const d = new Date(now); d.setDate(d.getDate() + offset); d.setHours(h, m, 0, 0); return d; };
      const dateStr = offset => { const d = new Date(now); d.setDate(d.getDate() + offset); return d.toISOString().slice(0, 10); };
      const roster = [
        ['ARTUR', null, 'DIRETORIA/PRESIDENTE', null],
        ['BIFF', null, 'FULL PATCH', null],
        ['BINHO', null, 'FULL PATCH/MENSALIDADE', null],
        ['BOB', null, 'CONSELHO/SECRETARIO', null],
        ['DANIEL', null, 'DIRETORIA/DISCIPLINA', null],
        ['DILSON', null, 'FULL PATCH', null],
        ['EDUARDO', null, 'PROSPECT', null],
        ['GIBA', null, 'CONSELHO/MANUTENÇÃO', null],
        ['GUILHERME', null, 'CONSELHO/ESTOQUE', null],
        ['MARCELO', null, 'PROSPECT', null],
        ['MARCINHO', null, 'PROSPECT', null],
        ['NAMIR', null, 'DIRETORIA/FINANCEIRO', null],
        ['NEGO', null, 'FULL PATCH', null],
        ['POYO', null, 'HALF PATCH', null],
        ['RATO', null, 'FULL PATCH', null],
        ['TONY', null, 'DIRETOR/VICE-PRESIDENTE', null],
        ['TUTTY', null, 'FULL PATCH', null],
        ['ZEQUINHA', null, 'FULL PATCH', null],
      ];
      const memberIds = [];
      for (const [name, nickname, role, phone] of roster) {
        const id = crypto.randomUUID(); memberIds.push(id);
        rows(await db.from('members').insert({ id, owner_id: user.id, name, nickname, role, phone, active: true }));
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
      return Response.json({ seeded: true, members: memberIds.length, meetings: 2, events: eventsSeed.length }, { status: 201 });
    }

    fail('not_found', 404);
  };

  return async ctx => withCors(ctx.request, await route(ctx));
}