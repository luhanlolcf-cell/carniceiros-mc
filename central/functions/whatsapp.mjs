const INSTANCE = 'carniceiros';
// O repositório é público: os JIDs identificam os grupos do clube e por isso só existem como Secret do runtime.
const readEnv = name => { try { return globalThis.Deno?.env.get(name) ?? null; } catch { return null; } };
// Trocar o host da Evolution não deve exigir publicar de novo: o Secret manda. Sem ele, melhor falhar
// alto do que mandar a chave da API para um túnel ngrok que já foi desligado e pode ser de outra pessoa.
const evoBase = () => {
  const base = readEnv('EVO_BASE_URL');
  if (!base) throw new Error('whatsapp_not_configured');
  return base.replace(/\/+$/, '');
};
const mainGroup = () => readEnv('WHATSAPP_GROUP_JID');
export const contasGroup = () => readEnv('WHATSAPP_CONTAS_JID');
export const agenda2027Group = () => readEnv('WHATSAPP_AGENDA2027_JID');

const KIND_EMOJI = { 'Festa': '🎉', 'Passeio': '🏍️', 'Reunião': '📋', 'Evento externo': '🌍', 'Open House': '🏠', 'Outro': '📌' };
const kindEmoji = k => KIND_EMOJI[k] || '📌';

function formatDate(iso) {
  const [y, m, d] = String(iso).split('-');
  return `${d}/${m}/${y}`;
}

const whenLine = e => [
  formatDate(e.event_date),
  e.start_time ? `${e.start_time}${e.end_time ? ' às ' + e.end_time : ''}` : '',
  e.location,
].filter(Boolean).join('  ·  ');

const meetupLine = e => {
  const meetup = [e.meetup_time, e.meetup_location].filter(Boolean).join(' · ');
  return meetup ? `🚏 encontro ${meetup}` : '';
};

const confirmedBlock = (names, label = 'Confirmados') => [
  `*${label} (${names.length})*`,
  ...names.slice(0, 12).map(n => `   • ${n}`),
  ...(names.length > 12 ? [`   … e mais ${names.length - 12}`] : []),
];

// Evolution expects digits with country code. Accepts BR local (10-11) or full (12-13) numbers.
export function normalizePhone(raw) {
  const digits = String(raw ?? '').replace(/\D/g, '');
  if (!digits) return null;
  if (digits.length >= 12 && digits.length <= 13) return digits;
  if (digits.length >= 10 && digits.length <= 11) return `55${digits}`;
  return null;
}

async function evoSend(number, text) {
  const apiKey = Deno.env.get('EVO_API_KEY');
  if (!apiKey) throw new Error('whatsapp_not_configured');
  const res = await fetch(`${evoBase()}/message/sendText/${INSTANCE}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', apikey: apiKey },
    body: JSON.stringify({ number, text }),
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error('whatsapp_send_failed');
}

export function eventSummary(event) {
  // O mesmo aviso sai quando a data vira FIXADA: o cabeçalho deixa claro que já está confirmada.
  const fixed = event.fixado === true;
  const lines = [
    `*Carniceiros MC · ${fixed ? 'data fixada na agenda' : 'novo evento'}*`,
    '',
    `${kindEmoji(event.kind)} *${event.title}*`,
    whenLine(event),
  ];
  const meet = meetupLine(event);
  if (meet) lines.push(meet);
  if (event.description) lines.push('', event.description.slice(0, 300));
  lines.push('', event.source === 'ia' ? '_Lido do panfleto pela IA da central._' : '_Adicionado à agenda do clube._');
  return lines.join('\n');
}

export async function notifyEventCreated(event) {
  const apiKey = Deno.env.get('EVO_API_KEY');
  const group = mainGroup();
  if (!apiKey || !group) return;
  await fetch(`${evoBase()}/message/sendText/${INSTANCE}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', apikey: apiKey },
    body: JSON.stringify({ number: group, text: eventSummary(event) }),
    signal: AbortSignal.timeout(8000),
  });
}

// O runtime é UTC: scheduled_at precisa sair em horário de Brasília.
const BRAZIL_TZ = 'America/Sao_Paulo';

