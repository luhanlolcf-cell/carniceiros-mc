export type MemberRole =
  | 'DIRETORIA/PRESIDENTE' | 'DIRETOR/VICE-PRESIDENTE' | 'CONSELHO/SECRETARIO'
  | 'DIRETORIA/FINANCEIRO' | 'DIRETORIA/DISCIPLINA' | 'CONSELHO/MANUTENÇÃO' | 'CONSELHO/ESTOQUE'
  | 'FULL PATCH/MENSALIDADE' | 'FULL PATCH' | 'HALF PATCH' | 'PROSPECT';

export type Member = {
  id: string; name: string; nickname: string | null; role: string;
  phone: string | null; email: string | null; active: boolean; created_at?: string;
  photo_version?: number | null;
};

export type MeetingStatus = 'agendada' | 'em_andamento' | 'encerrada' | 'cancelada';
export type Meeting = {
  id: string; title: string; kind: string; location: string | null;
  scheduled_at: string; status: MeetingStatus;
  started_at: string | null; ended_at: string | null;
  ata_abertura?: string | null; ata_encerramento?: string | null;
  version: number; created_at?: string;
};

export type PautaStatus = 'pendente' | 'em_discussao' | 'aprovado' | 'rejeitado' | 'adiado';
export type PautaItem = {
  id: string; meeting_id: string; sort_order: number; title: string;
  description: string | null; status: PautaStatus;
  discussion: string | null; decision: string | null; created_at?: string;
};

export type AttendanceStatus = 'pendente' | 'presente' | 'ausente' | 'justificado';
export type Attendance = {
  id: string; meeting_id: string; member_id: string; status: AttendanceStatus; created_at?: string;
};

export type EventKind = 'Festa' | 'Passeio' | 'Reunião' | 'Evento externo' | 'Outro';
export type ClubEvent = {
  id: string; title: string; kind: string; location: string | null;
  event_date: string; start_time: string | null; end_time: string | null;
  description: string | null; source: 'manual' | 'ia'; flyer_id: string | null; created_at?: string;
};

export type Extraction = {
  title: string; kind: string; location: string | null; event_date: string | null;
  start_time: string | null; end_time: string | null; description: string | null;
};
export type FlyerStatus = 'pending' | 'ready' | 'parsing' | 'parsed' | 'failed';
export type Flyer = {
  id: string; status: FlyerStatus; extraction: Extraction | null; error: string | null; created_at?: string;
};

export type MeetingDetail = { meeting: Meeting; pauta: PautaItem[]; attendance: Attendance[] };

export type RsvpStatus = 'confirmado' | 'ausente';
export type EventRsvp = { id: string; event_id: string; member_id: string; status: RsvpStatus; created_at?: string };
export const RSVP_STATUS: RsvpStatus[] = ['confirmado', 'ausente'];

export type MensalidadeStatus = 'pago' | 'pendente' | 'atrasado' | 'isento';
export type Mensalidade = {
  id: string; member_id: string; competencia: string; status: MensalidadeStatus;
  observacao: string | null; created_at?: string; updated_at?: string;
};
export const MENSALIDADE_STATUS: MensalidadeStatus[] = ['pago', 'pendente', 'atrasado', 'isento'];

export type ContaCategoria = 'Aluguel' | 'Água' | 'Luz' | 'Internet';
export type ContaStatus = 'pendente' | 'pago' | 'atrasado' | 'isento';
export type Conta = {
  id?: string; categoria: string; competencia: string; valor_cents: number | null;
  vencimento: string | null; status: ContaStatus; observacao: string | null;
  has_comprovante?: boolean; comprovante_version?: number | null; created_at?: string;
};
export const CONTAS_CATEGORIAS: ContaCategoria[] = ['Aluguel', 'Água', 'Luz', 'Internet'];
// O que a IA extrai do comprovante anexado (o servidor decide o que aplicar na linha).
export type ContaLeitura = { valor_cents: number | null; vencimento: string | null; pago: boolean; pago_em: string | null; favorecido: string | null; observacao: string | null };
export const CONTAS_STATUS: ContaStatus[] = ['pendente', 'pago', 'atrasado', 'isento'];
// Slug sem acento para a URL do comprovante (o servidor só aceita estes quatro).
export const CONTAS_SLUG: Record<string, string> = { Aluguel: 'aluguel', 'Água': 'agua', Luz: 'luz', Internet: 'internet' };

export type EstoqueItem = { id?: string; produto: string; quantidade: number; created_at?: string; updated_at?: string };

export type Summary = {
  activeMembers: number; meetingsTotal: number; meetingsLive: number;
  meetingsScheduled: number; meetingsDone: number; upcomingEvents: number;
  nextMeeting: Pick<Meeting, 'id' | 'title' | 'kind' | 'scheduled_at' | 'status'> | null;
  nextEvents: Pick<ClubEvent, 'id' | 'title' | 'kind' | 'location' | 'event_date' | 'start_time'>[];
};

export const MEETING_KINDS = ['Ordinária', 'Extraordinária', 'Emergencial', 'Diretoria'] as const;
export const EVENT_KINDS = ['Festa', 'Passeio', 'Reunião', 'Evento externo', 'Outro'] as const;
export const MEMBER_ROLES: MemberRole[] = ['DIRETORIA/PRESIDENTE', 'DIRETOR/VICE-PRESIDENTE', 'CONSELHO/SECRETARIO', 'DIRETORIA/FINANCEIRO', 'DIRETORIA/DISCIPLINA', 'CONSELHO/MANUTENÇÃO', 'CONSELHO/ESTOQUE', 'FULL PATCH/MENSALIDADE', 'FULL PATCH', 'HALF PATCH', 'PROSPECT'];

export type SessionUser = { id: string; name: string; email: string | null; level: 'admin' | 'membro'; member_id: string | null; can_agenda: boolean; can_mensalidade: boolean; can_contas: boolean; can_estoque: boolean; has_photo?: boolean; photo_version?: number | null };
export type AppUser = { id: string; name: string; email: string | null; level: string; status: 'pendente' | 'ativo' | 'bloqueado'; member_id: string | null; invite_expires: string | null; created_at: string; has_photo?: boolean; photo_version?: number | null };
export const PAUTA_STATUS: PautaStatus[] = ['pendente', 'em_discussao', 'aprovado', 'rejeitado', 'adiado'];
export const ATTENDANCE_STATUS: AttendanceStatus[] = ['presente', 'ausente', 'justificado', 'pendente'];