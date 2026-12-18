export type MemberCargo = 'DIRETORIA' | 'CONSELHO' | 'GERAL';
export const MEMBER_CARGOS: MemberCargo[] = ['DIRETORIA', 'CONSELHO', 'GERAL'];
export type MemberFuncao =
  | 'PRESIDENTE' | 'VICE PRESIDENTE' | 'SECRETARIO' | 'FINANCEIRO' | 'DISCIPLINA'
  | 'MANUTENÇÃO' | 'ESTOQUE' | 'MENSALIDADE' | 'CHAMADA';
export const MEMBER_FUNCOES: MemberFuncao[] = ['PRESIDENTE', 'VICE PRESIDENTE', 'SECRETARIO', 'FINANCEIRO', 'DISCIPLINA', 'MANUTENÇÃO', 'ESTOQUE', 'MENSALIDADE', 'CHAMADA'];
export type MemberPatch = 'FULL PATCH' | 'HALF PATCH' | 'PROSPECT';
export const MEMBER_PATCHES: MemberPatch[] = ['FULL PATCH', 'HALF PATCH', 'PROSPECT'];

export type Member = {
  id: string; name: string; nickname: string | null;
  cargo: MemberCargo; funcao: MemberFuncao | null; patch: MemberPatch | null;
  phone: string | null; email: string | null; active: boolean; created_at?: string;
  photo_version?: number | null; mensalidade_cents?: number | null; pode_fiado?: boolean | null;
};

export type MeetingStatus = 'agendada' | 'em_andamento' | 'encerrada' | 'cancelada';
// Ata estruturada: cada tópico é um bloco com título e uma caixa de texto (lista de assuntos).
export type AtaTopico = { titulo: string; texto: string };
export type Meeting = {
  id: string; title: string; kind: string; location: string | null;
  scheduled_at: string; status: MeetingStatus;
  started_at: string | null; ended_at: string | null;
  ata_abertura?: string | null; ata_encerramento?: string | null; ata_topicos?: AtaTopico[] | null;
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
  id: string; meeting_id: string; member_id: string; status: AttendanceStatus; justificativa?: string | null; created_at?: string;
};