function brazilParts(iso) {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: BRAZIL_TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  });
  const p = Object.fromEntries(fmt.formatToParts(new Date(iso)).map(x => [x.type, x.value]));
  return { when: `${p.day}/${p.month}/${p.year}  ·  ${p.hour}:${p.minute}`, date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}

// Reuniões não têm event_date/start_time: a linha de quando vem do scheduled_at.
export function meetingWhenLine(meeting) {
  if (!meeting?.scheduled_at) return meeting?.location ? String(meeting.location) : '';
  const { when } = brazilParts(meeting.scheduled_at);
  return [when, meeting.location].filter(Boolean).join('  ·  ');
}

const RSVP_META = {
  confirmado: { emoji: '✅', verb: 'vai ao' },
  ausente: { emoji: '❌', verb: 'não vai ao' },
};

export function rsvpAlertMessage({ memberName, event, status, counts = {} }) {
  const meta = RSVP_META[status];
  // Evento do tipo reunião segue a chamada: o grupo só precisa saber de quem não vai.
  if (!meta || (status === 'confirmado' && event?.kind === 'Reunião')) return '';
  const lines = [
    '*Carniceiros MC · presença na agenda*',
    '',
    `${meta.emoji} *${memberName}* ${meta.verb} evento`,
    `${kindEmoji(event.kind)} *${event.title}*`,
    whenLine(event),
  ];
  const meet = meetupLine(event);
  if (meet) lines.push(meet);
  lines.push('', `_${counts.confirmado ?? 0} confirmados · ${counts.ausente ?? 0} ausentes_`);
  return lines.join('\n');
}

// O alerta acompanha o RSVP, nunca o bloqueia: sem EVO_API_KEY nada sai.
export async function notifyRsvpChange(payload) {
  const text = rsvpAlertMessage(payload);
  const group = mainGroup();
  if (!text || !globalThis.Deno?.env.get('EVO_API_KEY') || !group) return;
  await evoSend(group, text);
}

// Na reunião, só a ausência vai para o grupo: as confirmações alagariam o Auto-agenda.
export function presenceAlertMessage({ memberName, meeting, status, justificativa, counts = {} }) {
  if (status !== 'ausente') return '';
  const motivo = String(justificativa ?? '').trim();
  return [
    '*Carniceiros MC · presença na agenda*',
    '',
    `❌ *${memberName}* não vai à reunião`,
    `${kindEmoji('Reunião')} *${meeting.title}*`,
    meetingWhenLine(meeting),
    ...(motivo ? [`📝 ${motivo}`] : []),
    '',
    `_${counts.presente ?? 0} presentes · ${counts.ausente ?? 0} ausentes_`,
  ].join('\n');
}

export async function notifyPresenceChange(payload) {
  const text = presenceAlertMessage(payload);
  const group = mainGroup();
  if (!text || !globalThis.Deno?.env.get('EVO_API_KEY') || !group) return;
  await evoSend(group, text);
}

// Rótulos da ata: os mesmos textos que a sala de reunião mostra, para o grupo ler o que o clube viu.
const PAUTA_LABEL = { pendente: 'Pendente', em_discussao: 'Em discussão', aprovado: 'Aprovado', rejeitado: 'Rejeitado', adiado: 'Adiado' };
const ATTENDANCE_LABEL = { presente: 'Presente', ausente: 'Ausente', justificado: 'Justificado', pendente: 'Pendente' };

