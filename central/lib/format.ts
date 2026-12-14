import type { AttendanceStatus, ClubEvent, ContaStatus, MensalidadeStatus, MeetingStatus, PautaStatus, PresencaReal } from '@/types';

const pad = (n: number) => String(n).padStart(2, '0');

export function parseDateStr(value: string): Date {
  const [y, m, d] = value.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}
export function toDateStr(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}
export function fmtDate(iso: string): string {
  const d = new Date(iso);
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
}
export function fmtTime(iso: string): string {
  const d = new Date(iso);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
export function fmtDateTime(iso: string): string {
  return `${fmtDate(iso)} · ${fmtTime(iso)}`;
}
export function fmtLongDateStr(value: string): string {
  return parseDateStr(value).toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: 'short' });
}
export function monthLabel(date: Date): string {
  return date.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
}
export function relativeDay(value: string): string {
  const target = parseDateStr(value);
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const diff = Math.round((target.getTime() - today.getTime()) / 86_400_000);
  if (diff === 0) return 'Hoje';
  if (diff === 1) return 'Amanhã';
  if (diff === -1) return 'Ontem';
  if (diff > 1 && diff < 7) return `Em ${diff} dias`;
  if (diff < -1 && diff > -7) return `Há ${-diff} dias`;
  return fmtLongDateStr(value);
}
export function durationLabel(startIso: string, endIso?: string | null): string {
  const start = new Date(startIso).getTime();
  const end = endIso ? new Date(endIso).getTime() : Date.now();
  const mins = Math.max(0, Math.floor((end - start) / 60000));
  const h = Math.floor(mins / 60), m = mins % 60;
  return h > 0 ? `${h}h ${pad(m)}min` : `${m}min`;
}
export function initials(name: string): string {
  const parts = name.replace(/["']/g, '').trim().split(/\s+/);
  return ((parts[0]?.[0] || '') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}

// O evento guarda data/hora literais do clube (Curitiba: UTC-3, sem horário de verão desde 2019).
// É esse instante que decide a trava de 1 hora do RSVP e a liberação da conferência de presença.
export const RSVP_LOCK_MS = 60 * 60 * 1000;
type EventWhen = Pick<ClubEvent, 'event_date' | 'start_time'>;
export function eventStartMs(e: EventWhen): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(e.event_date ?? '')) return null;
  const t = (e.start_time ?? '').slice(0, 5);
  const ms = Date.parse(`${e.event_date}T${/^\d{2}:\d{2}$/.test(t) ? t : '00:00'}:00-03:00`);
  return Number.isFinite(ms) ? ms : null;
}
export function rsvpLocked(e: EventWhen, now = Date.now()): boolean {
  const ms = eventStartMs(e);
  return ms !== null && now >= ms - RSVP_LOCK_MS;
}
export function eventStarted(e: EventWhen, now = Date.now()): boolean {
  const ms = eventStartMs(e);
  return ms !== null && now >= ms;
}

export const KIND_HUE: Record<string, string> = {
  'Festa': 'var(--magenta)',
  'Passeio': 'var(--acid)',
  'Reunião': 'var(--steel)',
  'Evento externo': 'var(--amber)',
  'Open House': 'var(--blood)',
  'Outro': 'var(--teal)',
  'Ordinária': 'var(--steel)',
  'Extraordinária': 'var(--amber)',
  'Emergencial': 'var(--blood)',
  'Diretoria': 'var(--violet)',
};
export function kindHue(kind: string): string { return KIND_HUE[kind] || 'var(--tan)'; }

export const CARGO_HUE: Record<string, string> = {
  DIRETORIA: 'var(--blood)',
  CONSELHO: 'var(--steel)',
  GERAL: 'var(--tan)',
};
export function cargoHue(cargo: string | null | undefined): string { return CARGO_HUE[cargo ?? ''] || 'var(--tan)'; }

export const PATCH_HUE: Record<string, string> = {
  'FULL PATCH': 'var(--teal)', 'HALF PATCH': 'var(--steel)', 'PROSPECT': 'var(--violet)',
};
export function patchHue(patch: string | null | undefined): string { return PATCH_HUE[patch ?? ''] || 'var(--tan)'; }

// Cargo e função formam um rótulo só nas listas, na chamada e no PDF: "DIRETORIA · VICE PRESIDENTE".
export function memberLabel(m: { cargo?: string | null; funcao?: string | null }): string {
  return [m.cargo, m.funcao].filter(Boolean).join(' · ');
}

export const MEETING_STATUS_META: Record<MeetingStatus, { label: string; hue: string }> = {
  agendada: { label: 'Agendada', hue: 'var(--steel)' },
  em_andamento: { label: 'Em andamento', hue: 'var(--blood)' },
  encerrada: { label: 'Encerrada', hue: 'var(--acid)' },
  cancelada: { label: 'Cancelada', hue: 'var(--tan)' },
};
export const PAUTA_STATUS_META: Record<PautaStatus, { label: string; hue: string }> = {
  pendente: { label: 'Pendente', hue: 'var(--tan)' },
  em_discussao: { label: 'Em discussão', hue: 'var(--amber)' },
  aprovado: { label: 'Aprovado', hue: 'var(--acid)' },
  rejeitado: { label: 'Rejeitado', hue: 'var(--blood)' },
  adiado: { label: 'Adiado', hue: 'var(--steel)' },
};
export const ATTENDANCE_META: Record<AttendanceStatus, { label: string; hue: string }> = {
  presente: { label: 'Presente', hue: 'var(--acid)' },
  ausente: { label: 'Ausente', hue: 'var(--blood)' },
  justificado: { label: 'Justificado', hue: 'var(--amber)' },
  pendente: { label: 'Pendente', hue: 'var(--tan)' },
};

export const PRESENCA_REAL_META: Record<PresencaReal, { label: string; hue: string }> = {
  foi: { label: 'Foi', hue: 'var(--acid)' },
  nao_foi: { label: 'Não foi', hue: 'var(--blood)' },
};

export const MENSALIDADE_STATUS_META: Record<MensalidadeStatus, { label: string; hue: string }> = {
  pago: { label: 'Pago', hue: 'var(--acid)' },
  pendente: { label: 'Pendente', hue: 'var(--tan)' },
  atrasado: { label: 'Atrasado', hue: 'var(--blood)' },
  isento: { label: 'Isento', hue: 'var(--steel)' },
};

export const COMPETENCIA_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

export function currentCompetencia(): string {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
}
export function shiftCompetencia(value: string, delta: number): string {
  const [y, m] = value.split('-').map(Number);
  const d = new Date(y, (m || 1) - 1 + delta, 1);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
}
export function competenciaLabel(value: string): string {
  const label = monthLabel(parseDateStr(`${value}-01`));
  return label.charAt(0).toUpperCase() + label.slice(1);
}
// Valor do clube em vigor numa competência: o reajuste mais antigo que não a ultrapasse.
// Sem histórico, o valor é o padrão do clube (MENSALIDADE_PADRAO_CENTS).
export function valorVigenteCents(valores: { competencia: string; valor_cents: number }[], competencia: string, padrao: number): number {
  let valor = padrao;
  for (const v of [...valores].filter(v => COMPETENCIA_RE.test(v.competencia)).sort((a, b) => a.competencia.localeCompare(b.competencia))) {
    if (v.competencia > competencia) break;
    if (Number.isInteger(v.valor_cents) && v.valor_cents > 0) valor = v.valor_cents;
  }
  return valor;
}

// Contas do clube: dinheiro vive em centavos, nunca em ponto flutuante.
export const CONTAS_STATUS_META: Record<ContaStatus, { label: string; hue: string }> = {
  pago: { label: 'Pago', hue: 'var(--acid)' },
  pendente: { label: 'Pendente', hue: 'var(--tan)' },
  atrasado: { label: 'Atrasado', hue: 'var(--blood)' },
  isento: { label: 'Isento', hue: 'var(--steel)' },
};
export const CONTA_HUE: Record<string, string> = {
  Aluguel: 'var(--amber)', 'Água': 'var(--steel)', Luz: 'var(--acid)', Internet: 'var(--magenta)',
};
export function contaHue(categoria: string): string { return CONTA_HUE[categoria] || 'var(--tan)'; }

export function brl(cents: number | null | undefined): string {
  if (cents === null || cents === undefined) return '--';
  const [int, dec] = (Math.abs(cents) / 100).toFixed(2).split('.');
  return `${(cents < 0 ? '-' : '') + int.replace(/\B(?=(\d{3})+$)/g, '.')},${dec}`;
}
// Aceita 1850, 1.850,00 e R$ 1850,50. Devolve null para vazio e undefined para valor inválido.
export function parseBRL(raw: string): number | null | undefined {
  const t = raw.replace(/[R$\s]/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.');
  if (!t) return null;
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(t)) return undefined;
  return Math.round(Number(t) * 100);
}

const SAIDA = 'carniceiros:saiu-do-site';
// Um toque pode levar o aparelho para fora do site (visualizador de PDF, WhatsApp) e a aba ser descartada.
export function marcarSaida() {
  try { sessionStorage.setItem(SAIDA, location.href); } catch { /* aba sem armazenamento */ }
}
export function consumirSaida(): boolean {
  try { const marcada = sessionStorage.getItem(SAIDA); if (!marcada) return false; sessionStorage.removeItem(SAIDA); return true; } catch { return false; }
}