export type EventKind = 'Festa' | 'Passeio' | 'Reunião' | 'Evento externo' | 'Open House' | 'Outro';
export type ClubEvent = {
  id: string; title: string; kind: string; location: string | null;
  meetup_location: string | null; meetup_time: string | null;
  event_date: string; start_time: string | null; end_time: string | null;
  description: string | null; source: 'manual' | 'ia'; flyer_id: string | null; created_at?: string;
  fixado?: boolean | null;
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
// Presença real conferida pela liderança depois do evento; null = ainda não conferido.
export type PresencaReal = 'foi' | 'nao_foi';
export type EventRsvp = {
  id: string; event_id: string; member_id: string; status: RsvpStatus;
  justificativa?: string | null; presenca_real?: PresencaReal | null; justificativa_tardia?: boolean;
  created_at?: string;
};
export const RSVP_STATUS: RsvpStatus[] = ['confirmado', 'ausente'];

export type MensalidadeStatus = 'pago' | 'pendente' | 'atrasado' | 'isento';
export type Mensalidade = {
  id: string; member_id: string; competencia: string; status: MensalidadeStatus;
  observacao: string | null; created_at?: string; updated_at?: string;
};
export const MENSALIDADE_STATUS: MensalidadeStatus[] = ['pago', 'pendente', 'atrasado', 'isento'];
export const MENSALIDADE_PADRAO_CENTS = 9000;
// O livro-razão do clube começa em janeiro de 2026: antes disso não havia lançamento, então nenhum
// mês anterior pode virar atraso na conta do ano.
export const MENSALIDADE_DESDE = '2026-01';
// Reajuste do valor do clube: vale da competência registrada em diante. As linhas antigas ficam
// no histórico, então meses anteriores a um reajuste continuam calculados com o valor da época.
export type MensalidadeValor = {
  id?: string; competencia: string; valor_cents: number; observacao: string | null;
  created_by?: string | null; created_at?: string; updated_at?: string;
};
export type MensalidadeValores = { padraoCents: number; vigenteCents: number; valores: MensalidadeValor[] };
// A mensalidade do mês entregue pronta no /api/me: o painel não precisa descobrir o valor em vigor sozinho.
export type MinhaMensalidade = { competencia: string; status: MensalidadeStatus; valor_cents: number; observacao: string | null; lancada_em: string | null };
// Ranking de presença: chamado da reunião + presença conferida no evento, na mesma moeda para todo o clube.
export type RankingItem = { member_id: string; nome: string; apelido: string | null; reunioes: number; eventos: number; total: number };
export type RankingClube = {
  itens: RankingItem[]; base: { reunioes: number; eventos: number };
  eu: (RankingItem & { posicao: number }) | null;
};
// Resumo do ano (lógica da planilha): o servidor calcula a partir do livro-razão e do valor em vigor em cada mês.
// `fixo` marca o membro com valor próprio no cadastro (nômade): no resumo ele sai da lista do geral.
export type ResumoDevendo = { id: string; name: string; de: number; ate: number; meses: number; mesesAtrasados: number; atrasadoCents: number; aPagarCents: number; totalCents: number; valorCents: number; fixo: boolean };
export type ResumoMensalidade = {
  ano: number; mes: number; competencia: string; valorPadraoCents: number; membros: number; emDiaMes: number;
  pagaram: { id: string; name: string; valorCents: number; fixo: boolean }[]; isentos: { id: string; name: string; valorCents: number; fixo: boolean }[];
  devem: ResumoDevendo[];
  arrecadadoAnoCents: number; arrecadadoMesCents: number; atrasadoCents: number; aPagarCents: number; emAbertoCents: number;
  mesesAtrasados: number; mesesConsiderados: number; desdeMes: number | null; ateMes: number; enviado: string | null;
  mesFechado: boolean;
};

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

// Nota de bebida (e qualquer despesa avulsa): o nome é livre e o mês aceita quantas linhas quiser,
// cada uma com o próprio anexo e a própria leitura por IA.
export type ContaNota = {
  id?: string; competencia: string; titulo: string; fornecedor: string | null;
  valor_cents: number | null; data: string | null; status: ContaStatus; observacao: string | null;
  has_arquivo?: boolean; arquivo_version?: number | null; created_at?: string; updated_at?: string;
};
export type ContaNotaInput = { id: string; competencia: string; titulo: string; fornecedor?: string | null; valor_cents?: number | null; data?: string | null; status?: ContaStatus; observacao?: string | null };

export type EstoqueItem = { id?: string; produto: string; quantidade: number; created_at?: string; updated_at?: string };

// Caderno de fiados do bar. O lançamento guarda o que foi consumido; o desconto de 30% é do acerto,
// decidido pela data em que a conta do mês foi paga em relação à Reunião Ordinária da competência.
export const FIADO_DESCONTO_PCT = 30;
export type FiadoLancamento = {
  id?: string; member_id: string; competencia: string; descricao: string;
  valor_cents: number; data: string | null; created_at?: string; updated_at?: string;
};
export type FiadoPrazo = { meeting_id: string; title: string; scheduled_at: string; dia: string };
export type FiadoMembro = {
  member_id: string; nome: string; lancamentos: FiadoLancamento[];
  total_cents: number; desconto_cents: number; devido_cents: number; pago_cents: number;
  saldo_cents: number; pago_em: string | null; desconto_aplicado: boolean; vencido: boolean;
};
export type FiadoResumo = {
  competencia: string; prazo: FiadoPrazo | null; pode_lancar: boolean;
  desconto_pct: number; hoje: string; membros: FiadoMembro[];
};
export type FiadoLancamentoInput = { member_id: string; competencia: string; descricao: string; valor_cents: number; data?: string | null };
export type FiadoLancamentoPatch = { descricao?: string; valor_cents?: number; data?: string | null; competencia?: string };
// O acerto leva a data do pagamento: é ela (não o hoje) que decide se o mês ganhou o desconto de 30%.
export type FiadoAcertoInput = { member_id: string; competencia: string; pago_em: string; valor_pago_cents?: number | null; observacao?: string | null };

export type Summary = {
  activeMembers: number; meetingsTotal: number; meetingsLive: number;
  meetingsScheduled: number; meetingsDone: number; upcomingEvents: number;
  nextMeeting: Pick<Meeting, 'id' | 'title' | 'kind' | 'scheduled_at' | 'status'> | null;
  nextEvents: Pick<ClubEvent, 'id' | 'title' | 'kind' | 'location' | 'event_date' | 'start_time'>[];
};

export const MEETING_KINDS = ['Ordinária', 'Extraordinária', 'Emergencial', 'Diretoria'] as const;
export const EVENT_KINDS = ['Festa', 'Passeio', 'Reunião', 'Evento externo', 'Open House', 'Outro'] as const;

export type SessionUser = { id: string; name: string; email: string | null; level: 'admin' | 'membro'; member_id: string | null; can_agenda: boolean; can_mensalidade: boolean; can_contas: boolean; can_estoque: boolean; can_chamada: boolean; can_fiado?: boolean; has_photo?: boolean; photo_version?: number | null; minha_mensalidade?: MinhaMensalidade | null };
export type AppUser = { id: string; name: string; email: string | null; level: string; status: 'pendente' | 'ativo' | 'bloqueado'; member_id: string | null; invite_expires: string | null; created_at: string; has_photo?: boolean; photo_version?: number | null };
export const PAUTA_STATUS: PautaStatus[] = ['pendente', 'em_discussao', 'aprovado', 'rejeitado', 'adiado'];
export const ATTENDANCE_STATUS: AttendanceStatus[] = ['presente', 'ausente', 'justificado', 'pendente'];

export type Reminder = { id: string; member_id: string | null; member_name: string | null; phone: string | null; subject: string; message: string; scheduled_at: string; status: 'pending' | 'sent' | 'failed'; sent_at: string | null; error: string | null; created_at: string };
export type AuditEntry = { id: string; actor_id: string | null; actor_name: string | null; action: string; entity: string; entity_id: string | null; detail: Record<string, unknown> | null; created_at: string };
export type SecurityEntry = { id: string; event: string; email: string | null; user_id: string | null; ip: string | null; route: string | null; client?: string | null; detail: Record<string, unknown> | null; created_at: string };