export function meetingAtaMessage({ meeting, pauta = [], roster = [], attendance = [] }) {
  const attOf = Object.fromEntries(attendance.map(a => [a.member_id, a]));
  const when = meeting.scheduled_at ? brazilParts(meeting.scheduled_at).when : '';
  const topicos = (Array.isArray(meeting.ata_topicos) ? meeting.ata_topicos : []).filter(t => t?.texto?.trim());
  const lines = [
    '*CARNICEIROS MOTO CLUBE*',
    `*ATA — ${meeting.title}*`,
    `Tipo: ${meeting.kind}${when ? ` | Data: ${when}` : ''}${meeting.location ? ` | Local: ${meeting.location}` : ''}`,
    '',
    '*ABERTURA*',
    meeting.ata_abertura || '(não registrada)',
    '',
    '*CHAMADA DE PRESENÇA*',
    ...(roster.length ? roster.map(m => {
      const a = attOf[m.id] || {};
      return `- ${m.name}${m.nickname ? ` (${m.nickname})` : ''} — ${ATTENDANCE_LABEL[a.status] || 'Pendente'}${a.justificativa ? ` (motivo: ${a.justificativa})` : ''}`;
    }) : ['(sem chamada registrada)']),
    '',
    '*PAUTA*',
    ...(pauta.length ? pauta.flatMap((p, i) => [
      `${i + 1}. ${p.title} — ${PAUTA_LABEL[p.status] || 'Pendente'}`,
      ...(p.description ? [`   ${p.description}`] : []),
      ...(p.discussion ? [`   Discussão: ${p.discussion}`] : []),
      ...(p.decision ? [`   Decisão: ${p.decision}`] : []),
    ]) : ['(sem itens de pauta)']),
    ...(topicos.length ? ['', '*TÓPICOS DA ATA*', ...topicos.flatMap((t, i) => [`➤ TÓPICO ${i + 1}${t.titulo ? ` — ${t.titulo}` : ''}`, t.texto, ''])] : []),
    '*ENCERRAMENTO*',
    meeting.ata_encerramento || '(não registrado)',
  ];
  return lines.join('\n');
}

// A ata é consequência do encerramento: sem chave no runtime nada sai, e a reunião continua encerrada.
export async function notifyMeetingAta(text) {
  const group = mainGroup();
  if (!group || !globalThis.Deno?.env.get('EVO_API_KEY')) return false;
  await evoSend(group, text);
  return true;
}

// No botão o grupo é o alvo declarado, então a falta de configuração vira resposta — não silêncio.
export async function sendMeetingAta(text) {
  const group = mainGroup();
  if (!group) throw new Error('whatsapp_not_configured');
  await evoSend(group, text);
  return text.length;
}

export function inviteMessage(name, url) {
  return [
    '*Carniceiros MC - central do clube*',
    `Olá, ${name}! Cadastre seu acesso (somente leitura) pelo link abaixo:`,
    url,
    '',
    '_O link vale por 7 dias e só pode ser usado uma vez._',
  ].join('\n');
}

export async function sendInviteWhatsApp(number, name, url) {
  await evoSend(number, inviteMessage(name, url));
}

export function agendaListMessage(events, confirmados = {}) {
  const lines = ['*Agenda Carniceiros MC*', '_próximos eventos_', ''];
  if (!events.length) lines.push('Nenhum evento futuro na agenda.', '');
  for (const e of events.slice(0, 15)) {
    lines.push(`${kindEmoji(e.kind)} *${e.title}*`, whenLine(e));
    const meet = meetupLine(e);
    if (meet) lines.push(meet);
    const names = confirmados[e.id] || [];
    if (names.length) lines.push(...confirmedBlock(names));
    lines.push('');
  }
  if (events.length > 15) lines.push(`… e mais ${events.length - 15} evento(s).`, '');
  lines.push('_Lista enviada pela central do clube._');
  return lines.join('\n');
}

export async function sendAgendaList(events, confirmados = {}) {
  const group = mainGroup();
  if (!group) throw new Error('whatsapp_not_configured');
  await evoSend(group, agendaListMessage(events, confirmados));
  return events.length;
}

// O grupo AGENDA 2027 quer só os compromissos seguintes em foco, não a agenda inteira. A imagem desenhada
// no app é o padrão; este texto é o plano B (app sem canvas ou tarefa vencida) para o grupo nunca furar.
export async function sendAgendaJanelaTexto(eventos, confirmados = {}, limite = 4) {
  const group = agenda2027Group();
  if (!group || !globalThis.Deno?.env.get('EVO_API_KEY')) throw new Error('whatsapp_not_configured');
  const recorte = eventos.slice(0, limite);
  await evoSend(group, agendaListMessage(recorte, confirmados));
  return recorte.length;
}

