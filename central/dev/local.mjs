// Local fixtures only. setup.mjs keeps this directory outside both upload roots.
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';

export class LocalError extends Error { constructor(code, status) { super(code); this.code = code; this.status = status; } }

const TABLES = ['members', 'meetings', 'pauta_items', 'attendance', 'events', 'event_rsvp', 'mensalidade', 'mensalidade_valores', 'contas', 'conta_notas', 'fiado_lancamentos', 'fiado_acertos', 'estoque', 'flyers', 'ai_coordination', 'users', 'sessions', 'auth_limiter', 'app_releases', 'audit_log', 'security_log', 'reminders'];
const DEFAULTS = {
  members: { active: true, cargo: 'GERAL', funcao: null, patch: null, email: null, mensalidade_cents: null, pode_fiado: false },
  meetings: { status: 'agendada', version: 1, ata_topicos: null },
  pauta_items: { status: 'pendente' },
  attendance: { status: 'pendente', justificativa: null },
  events: { source: 'manual', meetup_location: null, meetup_time: null, fixado: false },
  event_rsvp: { status: 'confirmado', justificativa: null, presenca_real: null, justificativa_tardia: false },
  mensalidade: { status: 'pendente', observacao: null },
  mensalidade_valores: { observacao: null, created_by: null },
  contas: { status: 'pendente', valor_cents: null, vencimento: null, observacao: null, comprovante_path: null },
  conta_notas: { status: 'pendente', valor_cents: null, data: null, observacao: null, arquivo_path: null },
  fiado_lancamentos: { data: null },
  fiado_acertos: { observacao: null },
  estoque: { quantidade: 0 },
  flyers: { status: 'pending' },
  users: { level: 'membro', status: 'pendente', photo_path: null },
  auth_limiter: { attempt_count: 0 },
  audit_log: {},
  security_log: {},
  reminders: { status: 'pending', sent_at: null, error: null },
};