// No AGENDA 2027 a imagem já é o recado: em cima dela vai só o rótulo, sem repetir a lista em texto.
export function agendaJanelaLegenda(eventos) {
  const rotulo = eventos.length === 1 ? '*PRÓXIMO EVENTO*' : `*PRÓXIMOS ${eventos.length} EVENTOS*`;
  return `${rotulo} -\nMENSAGEM AUTOMÁTICA: CENTRAL CARNICEIROS MC`;
}

// Resultado da chamada de um evento: o grupo recebe só ele, com a lista conferida pela liderança.
export function eventRecapMessage(event, names = [], label = 'Esteve presente', absent = []) {
  const lines = [
    '*Carniceiros MC · presença no evento*',
    '',
    `${kindEmoji(event.kind)} *${event.title}*`,
    whenLine(event),
  ];
  const meet = meetupLine(event);
  if (meet) lines.push(meet);
  lines.push('', ...(names.length ? confirmedBlock(names, label) : ['_Ninguém marcado ainda._']));
  if (absent.length) {
    lines.push('', `*Confirmou e não foi (${absent.length})*`);
    for (const a of absent.slice(0, 12)) {
      const tag = a.justificativa
        ? `✓ justificou${a.tardia ? ' (tarde)' : ''}: "${a.justificativa.slice(0, 80)}"`
        : '✗ sem justificativa';
      lines.push(`   • ${a.name} — ${tag}`);
    }
    if (absent.length > 12) lines.push(`   … e mais ${absent.length - 12}`);
  }
  lines.push('', '_Conferido na central do clube._');
  return lines.join('\n');
}

export async function sendEventRecap(event, names = [], label = 'Esteve presente', absent = []) {
  const group = mainGroup();
  if (!group) throw new Error('whatsapp_not_configured');
  await evoSend(group, eventRecapMessage(event, names, label, absent));
  return names.length;
}

export function reminderMessage(subject, body) {
  return [`*Carniceiros MC · lembrete*`, '', `📌 *${subject}*`, '', body].join('\n');
}

export async function sendReminder(phone, subject, body) {
  const number = normalizePhone(phone);
  if (!number) throw new Error('invalid_phone');
  await evoSend(number, reminderMessage(subject, body));
}

// Evolution recebe a imagem como multipart: o arquivo vai no campo "file".
// O resumo do mês vai como JPEG (desenhado no navegador) e o plano B do servidor é PNG: o tipo é argumento.
export async function sendImage(number, bytes, caption, fileName, mimeType = 'image/png') {
  const apiKey = Deno.env.get('EVO_API_KEY');
  if (!apiKey) throw new Error('whatsapp_not_configured');
  const form = new FormData();
  form.append('number', number);
  form.append('mediatype', 'image');
  form.append('mimeType', mimeType);
  form.append('fileName', fileName);
  form.append('caption', caption);
  form.append('file', new Blob([bytes], { type: mimeType }), fileName);
  const res = await fetch(`${evoBase()}/message/sendMedia/${INSTANCE}`, {
    method: 'POST',
    headers: { apikey: apiKey },
    body: form,
    signal: AbortSignal.timeout(30000),
  });
  if (!res.ok) throw new Error('whatsapp_send_failed');
}

// Planilha vai como documento: o WhatsApp guarda o arquivo, e não uma imagem da tabela.
export async function sendDocument(number, bytes, caption, fileName, mimeType) {
  const apiKey = Deno.env.get('EVO_API_KEY');
  if (!apiKey) throw new Error('whatsapp_not_configured');
  const form = new FormData();
  form.append('number', number);
  form.append('mediatype', 'document');
  form.append('mimeType', mimeType);
  form.append('fileName', fileName);
  form.append('caption', caption);
  form.append('file', new Blob([bytes], { type: mimeType }), fileName);
  const res = await fetch(`${evoBase()}/message/sendMedia/${INSTANCE}`, {
    method: 'POST',
    headers: { apikey: apiKey },
    body: form,
    signal: AbortSignal.timeout(30000),
  });
  if (!res.ok) throw new Error('whatsapp_send_failed');
}