export function createMemoryRuntime() {
  const tables = Object.fromEntries(TABLES.map(t => [t, []]));
  const objects = new Map(), signatures = new Map();
  const state = { user: 'local-a', failList: false, conflict: false, aiFail: false, apkFail: false, sentEmails: [], emailFail: false, emailConfigured: true };

  function seed(owner) {
    const now = new Date();
    const day = (offset, h = 19, m = 0) => { const d = new Date(now); d.setDate(d.getDate() + offset); d.setHours(h, m, 0, 0); return d.toISOString(); };
    // Data no calendário de Brasília: o servidor compara essas strings com diaBRT() do corte, que cai às 20h
    // (=23h UTC). Usar a fatia UTC deslocaria a data para o dia seguinte depois das 21h de Brasília.
    const brtDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' });
    const dateStr = offset => { const d = new Date(now); d.setDate(d.getDate() + offset); return brtDate.format(d); };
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
    const ids = roster.map(([name, nickname, cargo, funcao, patch, phone]) => {
      const id = randomUUID();
      const valor = name === 'EDUARDO' ? 3500 : null; // prospect com mensalidade diferente do padrão
      tables.members.push({ id, owner_id: owner, name, nickname, cargo, funcao, patch, phone, mensalidade_cents: valor, pode_fiado: name === 'TONY', active: true, created_at: new Date().toISOString() });
      return id;
    });
    const liveId = randomUUID();
    tables.meetings.push({ id: liveId, owner_id: owner, title: 'Reunião Ordinária de Novembro', kind: 'Ordinária', location: 'Sede do Clube — Galpão principal', scheduled_at: day(2, 20, 0), status: 'agendada', started_at: null, ended_at: null, ata_abertura: null, ata_encerramento: null, version: 1, created_at: new Date().toISOString() });
    const pauta = [
      ['Abertura e conferência de quórum', 'Verificar presença mínima regimental.'],
      ['Aprovação da ata anterior', 'Leitura e votação da ata da reunião passada.'],
      ['Passeio de fim de ano — rota e comboio', 'Definir percurso, pontos de parada e road captains.'],
      ['Festa de aniversário do clube', 'Orçamento, local e atrações da celebração.'],
      ['Tesouraria e mensalidades', 'Prestação de contas e inadimplência.'],
    ];
    pauta.forEach(([title, description], i) => tables.pauta_items.push({ id: randomUUID(), meeting_id: liveId, owner_id: owner, sort_order: i, title, description, status: 'pendente', discussion: null, decision: null, created_at: new Date().toISOString() }));
    ids.forEach(mid => tables.attendance.push({ id: randomUUID(), meeting_id: liveId, member_id: mid, owner_id: owner, status: 'pendente', created_at: new Date().toISOString() }));
    const competencia = offset => { const d = new Date(now); d.setMonth(d.getMonth() + offset); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
    const mesAtual = competencia(0), mesAnterior = competencia(-1);
    ids.forEach((mid, i) => {
      const set = (mes, status, observacao = null) => tables.mensalidade.push({ id: randomUUID(), owner_id: owner, member_id: mid, competencia: mes, status, observacao, created_at: now.toISOString(), updated_at: now.toISOString() });
      if (i < 9) set(mesAtual, 'pago');
      else if (i === 9 || i === 10) set(mesAtual, 'atrasado', 'Combinou regularizar até o dia 15.');
      else if (i === 11) set(mesAtual, 'isento', 'Isento por colaboração na sede.');
      if (i < 14) set(mesAnterior, 'pago');
    });
    // Contas do clube: aluguel, água, luz e internet por competência (valores em centavos).
    const pad2 = n => String(n).padStart(2, '0');
    const lancamentos = (mes, situacao) => {
      for (const [categoria, valorPadrao, dia] of [['Aluguel', 185000, 5], ['Água', 21480, 10], ['Luz', 43900, 15], ['Internet', 15990, 20]]) {
        const st = situacao[categoria] || {};
        tables.contas.push({
          id: randomUUID(), owner_id: owner, categoria, competencia: mes,
          valor_cents: st.valor_cents === undefined ? valorPadrao : st.valor_cents,
          vencimento: st.vencimento === undefined ? `${mes}-${pad2(dia)}` : st.vencimento,
          status: st.status || 'pendente', observacao: st.observacao ?? null, comprovante_path: st.comprovante ?? null,
          created_at: now.toISOString(), updated_at: now.toISOString(),
        });
      }
    };
    // Nota PDF de verdade (A4 com texto): o harness não tem celular escaneando, e a leitura por IA só é
    // exercitada de ponta a ponta se o pdf.js conseguir desenhar a primeira página.
    const pdfNota = linhas => {
      const esc = t => t.replace(/([\\()])/g, '\\$1');
      const corpo = linhas.map((t, i) => `BT /F1 ${i ? 12 : 18} Tf 60 ${780 - i * 26} Td (${esc(t)}) Tj ET`).join('\n');
      const objetos = [
        '<< /Type /Catalog /Pages 2 0 R >>',
        '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
        '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
        `<< /Length ${corpo.length} >>\nstream\n${corpo}\nendstream`,
        '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
      ];
      let arquivo = '%PDF-1.4\n';
      const posicoes = objetos.map((_, i) => { const p = arquivo.length; arquivo += `${i + 1} 0 obj\n${objetos[i]}\nendobj\n`; return p; });
      const inicio = arquivo.length;
      arquivo += `xref\n0 ${objetos.length + 1}\n0000000000 65535 f \n${posicoes.map(p => `${String(p).padStart(10, '0')} 00000 n \n`).join('')}`;
      arquivo += `trailer\n<< /Size ${objetos.length + 1} /Root 1 0 R >>\nstartxref\n${inicio}\n%%EOF\n`;
      return new TextEncoder().encode(arquivo);
    };
    // Duas mídias de comprovante: PDF (lido como pré-visualização) e foto JPG (lida direto pela IA).
    const reciboAluguel = `contas/${owner}/aluguel-${mesAtual}.bin`;
    objects.set(reciboAluguel, {
      bytes: pdfNota(['ALUGUEL DA SEDE - RECIBO', 'Imobiliaria Sede Ltda', `Competencia: ${mesAtual}`, `Vencimento: ${mesAtual}-05`, 'Valor: R$ 1.850,00', 'Recebemos o pagamento via Pix.']),
      type: 'application/pdf',
    });
    const reciboAgua = `contas/${owner}/agua-${mesAtual}.bin`;
    const reciboLuz = `contas/${owner}/luz-${mesAtual}.bin`;
    const JPEG_1PX = Uint8Array.from(atob('/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q=='), c => c.charCodeAt(0));
    objects.set(reciboAgua, { bytes: JPEG_1PX, type: 'image/jpeg' });
    objects.set(reciboLuz, { bytes: JPEG_1PX, type: 'image/jpeg' });
    lancamentos(mesAtual, {
      Aluguel: { status: 'pago', observacao: 'Pix enviado ao proprietário da sede.', comprovante: reciboAluguel },
      Água: { status: 'pago', comprovante: reciboAgua },
      // Luz lançada a partir do comprovante: linha nasce só com o arquivo anexado.
      Luz: { valor_cents: null, vencimento: null, status: 'pendente', comprovante: reciboLuz },
      Internet: { status: 'atrasado', observacao: 'Cobrança em dobro do mês anterior.' },
    });
    lancamentos(mesAnterior, { Aluguel: { status: 'pago' }, Água: { status: 'pago' }, Luz: { status: 'pago' }, Internet: { status: 'pago' } });
    // Notas avulsas do mês: título livre e quantas linhas a diretoria registrar. A primeira vem com anexo em PDF.
    const notas = [
      ['Cerveja long neck (30 un.) — rolê da sede', 64000, 11, 'pago', 'Comprado no atacado, gelo incluso.'],
      ['Refrigerante e água — aniversário do clube', 18500, 18, 'pendente', null],
    ];
    notas.forEach(([titulo, valor, dia, status, observacao], i) => {
      const id = randomUUID();
      const arquivo = i === 0 ? `contas/${owner}/nota-${id}.bin` : null;
      tables.conta_notas.push({ id, owner_id: owner, competencia: mesAtual, titulo, valor_cents: valor, data: `${mesAtual}-${pad2(dia)}`, status, observacao, arquivo_path: arquivo, created_at: now.toISOString(), updated_at: now.toISOString() });
      if (arquivo) objects.set(arquivo, { bytes: pdfNota(['NOTA FISCAL - BEBIDAS', 'Mercearia do Clube', `Competencia: ${mesAtual}`, `Data: ${mesAtual}-${pad2(dia)}`, 'Valor: R$ 640,00', 'Pago via Pix.']), type: 'application/pdf' });
    });
    // Caderno de fiados do bar: consumo do mês inteiro em nome do integrante. O acerto do RATO em Novembro
    // cai exatamente no dia da Reunião Ordinária, então entra com o desconto de 30% já congelado.
    const byName = Object.fromEntries(roster.map(([name], i) => [name, ids[i]]));
    const lancouFiado = (memberId, mes, itens) => itens.forEach(([descricao, valor_cents, data]) => tables.fiado_lancamentos.push({
      id: randomUUID(), owner_id: owner, member_id: memberId, competencia: mes, descricao, valor_cents, data, created_at: now.toISOString(), updated_at: now.toISOString(),
    }));
    lancouFiado(byName.NEGO, mesAtual, [['Cerveja long neck (3 un.)', 3000, dateStr(-3)], ['Whisky duplo', 2500, dateStr(-1)]]);
    lancouFiado(byName.TUTTY, mesAtual, [['Cerveja long neck (2 un.)', 2000, dateStr(-6)]]);
    lancouFiado(byName.RATO, mesAnterior, [['Cerveja long neck (4 un.)', 4000, dateStr(-26)]]);
    tables.fiado_acertos.push({
      id: randomUUID(), owner_id: owner, member_id: byName.RATO, competencia: mesAnterior,
      valor_total_cents: 4000, desconto_cents: 1200, valor_devido_cents: 2800, valor_pago_cents: 2800,
      pago_em: dateStr(-26), observacao: 'Acertou na reunião.', created_at: now.toISOString(), updated_at: now.toISOString(),
    });
    // Estoque da sede: insumos das festas e da rotina do clube (um item zerado mostra o alerta de reposição).
    const itens = [
      ['Caixa térmica 30L', 8], ['Copo descartável 300ml (cento)', 14], ['Extintor carregado', 4],
      ['Gelo (saco de 10kg)', 6], ['Guardanapo (fardo)', 9], ['Isopor (unidade)', 12],
      ['Prato descartável (cento)', 5], ['Talheres descartáveis (cento)', 0], ['Bandeira do clube', 2], ['Colete identificativo', 10],
    ];
    itens.forEach(([produto, quantidade]) => tables.estoque.push({ id: randomUUID(), owner_id: owner, produto, quantidade, created_at: now.toISOString(), updated_at: now.toISOString() }));
    const pastId = randomUUID();
    tables.meetings.push({ id: pastId, owner_id: owner, title: 'Reunião Ordinária de Outubro', kind: 'Ordinária', location: 'Sede do Clube', scheduled_at: day(-26, 20, 0), status: 'encerrada', started_at: day(-26, 20, 5), ended_at: day(-26, 21, 40), ata_abertura: 'Aos vinte e seis dias do mês, reuniu-se a diretoria e membros do Carniceiros Moto Clube na sede, com quórum regimental confirmado.', ata_encerramento: 'Nada mais havendo a tratar, a reunião foi encerrada às 21h40, lavrando-se a presente ata que segue assinada pela secretaria.', version: 3, created_at: new Date().toISOString() });
    tables.pauta_items.push({ id: randomUUID(), meeting_id: pastId, owner_id: owner, sort_order: 0, title: 'Balanço do último passeio', description: 'Avaliação da rota e comboio.', status: 'aprovado', discussion: 'Debate sobre a rota utilizada.', decision: 'Rota aprovada por unanimidade; repetir no próximo trimestre.', created_at: new Date().toISOString() });
    const events = [
      ['Aniversário Carniceiros MC — 12 anos', 'Festa', 'Sede do Clube', 9, '20:00', '04:00', 'Celebração de 12 anos do clube. Banda ao vivo, churrasco e área coberta. Entrada com colete.', 'Sede do Clube', '19:30'],
      ['Passeio Serra da Mantiqueira', 'Passeio', 'Saída: Posto Rodovia — km 42', 16, '07:30', '17:00', 'Comboio de 180 km. Parada para almoço em Gonçalves. Road captain: Estrada.', 'Posto Rodovia — km 42', '07:00'],
      ['Encontro de Motoclubes — Vale do Aço', 'Evento externo', 'Parque de Exposições', 23, '10:00', '18:00', 'Encontro regional com mais de 30 clubes. Inscrição no portão.', 'Sede do Clube', '08:30'],
      ['Noite do Rock & Couro', 'Festa', 'Bar do Tonho', 30, '21:00', null, 'Noite de rock clássico com bandas convidadas. Couro obrigatório.', null, null],
      ['Café da Manhã dos Prospects', 'Outro', 'Sede do Clube', 5, '09:00', '11:00', 'Integração e avaliação dos prospects do semestre.', null, null],
    ];
    events.forEach(([title, kind, location, off, st, et, description, meetup_location, meetup_time]) => tables.events.push({ id: randomUUID(), owner_id: owner, title, kind, location, meetup_location, meetup_time, event_date: dateStr(off), start_time: st, end_time: et, description, source: 'manual', flyer_id: null, created_at: new Date().toISOString() }));
    // Um pacote de exemplo para o APK: a rota de versão sempre tem o que responder no harness local.
    tables.app_releases.push({ id: randomUUID(), owner_id: owner, build: 1_700_000_000, version_name: '1.0.1', zip_path: 'app-bundles/exemplo.zip', zip_sha256: '0'.repeat(64), zip_bytes: 4096, notes: 'Pacote de exemplo', created_at: new Date().toISOString() });
    objects.set('app-bundles/exemplo.zip', { bytes: new Uint8Array(64), type: 'application/zip' });
  }

  function reset(empty = false) {
    for (const t of TABLES) tables[t].length = 0;
    objects.clear(); signatures.clear();
    Object.assign(state, { user: 'local-a', failList: false, conflict: false, aiFail: false, apkFail: false, sentEmails: [], emailFail: false, emailConfigured: true });
    if (!empty) seed('local-a');
  }
  reset();

  const db = { from(table) {
    if (!(table in tables)) throw new LocalError('invalid_table', 400);
    const filters = [], order = []; let mode = 'read', values, conflict, columns, count = 1000;
    const query = {
      select(value) { columns = typeof value === 'string' ? value : null; return query; },
      eq(key, value) { filters.push([key, value]); return query; },
      order(key, options = {}) { order.push([key, options.ascending !== false]); return query; },
      limit(value) { count = value; return query; },
      insert(value) { mode = 'insert'; values = value; return query; },
      insertIfAbsent(value, options) { mode = 'insert'; values = value; conflict = options.onConflict.split(','); return query; },
      update(value) { mode = 'update'; values = value; return query; },
      delete() { mode = 'delete'; return query; },
      then(fulfilled, rejected) {
        return Promise.resolve().then(() => {
          let result;
          if (mode === 'insert') {
            if (conflict && tables[table].some(row => conflict.every(key => row[key] === values[key]))) result = [];
            else { const row = { created_at: new Date().toISOString(), ...(DEFAULTS[table] || {}), ...values }; if (!row.id) row.id = randomUUID(); tables[table].push(row); result = [row]; }
          } else {
            const matched = tables[table].filter(row => filters.every(([key, value]) => row[key] === value));
            if (mode === 'update') { matched.forEach(row => Object.assign(row, values)); result = matched; }
            else if (mode === 'delete') { tables[table] = tables[table].filter(row => !filters.every(([key, value]) => row[key] === value)); result = matched; }
            else result = matched;
          }
          for (const [key, asc] of [...order].reverse()) result = [...result].sort((a, b) => (a[key] < b[key] ? -1 : a[key] > b[key] ? 1 : 0) * (asc ? 1 : -1));
          result = result.slice(0, count).map(row => columns ? Object.fromEntries(columns.split(',').map(key => [key, row[key]])) : { ...row });
          return { data: result, error: null };
        }).then(fulfilled, rejected);
      },
    };
    return query;
  } };

  function sign(path, operation) {
    const token = randomUUID(); signatures.set(token, { path, operation, expires: Date.now() + 120_000 });
    return { signedUrl: `/storage/v1/object/${operation === 'upload' ? 'upload/sign' : 'sign'}/11111111-1111-4111-8111-111111111111/${path}?token=${token}` };
  }
  const storage = {
    async createSignedUploadUrl(path) { return sign(path, 'upload'); },
    async createSignedUrl(path) { return sign(path, 'download'); },
    async download(path) { const object = objects.get(path); if (!object) throw new LocalError('storage_object_not_found', 404); return new Response(object.bytes, { headers: { 'content-type': object.type, 'content-length': String(object.bytes.length) } }); },
    async remove(paths) { for (const p of paths) objects.delete(p); return { ok: true }; },
  };

  // Credential-free fake AI: returns a believable sample extraction (local only).
  const ai = {
    async parseFlyer({ sessionId, onSession, deadline }) {
      if (state.aiFail) { state.aiFail = false; throw new LocalError('ai_service_unavailable', 503); }
      const sid = sessionId || `sess_local_${randomUUID().slice(0, 8)}`;
      if (!sessionId && onSession) await onSession(sid);
      await new Promise(r => setTimeout(r, 900));
      if (Date.now() > deadline) return { sessionId: sid, pending: true };
      const d = new Date(); d.setDate(d.getDate() + 14);
      return { sessionId: sid, extraction: {
        title: 'Festa do Panfleto (exemplo local)', kind: 'Festa',
        location: 'Local identificado no panfleto — exemplo local', event_date: d.toISOString().slice(0, 10),
        start_time: '21:00', end_time: null,
        description: 'Extração de demonstração do modo local. No site publicado, a IA lê o panfleto real.',
      } };
    },
    async readReceipt({ conta, onSession, deadline }) {
      if (state.aiFail) { state.aiFail = false; throw new LocalError('ai_service_unavailable', 503); }
      const sid = `sess_local_${randomUUID().slice(0, 8)}`;
      if (onSession) await onSession(sid);
      await new Promise(r => setTimeout(r, 700));
      if (Date.now() > deadline) return { sessionId: sid, pending: true };
      const [categoria, competencia] = String(conta || '').split('/');
      const fake = { Aluguel: [185000, 5, 'Imobiliária Sede'], Água: [21480, 10, 'Companhia de Água'], Luz: [43900, 15, 'Concessionária de Energia'], Internet: [15990, 20, 'Provedor de Fibra'] }[categoria] || [10000, 1, 'Fornecedor'];
      const pago_em = `${competencia}-${String(fake[1]).padStart(2, '0')}`;
      return { sessionId: sid, extraction: {
        valor_cents: fake[0], vencimento: pago_em, pago: true, pago_em, favorecido: fake[2],
        observacao: `Pix de ${categoria} confirmado em ${pago_em} para ${fake[2]} (exemplo local).`,
      } };
    },
  };

  // Credential-free fake email: captures messages locally so tests can assert recipients/content.
  const email = {
    configured() { return state.emailConfigured; },
    async send(messages) {
      if (state.emailFail) { state.emailFail = false; throw new LocalError('email_send_failed', 502); }
      for (const m of messages) state.sentEmails.push({ from: 'local@carniceiros.mc', ...m });
      return messages.length;
    },
  };

  // O instalador descobre o APK na release do CI; no harness o exemplo é fixo para a suíte não depender da rede.
  const apk = {
    async latest() {
      if (state.apkFail) { state.apkFail = false; throw new LocalError('apk_unavailable', 503); }
      return {
        version_name: '1.0.15', size_bytes: 6_471_465, published_at: '2026-12-18T03:30:55Z',
        url: 'https://github.com/luhanlolcf-cell/carniceiros-mc/releases/download/v1.0.15/Carniceiros-MC.apk',
      };
    },
  };

  return { db, storage, ai, email, apk, state, tables, objects, reset, BackendError: LocalError,
    requireUser(ctx) { if (!ctx.user) throw new LocalError('login_required', 401); return ctx.user; },
    async transfer(request) {
      const url = new URL(request.url), signed = signatures.get(url.searchParams.get('token'));
      if (!signed || signed.expires < Date.now()) throw new LocalError('signature_expired', 403);
      if (signed.operation === 'download' && request.method === 'GET') return storage.download(signed.path);
      if (signed.operation !== 'upload' || request.method !== 'PUT') throw new LocalError('method_not_allowed', 405);
      if (objects.has(signed.path)) throw new LocalError('object_exists', 409);
      const bytes = new Uint8Array(await request.arrayBuffer());
      if (bytes.length > 5 * 1024 * 1024) throw new LocalError('payload_too_large', 413);
      objects.set(signed.path, { bytes, type: request.headers.get('content-type') }); return Response.json({ ok: true });
    },
  };
}

const controls = `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Console local · Carniceiros</title><style>body{font:16px/1.7 system-ui;max-width:720px;margin:48px auto;padding:20px;color:#f2e9dc;background:#16100c}button{font:inherit;padding:10px 14px;margin:6px;border:1px solid #6b4a2f;background:#241a12;color:#f2e9dc;border-radius:8px;cursor:pointer}button:hover{border-color:#e0a458}p{color:#b39b7d}a{color:#e0a458}h1{font-size:22px}</style><h1>Console local · Carniceiros MC</h1><p>Afeta apenas os dados em memória desta execução, sem nuvem. Depois de uma ação, volte ao app e recarregue. As falhas valem só para a próxima requisição correspondente.</p><p><a href="/">← Voltar ao app</a></p><div id="controls"></div><p id="status" role="status"></p><script>const actions={'user-a':'Conta A (admin)','user-b':'Conta B','guest':'Sair da identidade local','fail-list':'Próxima lista falha','conflict':'Próximo save de reunião conflita','ai-fail':'Próxima leitura de IA falha','apk-fail':'Próxima leitura do APK falha','email-fail':'Próximo e-mail falha','email-off':'E-mail desconfigurado','email-on':'E-mail configurado','clear-emails':'Limpar e-mails capturados','empty':'Esvaziar dados','reset':'Restaurar dados de exemplo'};for(const [action,label]of Object.entries(actions)){const b=document.createElement('button');b.textContent=label;b.onclick=async()=>{const r=await fetch('/__local/control',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action})});document.querySelector('#status').textContent=r.ok?'Aplicado: '+label:'Falhou'};document.querySelector('#controls').append(b)}</script></html>`;

export async function startLocalBackend(application, { port = 0 } = {}) {
  const runtime = createMemoryRuntime(), handle = application(runtime);
  const server = createServer(async (incoming, outgoing) => {
    try {
      const url = new URL(incoming.url, `http://${incoming.headers.host}`);
      if (!['127.0.0.1', 'localhost'].includes(url.hostname)) throw new LocalError('invalid_host', 403);
      // Mesma allowlist do Function: a origem do WebView nativo é atravessada de propósito para exercitar o CORS do APK.
      const nativeOrigin = ['https://localhost', 'http://localhost'].includes(incoming.headers.origin);
      if (!['GET', 'HEAD'].includes(incoming.method) && incoming.headers.origin && !nativeOrigin && incoming.headers.origin !== url.origin) throw new LocalError('invalid_origin', 403);
      let size = 0; const chunks = [];
      for await (const chunk of incoming) { size += chunk.length; if (size > 6 * 1024 * 1024) throw new LocalError('payload_too_large', 413); chunks.push(chunk); }
      const request = new Request(url, { method: incoming.method, headers: incoming.headers, ...(['GET', 'HEAD'].includes(incoming.method) ? {} : { body: Buffer.concat(chunks) }) });
      let response;
      if (url.pathname === '/__local/' && incoming.method === 'GET') response = new Response(controls, { headers: { 'content-type': 'text/html; charset=utf-8' } });
      else if (url.pathname === '/__local/control' && incoming.method === 'POST') {
        const corpo = await request.json();
        const { action } = corpo;
        if (action === 'reset' || action === 'empty') runtime.reset(action === 'empty');
        // Só para teste local: o envio bem-sucedido é o que arma o automático, e aqui o WhatsApp está desligado.
        else if (action === 'semar' && typeof corpo.lock_key === 'string' && corpo.record) {
          const linhas = runtime.tables.ai_coordination;
          const existente = linhas.find(r => r.lock_key === corpo.lock_key);
          if (existente) Object.assign(existente, { record: corpo.record, fence: Number(existente.fence) + 1 });
          else linhas.push({ lock_key: corpo.lock_key, record: corpo.record, lease_owner: null, lease_expires: '0', fence: 1 });
        }
        else if (['user-a', 'user-b', 'guest'].includes(action)) runtime.state.user = action === 'guest' ? null : action === 'user-a' ? 'local-a' : 'local-b';
        else if (action === 'fail-list') runtime.state.failList = true;
        else if (action === 'conflict') runtime.state.conflict = true;
        else if (action === 'ai-fail') runtime.state.aiFail = true;
        else if (action === 'apk-fail') runtime.state.apkFail = true;
        else if (action === 'email-fail') runtime.state.emailFail = true;
        else if (action === 'email-off') runtime.state.emailConfigured = false;
        else if (action === 'email-on') runtime.state.emailConfigured = true;
        else if (action === 'clear-emails') runtime.state.sentEmails = [];
        else if (action === 'reset-limiter') runtime.tables.auth_limiter.length = 0;
        else throw new LocalError('invalid_control', 400);
        response = Response.json({ ok: true });
      } else if (url.pathname === '/__local/emails' && incoming.method === 'GET') {
        response = Response.json({ emails: runtime.state.sentEmails });
      } else if (url.pathname.startsWith('/storage/v1/')) response = await runtime.transfer(request);
      else {
        const isList = /\/api\/(members|meetings|events|flyers)$/.test(url.pathname) && request.method === 'GET';
        if (isList && runtime.state.failList) { runtime.state.failList = false; throw new LocalError('database_unavailable', 503); }
        if (request.method === 'PATCH' && /\/api\/meetings\/[0-9a-f-]{36}$/.test(url.pathname) && runtime.state.conflict) {
          runtime.state.conflict = false; const id = url.pathname.split('/').at(-1);
          const row = runtime.tables.meetings.find(r => r.id === id && r.owner_id === runtime.state.user); if (row) row.version++;
        }
        response = await handle({ request, user: runtime.state.user ? { id: runtime.state.user } : null });
      }
      outgoing.writeHead(response.status, { ...Object.fromEntries(response.headers), 'cache-control': 'no-store' }); outgoing.end(Buffer.from(await response.arrayBuffer()));
    } catch (error) { outgoing.writeHead(error instanceof LocalError ? error.status : 500, { 'content-type': 'application/json', 'cache-control': 'no-store' }); outgoing.end(JSON.stringify({ error: error instanceof LocalError ? error.code : 'local_failure' })); }
  });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, '127.0.0.1', resolve); });
  return { runtime, server, origin: `http://127.0.0.1:${server.address().port}`, close: () => new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())) };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { application } = await import(/* @vite-ignore */ new URL('../functions/routes.mjs', import.meta.url).href);
  const backend = await startLocalBackend(application);
  process.env.RECORDS_LOCAL_API = backend.origin;
  const vite = await import('vite');
  let frontend;
  try { frontend = await vite.createServer(); await frontend.listen(); frontend.printUrls(); }
  catch (error) { await backend.close(); throw error; }
  console.log('Modo local com fixtures. Os dados reiniciam ao reiniciar. Abra /__local/ para controles de falha e conta.');
  const stop = async () => { await frontend.close(); await backend.close(); process.exit(0); };
  process.once('SIGINT', stop); process.once('SIGTERM', stop);
}