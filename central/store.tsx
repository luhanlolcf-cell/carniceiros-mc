import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { RequestError, backendUrl, compressImage, fetchBlob, jsonInit, message, requestBackend, signedPath, uploadToSigned } from '@/api';
import { competenciaLabel } from '@/lib/format';
import { enviarImagemGrupo } from '@/lib/imagemGrupo';
import { enviarImagemAgenda } from '@/lib/imagemAgenda';
import { pdfParaFoto } from '@/lib/pdfFoto';
import { clearDeviceToken, isNativeApp, restoreDeviceToken, saveDeviceToken } from '@/lib/device';
import { applyAppUpdate as applyBundle, checkAppUpdate, confirmBoot, downloadAppUpdate, type AppUpdate } from '@/lib/appUpdate';
import { CONTAS_SLUG, FIADO_DESCONTO_PCT, type Attendance, type ClubEvent, type Conta, type ContaLeitura, type ContaNota, type ContaNotaInput, type ContaStatus, type EstoqueItem, type EventRsvp, type FiadoAcertoInput, type FiadoLancamentoInput, type FiadoLancamentoPatch, type FiadoResumo, type Member, type Meeting, type MeetingDetail, type Mensalidade, type MensalidadeStatus, type PresencaReal, type RankingClube, type SessionUser, type Summary } from '@/types';

type AuthState = 'loading' | 'ready' | 'guest' | 'error';
type ContaInput = { categoria: string; competencia: string; status: ContaStatus; valor_cents?: number | null; vencimento?: string | null; observacao?: string | null };

type ClubValue = {
  local: boolean;
  authState: AuthState;
  me: SessionUser | null;
  canEdit: boolean;
  canAgenda: boolean;
  canFlyer: boolean;
  canMensalidade: boolean;
  canContas: boolean;
  canEstoque: boolean;
  canChamada: boolean;
  invite: string | null;
  clearInvite: () => void;
  // Hot-update do bundle do APK: null = sem pacote novo; 'installing' baixa; 'ready' espera o reinício.
  appUpdate: AppUpdate | null;
  appUpdatePhase: 'installing' | 'ready' | 'applying' | null;
  applyAppUpdate: () => Promise<void>;
  login: (email: string, password: string) => Promise<void>;
  bootstrap: (name: string, email: string, password: string) => Promise<void>;
  acceptInvite: (token: string, email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshMe: () => Promise<void>;
  updateMe: (patch: { name?: string; email?: string }) => Promise<void>;
  members: Member[];
  meetings: Meeting[];
  events: ClubEvent[];
  rsvps: EventRsvp[];
  attendance: Attendance[];
  mensalidades: Mensalidade[];
  contas: Conta[];
  reloadContas: () => Promise<void>;
  setConta: (input: ContaInput) => Promise<Conta | null>;
  attachComprovante: (categoria: string, competencia: string, file: File) => Promise<void>;
  lerComprovante: (categoria: string, competencia: string, anexo?: Blob) => Promise<ContaLeitura | null>;
  removeComprovante: (categoria: string, competencia: string) => Promise<void>;
  notas: ContaNota[];
  addNota: (input: Omit<ContaNotaInput, 'id'>) => Promise<ContaNota | null>;
  patchNota: (id: string, patch: Partial<Omit<ContaNotaInput, 'id' | 'competencia'>>) => Promise<void>;
  removeNota: (id: string) => Promise<void>;
  anexarNota: (id: string, file: File) => Promise<void>;
  lerNota: (id: string, anexo?: Blob) => Promise<ContaLeitura | null>;
  removerAnexoNota: (id: string) => Promise<void>;
  estoque: EstoqueItem[];
  reloadEstoque: () => Promise<void>;
  saveEstoqueItem: (item: EstoqueItem) => Promise<EstoqueItem | null>;
  deleteEstoqueItem: (id: string) => Promise<void>;
  // Caderno de fiados: o resumo vem pronto do servidor porque o prazo é a Reunião Ordinária da competência.
  fiado: FiadoResumo | null;
  reloadFiado: (competencia?: string) => Promise<void>;
  addLancamento: (input: FiadoLancamentoInput) => Promise<void>;
  patchLancamento: (id: string, patch: FiadoLancamentoPatch, competencia: string) => Promise<void>;
  removeLancamento: (id: string, competencia: string) => Promise<void>;
  setAcerto: (input: FiadoAcertoInput) => Promise<void>;
  desfazerAcerto: (member_id: string, competencia: string) => Promise<void>;
  summary: Summary | null;
  // Presença contada por integrante (chamada da reunião + conferência do evento).
  ranking: RankingClube | null;
  reloadRanking: () => Promise<void>;
  loading: boolean;
  error: string | null;
  reload: () => Promise<void>;
  reloadSummary: () => Promise<void>;
  reloadMembers: () => Promise<void>;
  reloadRsvps: () => Promise<void>;
  reloadAttendance: () => Promise<void>;
  confirmPresence: (eventId: string) => Promise<void>;
  cancelPresence: (eventId: string, justificativa?: string) => Promise<void>;
  justifyRsvp: (eventId: string, justificativa: string) => Promise<EventRsvp>;
  conferRsvp: (eventId: string, memberId: string, presenca: PresencaReal | 'limpar') => Promise<void>;
  confirmMeetingPresence: (meetingId: string) => Promise<Attendance>;
  cancelMeetingPresence: (meetingId: string, justificativa: string) => Promise<Attendance>;
  setMemberRsvp: (eventId: string, memberId: string, status: 'confirmado' | 'ausente' | 'remover') => Promise<void>;
  reloadMensalidades: () => Promise<Mensalidade[]>;
  setMensalidade: (memberId: string, competencia: string, status: MensalidadeStatus, observacao?: string | null) => Promise<void>;
  createMember: (data: Omit<Member, 'id' | 'created_at'>) => Promise<Member>;
  updateMember: (id: string, patch: Partial<Member>) => Promise<void>;
  deleteMember: (id: string) => Promise<void>;
  bulkDeleteMembers: (ids: string[]) => Promise<void>;
  bulkActiveMembers: (ids: string[], active: boolean) => Promise<void>;
  createMeeting: (data: { title: string; kind: string; location: string | null; scheduled_at: string }) => Promise<Meeting>;
  updateMeeting: (id: string, patch: Partial<Meeting>, version: number) => Promise<Meeting>;
  deleteMeeting: (id: string) => Promise<void>;
  startMeeting: (id: string) => Promise<void>;
  endMeeting: (id: string) => Promise<void>;
  getMeetingDetail: (id: string) => Promise<MeetingDetail>;
  createEvent: (data: Omit<ClubEvent, 'id' | 'created_at'>) => Promise<ClubEvent>;
  updateEvent: (id: string, patch: Partial<ClubEvent>) => Promise<void>;
  deleteEvent: (id: string) => Promise<void>;
  bulkDeleteEvents: (ids: string[]) => Promise<void>;
  seed: () => Promise<void>;
};

const ClubContext = createContext<ClubValue | null>(null);
const uid = () => crypto.randomUUID();

// Nota digitalizada chega como PDF e a visão da nuvem só aceita imagem: a prévia em JPEG é gerada
// no aparelho e sobe como objeto separado. O anexo exibido continua sendo o PDF original.
async function subirPreviaLeitura(slug: string, competencia: string, anexo: Blob) {
  const foto = await pdfParaFoto(anexo);
  const intent = await requestBackend(`/api/contas/${slug}/${competencia}/comprovante/leitura`, { method: 'POST' });
  await uploadToSigned(signedPath(intent), foto);
}

// Mesma prévia para as notas avulsas, que são endereçadas pelo id da linha.
async function subirPreviaNota(id: string, anexo: Blob) {
  const foto = await pdfParaFoto(anexo);
  const intent = await requestBackend(`/api/contas/notas/${id}/arquivo/leitura`, { method: 'POST' });
  await uploadToSigned(signedPath(intent), foto);
}

export function ClubProvider({ children }: { children: ReactNode }) {
  const local = import.meta.env.DEV;
  const [authState, setAuthState] = useState<AuthState>('loading');
  const [me, setMe] = useState<SessionUser | null>(null);
  const [invite, setInvite] = useState<string | null>(() => new URLSearchParams(window.location.search).get('convite'));
  const [members, setMembers] = useState<Member[]>([]);
  const [meetings, setMeetings] = useState<Meeting[]>([]);
  const [events, setEvents] = useState<ClubEvent[]>([]);
  const [rsvps, setRsvps] = useState<EventRsvp[]>([]);
  const [attendance, setAttendance] = useState<Attendance[]>([]);
  const [mensalidades, setMensalidades] = useState<Mensalidade[]>([]);
  const [contas, setContas] = useState<Conta[]>([]);
  const [notas, setNotas] = useState<ContaNota[]>([]);
  const [estoque, setEstoque] = useState<EstoqueItem[]>([]);
  const [fiado, setFiado] = useState<FiadoResumo | null>(null);
  const [ranking, setRanking] = useState<RankingClube | null>(null);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const epoch = useRef(0);
  const bootDone = useRef(false);
  const updateChecked = useRef(false);
  // Recarga o rascunho antes de o React publicar o novo "me": sem isso o reload chamaria Contas sem permissão.
  const canContasRef = useRef(false);
  const [appUpdate, setAppUpdate] = useState<AppUpdate | null>(null);
  const [appUpdatePhase, setAppUpdatePhase] = useState<'installing' | 'ready' | 'applying' | null>(null);

  // O pacote é baixado em silêncio; o reinício é um toque, para não cortar uma ata no meio.
  const runAppUpdate = useCallback(async () => {
    if (!isNativeApp() || updateChecked.current) return;
    updateChecked.current = true;
    try {
      const found = await checkAppUpdate();
      if (!found) return;
      setAppUpdatePhase('installing');
      await downloadAppUpdate(found);
      setAppUpdate(found);
      setAppUpdatePhase('ready');
    } catch { setAppUpdatePhase(null); }
  }, []);

  const applyAppUpdate = useCallback(async () => {
    setAppUpdatePhase('applying');
    try { await applyBundle(); } catch { setAppUpdatePhase('ready'); toast.error('Não foi possível aplicar a atualização agora. Tente de novo.'); }
  }, []);

  const reloadSummary = useCallback(async () => {
    try { setSummary(await requestBackend('/api/summary')); } catch { /* resumo é secundário */ }
  }, []);

  // Ranking de presença do painel: o app reê a cada entrada na tela, senão a chamada da liderança demoraria a aparecer.
  const reloadRanking = useCallback(async () => {
    try { setRanking(await requestBackend('/api/ranking') as RankingClube); } catch { /* ninguém fica sem o painel por causa do ranking */ }
  }, []);

  const reloadMensalidades = useCallback(async () => {
    try {
      const linhas = await requestBackend('/api/mensalidade');
      setMensalidades(linhas);
      return linhas as Mensalidade[];
    } catch { return [] as Mensalidade[]; /* o quadro do mês é secundário fora da tela */ }
  }, []);

  // Contas do clube: só quem tem o guard chama as rotas. Chamar e engolir 403 encheria o log de segurança com falsas negações.
  // As notas avulsas caem à parte: sem a tabela no ar, as quatro contas fixas continuam aparecendo.
  const reloadContas = useCallback(async () => {
    if (!canContasRef.current) return;
    const [fixas, extras] = await Promise.all([
      requestBackend('/api/contas').catch(() => []),
      requestBackend('/api/contas/notas').catch(() => []),
    ]);
    setContas(fixas as Conta[]);
    setNotas(extras as ContaNota[]);
  }, []);

  const reloadEstoque = useCallback(async () => {
    try { setEstoque(await requestBackend('/api/estoque')); } catch { setEstoque([]); }
  }, []);

  const reload = useCallback(async () => {
    const guard = ++epoch.current;
    setLoading(true); setError(null);
    try {
      const identity = await requestBackend('/api/me');
      if (guard !== epoch.current) return;
      // O servidor só entrega a tarefa para quem mexe na planilha: aqui é onde a imagem do grupo é desenhada.
      const resumoPendente = (identity.resumo_pendente ?? null) as string | null;
      const agendaPendente = (identity.agenda_pendente ?? null) as string | null;
      canContasRef.current = (identity as SessionUser).can_contas === true;
      setMe(identity as SessionUser); setAuthState('ready');
      void runAppUpdate();
      // Presença própria na agenda: fora do caminho crítico da entrada.
      void reloadAttendance();
      // A janela do AGENDA 2027 não espera o livro-razão: o servidor já marcou a tarefa, o app desenha e manda.
      if (agendaPendente) {
        void enviarImagemAgenda('auto').then(saiu => {
          if (saiu === 'enviado') toast.success('Agenda do grupo AGENDA 2027 atualizada com os próximos compromissos.');
          else if (saiu === 'falhou') toast.error('A agenda automática do grupo AGENDA 2027 não saiu. Envie pelo botão da Agenda.');
        });
      }
      const [m, mt, ev, rs, rk] = await Promise.all([
        requestBackend('/api/members'),
        requestBackend('/api/meetings'),
        requestBackend('/api/events'),
        requestBackend('/api/rsvp'),
        requestBackend('/api/ranking').catch(() => null),
      ]);
      if (guard !== epoch.current) return;
      setMembers(m); setMeetings(mt); setEvents(ev); setRsvps(rs); setRanking(rk as RankingClube | null);
      // Livro-razão fora do caminho crítico: falha nele não barra a entrada no app.
      const livro = await reloadMensalidades();
      if (resumoPendente && guard === epoch.current) {
        const competencia = resumoPendente;
        void enviarImagemGrupo(competencia, 'auto', m as Member[], livro).then(saiu => {
          if (saiu === 'enviado') toast.success(`Resumo de ${competenciaLabel(competencia)} enviado ao grupo Contas.`);
          else if (saiu === 'falhou') toast.error(`O resumo automático de ${competenciaLabel(competencia)} não saiu. Envie pelo botão em Mensalidades.`);
        });
      }
      await reloadContas();
      await reloadEstoque();
      await reloadSummary();
    } catch (e) {
      if (guard !== epoch.current) return;
      if (e instanceof RequestError && e.code === 'login_required') { setAuthState('guest'); setMe(null); }
      else { setAuthState('error'); setError(message(e)); }
    } finally {
      if (guard === epoch.current) {
        setLoading(false);
        // Boot confirmado: o nativo passa a considerar este pacote o último bom conhecido.
        if (!bootDone.current) { bootDone.current = true; void confirmBoot(); }
      }
    }
  }, [reloadSummary, reloadMensalidades, reloadContas, reloadEstoque, runAppUpdate]);

  // O cofre nativo é lido antes do primeiro /api/me: sem token restaurado o app abre no login.
  useEffect(() => { void restoreDeviceToken().then(() => reload()); }, [reload]);

  const fail = useCallback((e: unknown) => { toast.error(message(e)); }, []);

  const clearInvite = useCallback(() => {
    setInvite(null);
    // Só o parâmetro do convite sai da URL: a hash guarda a tela aberta.
    window.history.replaceState(null, '', window.location.pathname + window.location.hash);
  }, []);

  const afterAuth = useCallback(async () => { clearInvite(); await reload(); }, [clearInvite, reload]);

  const login = useCallback(async (email: string, password: string) => {
    // No APK a sessão é por token do aparelho; no navegador continua sendo o cookie HttpOnly.
    const res = await requestBackend('/api/auth/login', jsonInit('POST', isNativeApp() ? { email, password, client: 'apk' } : { email, password }));
    if (isNativeApp() && typeof res?.token === 'string') await saveDeviceToken(res.token);
    await afterAuth();
  }, [afterAuth]);

  const bootstrap = useCallback(async (name: string, email: string, password: string) => {
    await requestBackend('/api/auth/bootstrap', jsonInit('POST', { name, email, password }));
    await afterAuth();
  }, [afterAuth]);

  const acceptInvite = useCallback(async (token: string, email: string, password: string) => {
    await requestBackend('/api/auth/accept-invite', jsonInit('POST', { token, email, password }));
    await afterAuth();
  }, [afterAuth]);

  const logout = useCallback(async () => {
    try { await requestBackend('/api/auth/logout', { method: 'POST' }); } catch (e) { fail(e); }
    await clearDeviceToken();
    setMe(null); setAuthState('guest'); setMembers([]); setMeetings([]); setEvents([]); setRsvps([]); setAttendance([]); setMensalidades([]); setContas([]); setNotas([]); setEstoque([]); setFiado(null); setSummary(null);
    canContasRef.current = false;
  }, [fail]);

  // Perfil próprio: o servidor só aceita mexer no registro da sessão.
  const refreshMe = useCallback(async () => {
    try {
      const identity = await requestBackend('/api/me');
      canContasRef.current = (identity as SessionUser).can_contas === true;
      setMe(identity);
    } catch { /* a identidade em cache continua válida */ }
  }, []);

  const updateMe = useCallback(async (patch: { name?: string; email?: string }) => {
    try {
      const res = await requestBackend('/api/me', jsonInit('PATCH', patch));
      setMe(prev => (prev ? { ...prev, ...res } : prev));
      toast.success('Perfil atualizado.');
    } catch (e) { fail(e); throw e; }
  }, [fail]);

  const canEdit = me?.level === 'admin';  const canAgenda = me?.level === 'admin' || me?.can_agenda === true;
  // Todo membro autenticado pode adicionar panfleto (só isso: sem excluir ou criar evento manual).
  const canFlyer = !!me;
  // Mensalidade: leitura para qualquer logado; escrita só pelo admin ou pelo cargo de mensalidade.
  const canMensalidade = me?.can_mensalidade === true;
  // Contas do clube: só diretoria (e o administrador da conta).
  const canContas = me?.can_contas === true;
  // Estoque: todos os membros logados consultam; diretoria e conselho cadastram.
  const canEstoque = me?.can_estoque === true;
  // Conferência de presença real: administração, diretoria e quem tem a função CHAMADA.
  const canChamada = me?.level === 'admin' || me?.can_chamada === true;

  const createMember = useCallback(async (data: Omit<Member, 'id' | 'created_at'>) => {
    const id = uid();
    const temp: Member = { ...data, id, created_at: new Date().toISOString() };
    setMembers(prev => [...prev, temp].sort((a, b) => a.name.localeCompare(b.name)));
    try {
      const row = await requestBackend('/api/members', jsonInit('POST', { id, ...data }));
      setMembers(prev => prev.map(m => m.id === id ? row : m));
      void reloadSummary();
      toast.success('Membro adicionado ao clube.');
      return row as Member;
    } catch (e) { setMembers(prev => prev.filter(m => m.id !== id)); fail(e); throw e; }
  }, [fail, reloadSummary]);

  const updateMember = useCallback(async (id: string, patch: Partial<Member>) => {
    let snapshot: Member | undefined;
    setMembers(prev => prev.map(m => { if (m.id === id) { snapshot = m; return { ...m, ...patch }; } return m; }));
    try {
      const row = await requestBackend(`/api/members/${id}`, jsonInit('PATCH', patch));
      setMembers(prev => prev.map(m => m.id === id ? row : m));
      void reloadSummary();
    } catch (e) { if (snapshot) setMembers(prev => prev.map(m => m.id === id ? snapshot! : m)); fail(e); throw e; }
  }, [fail, reloadSummary]);

  const restoreMember = useCallback(async (row: Member) => {
    await requestBackend('/api/members', jsonInit('POST', { id: row.id, name: row.name, nickname: row.nickname, cargo: row.cargo, funcao: row.funcao, patch: row.patch, phone: row.phone, email: row.email, active: row.active }));
    setMembers(prev => [...prev, row].sort((a, b) => a.name.localeCompare(b.name)));
    void reloadSummary();
  }, [reloadSummary]);

  const deleteMember = useCallback(async (id: string) => {
    const row = members.find(m => m.id === id);
    setMembers(prev => prev.filter(m => m.id !== id));
    try {
      await requestBackend(`/api/members/${id}`, { method: 'DELETE' });
      void reloadSummary();
      if (row) toast('Membro removido.', { action: { label: 'Desfazer', onClick: () => { void restoreMember(row).catch(fail); } } });
    } catch (e) { if (row) setMembers(prev => [...prev, row].sort((a, b) => a.name.localeCompare(b.name))); fail(e); throw e; }
  }, [members, fail, reloadSummary, restoreMember]);

  const bulkDeleteMembers = useCallback(async (ids: string[]) => {
    const rows = members.filter(m => ids.includes(m.id));
    setMembers(prev => prev.filter(m => !ids.includes(m.id)));
    try {
      await Promise.all(ids.map(id => requestBackend(`/api/members/${id}`, { method: 'DELETE' })));
      void reloadSummary();
      toast(`${rows.length} membros removidos.`, { action: { label: 'Desfazer', onClick: () => { void Promise.all(rows.map(restoreMember)).catch(fail); } } });
    } catch (e) { setMembers(prev => [...prev, ...rows].sort((a, b) => a.name.localeCompare(b.name))); fail(e); throw e; }
  }, [members, fail, reloadSummary, restoreMember]);

  const bulkActiveMembers = useCallback(async (ids: string[], active: boolean) => {
    setMembers(prev => prev.map(m => ids.includes(m.id) ? { ...m, active } : m));
    try {
      await Promise.all(ids.map(id => requestBackend(`/api/members/${id}`, jsonInit('PATCH', { active }))));
      void reloadSummary();
      toast.success(active ? 'Membros ativados.' : 'Membros desativados.');
    } catch (e) { fail(e); void reload(); }
  }, [fail, reload, reloadSummary]);

  const createMeeting = useCallback(async (data: { title: string; kind: string; location: string | null; scheduled_at: string }) => {
    const id = uid();
    const temp: Meeting = { ...data, id, status: 'agendada', started_at: null, ended_at: null, version: 1, created_at: new Date().toISOString() };
    setMeetings(prev => [temp, ...prev]);
    try {
      const row = await requestBackend('/api/meetings', jsonInit('POST', { id, ...data }));
      setMeetings(prev => prev.map(m => m.id === id ? row : m));
      void reloadSummary();
      toast.success('Reunião criada.');
      return row as Meeting;
    } catch (e) { setMeetings(prev => prev.filter(m => m.id !== id)); fail(e); throw e; }
  }, [fail, reloadSummary]);

  const updateMeeting = useCallback(async (id: string, patch: Partial<Meeting>, version: number) => {
    try {
      const row = await requestBackend(`/api/meetings/${id}`, jsonInit('PATCH', { ...patch, version }));
      setMeetings(prev => prev.map(m => m.id === id ? { ...m, ...row } : m));
      void reloadSummary();
      return row as Meeting;
    } catch (e) { fail(e); throw e; }
  }, [fail, reloadSummary]);

  const deleteMeeting = useCallback(async (id: string) => {
    const row = meetings.find(m => m.id === id);
    setMeetings(prev => prev.filter(m => m.id !== id));
    try {
      await requestBackend(`/api/meetings/${id}`, { method: 'DELETE' });
      void reloadSummary();
      toast.success('Reunião excluída.');
    } catch (e) { if (row) setMeetings(prev => [row, ...prev]); fail(e); throw e; }
  }, [meetings, fail, reloadSummary]);

  const startMeeting = useCallback(async (id: string) => {
    try {
      const row = await requestBackend(`/api/meetings/${id}/start`, { method: 'POST' });
      setMeetings(prev => prev.map(m => m.id === id ? { ...m, ...row } : m));
      void reloadSummary();
      toast.success('Reunião iniciada. Boa chamada!');
    } catch (e) { fail(e); throw e; }
  }, [fail, reloadSummary]);

  const endMeeting = useCallback(async (id: string) => {
    try {
      const row = await requestBackend(`/api/meetings/${id}/end`, { method: 'POST' });
      setMeetings(prev => prev.map(m => m.id === id ? { ...m, ...row } : m));
      void reloadSummary();
      const aviso = { enviado: 'Reunião encerrada. A planilha de mensalidades do ano foi enviada ao grupo Contas.', ja_enviado: 'Reunião encerrada. A planilha de mensalidades deste mês já tinha sido enviada ao grupo Contas.', enviando: 'Reunião encerrada. A planilha de mensalidades está sendo enviada ao grupo Contas.', falhou: 'Reunião encerrada, mas a planilha de mensalidades não saiu. Envie pelo botão em Mensalidades.' }[row.relatorio as string];
      const marcados = row.atrasados?.escritos as number | undefined;
      if (marcados) void reloadMensalidades();
      const atraso = marcados ? ` ${marcados} ${marcados === 1 ? 'mês fechou' : 'meses fecharam'} sem pagamento e ficaram como atrasado no quadro.` : '';
      const ata = { enviada: ' A ata foi enviada ao grupo CARNICEIROS MC.', falhou: ' A ata não chegou ao grupo CARNICEIROS MC, mas a reunião ficou encerrada.' }[row.ata as string] ?? '';
      // Retrato = o resumo do mês ao fechar a ordinária. `pelo_app` é a tarefa que o servidor passou para cá.
      const retrato = row.retrato === 'pelo_app' ? String(row.retrato_competencia ?? '') : '';
      const avisoRetrato = { enviado: ' O retrato do mês foi enviado ao grupo Contas.', ja_enviado: ' O retrato deste mês já tinha ido ao grupo Contas.', enviando: ' O retrato do mês está sendo enviado ao grupo Contas.', falhou: ' O retrato do mês não saiu. Envie pelo botão em Mensalidades.' }[row.retrato as string] ?? '';
      toast.success((aviso ?? 'Reunião encerrada.') + ata + atraso + (retrato ? '' : avisoRetrato));
      if (retrato) {
        const competencia = retrato;
        void enviarImagemGrupo(competencia, 'reuniao', members, mensalidades).then(saiu => {
          if (saiu === 'enviado') toast.success(`Retrato de ${competenciaLabel(competencia)} enviado ao grupo Contas.`);
          else if (saiu === 'falhou') toast.error(`O retrato de ${competenciaLabel(competencia)} não saiu. Envie pelo botão em Mensalidades.`);
        });
      }
    } catch (e) { fail(e); throw e; }
  }, [fail, reloadSummary, reloadMensalidades, members, mensalidades]);

  const getMeetingDetail = useCallback(async (id: string) => {
    return await requestBackend(`/api/meetings/${id}`) as MeetingDetail;
  }, []);

  const createEvent = useCallback(async (data: Omit<ClubEvent, 'id' | 'created_at'>) => {
    const id = uid();
    const temp: ClubEvent = { ...data, id, created_at: new Date().toISOString() };
    setEvents(prev => [...prev, temp].sort((a, b) => a.event_date.localeCompare(b.event_date)));
    try {
      const row = await requestBackend('/api/events', jsonInit('POST', { id, ...data }));
      if (row?.duplicate) {
        setEvents(prev => prev.filter(ev => ev.id !== id));
        toast.info('Este evento já está na agenda (mesmo nome e data). Nada foi adicionado.');
        return row as ClubEvent;
      }
      setEvents(prev => prev.map(ev => ev.id === id ? row : ev));
      void reloadSummary();
      toast.success('Evento adicionado à agenda.');
      return row as ClubEvent;
    } catch (e) { setEvents(prev => prev.filter(ev => ev.id !== id)); fail(e); throw e; }
  }, [fail, reloadSummary]);

  const updateEvent = useCallback(async (id: string, patch: Partial<ClubEvent>) => {
    let snapshot: ClubEvent | undefined;
    setEvents(prev => prev.map(ev => { if (ev.id === id) { snapshot = ev; return { ...ev, ...patch }; } return ev; }));
    try {
      const row = await requestBackend(`/api/events/${id}`, jsonInit('PATCH', patch));
      setEvents(prev => prev.map(ev => ev.id === id ? row : ev).sort((a, b) => a.event_date.localeCompare(b.event_date)));
      void reloadSummary();
    } catch (e) { if (snapshot) setEvents(prev => prev.map(ev => ev.id === id ? snapshot! : ev)); fail(e); throw e; }
  }, [fail, reloadSummary]);

  const restoreEvent = useCallback(async (row: ClubEvent) => {
    await requestBackend('/api/events', jsonInit('POST', { id: row.id, title: row.title, kind: row.kind, location: row.location, meetup_location: row.meetup_location, meetup_time: row.meetup_time, event_date: row.event_date, start_time: row.start_time, end_time: row.end_time, description: row.description, source: row.source, flyer_id: row.flyer_id }));
    setEvents(prev => [...prev, row].sort((a, b) => a.event_date.localeCompare(b.event_date)));
    void reloadSummary();
  }, [reloadSummary]);

  const deleteEvent = useCallback(async (id: string) => {
    const row = events.find(ev => ev.id === id);
    setEvents(prev => prev.filter(ev => ev.id !== id));
    try {
      await requestBackend(`/api/events/${id}`, { method: 'DELETE' });
      void reloadSummary();
      if (row) toast('Evento removido da agenda.', { action: { label: 'Desfazer', onClick: () => { void restoreEvent(row).catch(fail); } } });
    } catch (e) { if (row) setEvents(prev => [...prev, row].sort((a, b) => a.event_date.localeCompare(b.event_date))); fail(e); throw e; }
  }, [events, fail, reloadSummary, restoreEvent]);

  const bulkDeleteEvents = useCallback(async (ids: string[]) => {
    const rows = events.filter(ev => ids.includes(ev.id));
    setEvents(prev => prev.filter(ev => !ids.includes(ev.id)));
    try {
      await Promise.all(ids.map(id => requestBackend(`/api/events/${id}`, { method: 'DELETE' })));
      void reloadSummary();
      toast(`${rows.length} eventos removidos.`, { action: { label: 'Desfazer', onClick: () => { void Promise.all(rows.map(restoreEvent)).catch(fail); } } });
    } catch (e) { setEvents(prev => [...prev, ...rows].sort((a, b) => a.event_date.localeCompare(b.event_date))); fail(e); throw e; }
  }, [events, fail, reloadSummary, restoreEvent]);

  const seed = useCallback(async () => {
    try {
      const result = await requestBackend('/api/seed', { method: 'POST' });
      if (result.seeded) { toast.success('Dados de exemplo carregados.'); await reload(); }
      else toast.info('O clube já possui dados cadastrados.');
    } catch (e) { fail(e); }
  }, [fail, reload]);

  const reloadMembers = useCallback(async () => {
    try { setMembers(await requestBackend('/api/members')); } catch { /* a foto alheia é secundária */ }
  }, []);

  const reloadRsvps = useCallback(async () => {
    try { setRsvps(await requestBackend('/api/rsvp')); } catch { /* presenças são secundárias */ }
  }, []);

  const confirmPresence = useCallback(async (eventId: string) => {
    try {
      const row = await requestBackend(`/api/events/${eventId}/rsvp`, jsonInit('POST', { status: 'confirmado' })) as EventRsvp;
      setRsvps(prev => [...prev.filter(r => !(r.event_id === eventId && r.member_id === row.member_id)), row]);
      toast.success('Presença confirmada.');
    } catch (e) { fail(e); throw e; }
  }, [fail]);

  const cancelPresence = useCallback(async (eventId: string, justificativa?: string) => {
    try {
      const row = await requestBackend(`/api/events/${eventId}/rsvp`, jsonInit('POST', { status: 'ausente', justificativa })) as EventRsvp;
      setRsvps(prev => [...prev.filter(r => !(r.event_id === eventId && r.member_id === row.member_id)), row]);
    } catch (e) { fail(e); throw e; }
  }, [fail]);

  const reloadAttendance = useCallback(async () => {
    try { setAttendance(await requestBackend('/api/attendance')); } catch { /* presença própria é secundária */ }
  }, []);

  const markMeetingPresence = useCallback(async (meetingId: string, status: 'presente' | 'ausente', justificativa?: string) => {
    try {
      const row = await requestBackend(`/api/meetings/${meetingId}/attendance/self`, jsonInit('POST', { status, justificativa })) as Attendance;
      setAttendance(prev => [...prev.filter(a => a.meeting_id !== meetingId), row]);
      return row;
    } catch (e) { fail(e); throw e; }
  }, [fail]);

  const confirmMeetingPresence = useCallback(async (meetingId: string) => {
    const row = await markMeetingPresence(meetingId, 'presente');
    toast.success('Presença confirmada.');
    return row;
  }, [markMeetingPresence]);

  const cancelMeetingPresence = useCallback(async (meetingId: string, justificativa: string) => {
    const row = await markMeetingPresence(meetingId, 'ausente', justificativa);
    toast.success('Ausência registrada com o motivo.');
    return row;
  }, [markMeetingPresence]);

  const setMemberRsvp = useCallback(async (eventId: string, memberId: string, status: 'confirmado' | 'ausente' | 'remover') => {
    try {
      const res = await requestBackend(`/api/events/${eventId}/rsvp`, jsonInit('PUT', { member_id: memberId, status }));
      if (res.removed) setRsvps(prev => prev.filter(r => !(r.event_id === eventId && r.member_id === memberId)));
      else setRsvps(prev => [...prev.filter(r => !(r.event_id === eventId && r.member_id === memberId)), res as EventRsvp]);
    } catch (e) { fail(e); throw e; }
  }, [fail]);

  const justifyRsvp = useCallback(async (eventId: string, justificativa: string) => {
    try {
      const row = await requestBackend(`/api/events/${eventId}/rsvp/justificativa`, jsonInit('POST', { justificativa })) as EventRsvp;
      setRsvps(prev => [...prev.filter(r => !(r.event_id === eventId && r.member_id === row.member_id)), row]);
      toast.success(row.justificativa_tardia ? 'Justificativa registrada como tardia.' : 'Justificativa registrada.');
      return row;
    } catch (e) { fail(e); throw e; }
  }, [fail]);

  const conferRsvp = useCallback(async (eventId: string, memberId: string, presenca: PresencaReal | 'limpar') => {
    try {
      const row = await requestBackend(`/api/events/${eventId}/rsvp/conferir`, jsonInit('POST', { member_id: memberId, presenca_real: presenca })) as EventRsvp;
      setRsvps(prev => [...prev.filter(r => !(r.event_id === eventId && r.member_id === memberId)), row]);
    } catch (e) { fail(e); throw e; }
  }, [fail]);

  const setMensalidade = useCallback(async (memberId: string, competencia: string, status: MensalidadeStatus, observacao?: string | null) => {
    const key = `${memberId}:${competencia}`;
    const without = (list: Mensalidade[]) => list.filter(m => `${m.member_id}:${m.competencia}` !== key);
    const snapshot = mensalidades;
    const clear = status === 'pendente' && !observacao;
    setMensalidades(prev => clear ? without(prev) : [...without(prev), { id: 'temp', member_id: memberId, competencia, status, observacao: observacao ?? null }]);
    try {
      const res = await requestBackend('/api/mensalidade', jsonInit('PUT', { member_id: memberId, competencia, status, observacao: observacao ?? null }));
      setMensalidades(prev => res.removed || clear ? without(prev) : [...without(prev), res as Mensalidade]);
    } catch (e) { setMensalidades(snapshot); fail(e); throw e; }
  }, [mensalidades, fail]);

  const mergeConta = useCallback((row: Conta) => {
    setContas(prev => [...prev.filter(c => `${c.categoria}:${c.competencia}` !== `${row.categoria}:${row.competencia}`), row]);
  }, []);

  const setConta = useCallback(async (input: ContaInput) => {
    const key = `${input.categoria}:${input.competencia}`;
    const without = (list: Conta[]) => list.filter(c => `${c.categoria}:${c.competencia}` !== key);
    const snapshot = contas;
    const previous = snapshot.find(c => `${c.categoria}:${c.competencia}` === key);
    const empty = input.status === 'pendente' && (input.valor_cents ?? null) === null && !input.vencimento && !input.observacao && !previous?.has_comprovante;
    const temp: Conta = { categoria: input.categoria, competencia: input.competencia, valor_cents: input.valor_cents ?? null, vencimento: input.vencimento ?? null, status: input.status, observacao: input.observacao ?? null, id: previous?.id ?? 'temp', has_comprovante: previous?.has_comprovante, comprovante_version: previous?.comprovante_version };
    setContas(prev => empty ? without(prev) : [...without(prev), temp]);
    try {
      const res = await requestBackend('/api/contas', jsonInit('PUT', input)) as Conta & { removed?: boolean };
      setContas(prev => res.removed || empty ? without(prev) : [...without(prev), res]);
      return res.removed || empty ? null : res;
    } catch (e) { setContas(snapshot); fail(e); throw e; }
  }, [contas, fail]);

  // O comprovante é endereçado por conta+competência, então a linha pode nascer do próprio arquivo.
  const attachComprovante = useCallback(async (categoria: string, competencia: string, file: File) => {
    const slug = CONTAS_SLUG[categoria];
    if (!slug) return;
    try {
      // Mesma compressão usada pela IA de panfletos: a foto do recibo precisa caber no limite de leitura.
      const blob = file.type === 'application/pdf' ? file : await compressImage(file);
      const intent = await requestBackend(`/api/contas/${slug}/${competencia}/comprovante`, { method: 'POST' });
      await uploadToSigned(signedPath(intent), blob);
      mergeConta(await requestBackend(`/api/contas/${slug}/${competencia}/comprovante/confirm`, { method: 'POST' }));
      toast.success('Comprovante anexado.');
    } catch (e) { fail(e); void reloadContas(); throw e; }
  }, [fail, mergeConta, reloadContas]);

  // A leitura do comprovante é uma requisição longa (a IA responde em até 50 s no servidor).
  const lerComprovante = useCallback(async (categoria: string, competencia: string, anexo?: Blob) => {
    const slug = CONTAS_SLUG[categoria];
    if (!slug) return null;
    try {
      // O arquivo em mãos evita baixar o anexo outra vez; sem ele, a prévia só é gerada para PDF.
      const fonte = anexo ?? await fetchBlob(backendUrl(`/api/contas/${slug}/${competencia}/comprovante`));
      if (fonte.type === 'application/pdf') await subirPreviaLeitura(slug, competencia, fonte);
      const res = await requestBackend(`/api/contas/${slug}/${competencia}/comprovante/parse`,
        { method: 'POST', signal: AbortSignal.timeout(70_000) }) as { conta?: Conta; leitura?: ContaLeitura; status?: string };
      if (!res.leitura) { toast('A IA não respondeu a tempo. Tente ler de novo.'); return null; }
      if (res.conta) mergeConta(res.conta);
      return res.leitura;
    } catch (e) { fail(e); void reloadContas(); throw e; }
  }, [fail, mergeConta, reloadContas]);

  const removeComprovante = useCallback(async (categoria: string, competencia: string) => {
    const slug = CONTAS_SLUG[categoria];
    if (!slug) return;
    try {
      mergeConta(await requestBackend(`/api/contas/${slug}/${competencia}/comprovante`, { method: 'DELETE' }));
      toast('Comprovante removido.');
    } catch (e) { fail(e); throw e; }
  }, [fail, mergeConta]);

  // Notas avulsas do mês: o id nasce no aparelho, então a linha aparece antes da resposta do servidor.
  const mergeNota = useCallback((row: ContaNota) => {
    setNotas(prev => prev.map(n => (n.id === row.id ? row : n)));
  }, []);

  const addNota = useCallback(async (input: Omit<ContaNotaInput, 'id'>) => {
    try {
      const res = await requestBackend('/api/contas/notas', jsonInit('POST', { id: uid(), ...input })) as ContaNota;
      setNotas(prev => [...prev, res]);
      return res;
    } catch (e) { fail(e); throw e; }
  }, [fail]);

  const patchNota = useCallback(async (id: string, patch: Partial<Omit<ContaNotaInput, 'id' | 'competencia'>>) => {
    try { mergeNota(await requestBackend(`/api/contas/notas/${id}`, jsonInit('PATCH', patch)) as ContaNota); }
    catch (e) { fail(e); throw e; }
  }, [fail, mergeNota]);

  const removeNota = useCallback(async (id: string) => {
    const snapshot = notas;
    setNotas(prev => prev.filter(n => n.id !== id));
    try { await requestBackend(`/api/contas/notas/${id}`, { method: 'DELETE' }); }
    catch (e) { setNotas(snapshot); fail(e); throw e; }
  }, [notas, fail]);

  const anexarNota = useCallback(async (id: string, file: File) => {
    try {
      const blob = file.type === 'application/pdf' ? file : await compressImage(file);
      const intent = await requestBackend(`/api/contas/notas/${id}/arquivo`, { method: 'POST' });
      await uploadToSigned(signedPath(intent), blob);
      mergeNota(await requestBackend(`/api/contas/notas/${id}/arquivo/confirm`, { method: 'POST' }) as ContaNota);
      toast.success('Nota anexada.');
    } catch (e) { fail(e); void reloadContas(); throw e; }
  }, [fail, mergeNota, reloadContas]);

  // Igual ao comprovante das contas fixas: PDF vira imagem no aparelho antes de a nuvem ler.
  const lerNota = useCallback(async (id: string, anexo?: Blob) => {
    try {
      const fonte = anexo ?? await fetchBlob(backendUrl(`/api/contas/notas/${id}/arquivo`));
      if (fonte.type === 'application/pdf') await subirPreviaNota(id, fonte);
      const res = await requestBackend(`/api/contas/notas/${id}/arquivo/parse`,
        { method: 'POST', signal: AbortSignal.timeout(70_000) }) as { nota?: ContaNota; leitura?: ContaLeitura };
      if (!res.leitura) { toast('A IA não respondeu a tempo. Tente ler de novo.'); return null; }
      if (res.nota) mergeNota(res.nota);
      return res.leitura;
    } catch (e) { fail(e); void reloadContas(); throw e; }
  }, [fail, mergeNota, reloadContas]);

  const removerAnexoNota = useCallback(async (id: string) => {
    try {
      mergeNota(await requestBackend(`/api/contas/notas/${id}/arquivo`, { method: 'DELETE' }) as ContaNota);
      toast('Anexo removido.');
    } catch (e) { fail(e); throw e; }
  }, [fail, mergeNota]);

  const ordenarEstoque = (list: EstoqueItem[]) => [...list].sort((a, b) => a.produto.localeCompare(b.produto, 'pt-BR'));

  // Repor um item removido cria novo registro: o id antigo já foi descartado pelo servidor.
  const restoreEstoqueItem = useCallback(async (row: EstoqueItem) => {
    const id = uid();
    const res = await requestBackend('/api/estoque', jsonInit('POST', { id, produto: row.produto, quantidade: row.quantidade }));
    setEstoque(prev => ordenarEstoque([...prev, res as EstoqueItem]));
  }, []);

  const saveEstoqueItem = useCallback(async (item: EstoqueItem) => {
    const produto = item.produto.trim();
    const criando = !item.id;
    const id = item.id ?? uid();
    const snapshot = estoque;
    const body = { id, produto, quantidade: item.quantidade };
    const temp: EstoqueItem = { id, produto, quantidade: item.quantidade, updated_at: new Date().toISOString() };
    setEstoque(prev => ordenarEstoque(criando ? [...prev, temp] : prev.map(e => (e.id ?? '') === id ? { ...e, ...temp } : e)));
    try {
      const res = await requestBackend(criando ? '/api/estoque' : `/api/estoque/${id}`, jsonInit(criando ? 'POST' : 'PATCH', body)) as EstoqueItem & { duplicate?: boolean };
      // Produto homônimo já cadastrado: a linha volta como estava e a pessoa ajusta a quantidade nela.
      if (res.duplicate) { setEstoque(snapshot); toast(`“${produto}” já está no estoque. Ajuste a quantidade na linha existente.`); return null; }
      setEstoque(prev => ordenarEstoque([...prev.filter(e => (e.id ?? '') !== id), res]));
      return res;
    } catch (e) { setEstoque(snapshot); fail(e); throw e; }
  }, [estoque, fail]);

  const deleteEstoqueItem = useCallback(async (id: string) => {
    const row = estoque.find(e => e.id === id);
    setEstoque(prev => prev.filter(e => (e.id ?? '') !== id));
    try {
      await requestBackend(`/api/estoque/${id}`, { method: 'DELETE' });
      if (row) toast('Item removido do estoque.', { action: { label: 'Desfazer', onClick: () => { void restoreEstoqueItem(row).catch(fail); } } });
    } catch (e) { if (row) setEstoque(prev => ordenarEstoque([...prev, row])); fail(e); throw e; }
  }, [estoque, fail, restoreEstoqueItem]);

  // ---- Caderno de fiados do bar ----
  // Depois de cada escrita o resumo inteiro é recarregado: quem calcula o desconto é o servidor (o prazo é a
  // Reunião Ordinária da competência), e uma linha a mais muda total, devido e saldo do mês de uma vez.
  const reloadFiado = useCallback(async (competencia?: string) => {
    try { setFiado(await requestBackend(`/api/fiado${competencia ? `?competencia=${competencia}` : ''}`) as FiadoResumo); }
    catch { setFiado(null); }
  }, []);

  const addLancamento = useCallback(async (input: FiadoLancamentoInput) => {
    try {
      await requestBackend('/api/fiado', jsonInit('POST', { id: uid(), ...input }));
      await reloadFiado(input.competencia);
      toast.success('Fiado lançado.');
    } catch (e) { fail(e); throw e; }
  }, [fail, reloadFiado]);

  const patchLancamento = useCallback(async (id: string, patch: FiadoLancamentoPatch, competencia: string) => {
    try {
      await requestBackend(`/api/fiado/${id}`, jsonInit('PATCH', patch));
      await reloadFiado(patch.competencia ?? competencia);
    } catch (e) { fail(e); throw e; }
  }, [fail, reloadFiado]);

  const removeLancamento = useCallback(async (id: string, competencia: string) => {
    try {
      await requestBackend(`/api/fiado/${id}`, { method: 'DELETE' });
      await reloadFiado(competencia);
      toast('Lançamento removido.');
    } catch (e) { fail(e); throw e; }
  }, [fail, reloadFiado]);

  const setAcerto = useCallback(async (input: FiadoAcertoInput) => {
    try {
      const row = await requestBackend('/api/fiado/acerto', jsonInit('PUT', { id: uid(), ...input })) as { desconto_cents?: number };
      await reloadFiado(input.competencia);
      toast.success(row?.desconto_cents ? `Conta acertada: ${FIADO_DESCONTO_PCT}% de desconto.` : 'Conta acertada sem desconto.');
    } catch (e) { fail(e); throw e; }
  }, [fail, reloadFiado]);

  const desfazerAcerto = useCallback(async (member_id: string, competencia: string) => {
    try {
      await requestBackend('/api/fiado/acerto', jsonInit('PUT', { member_id, competencia }));
      await reloadFiado(competencia);
      toast('Acerto desfeito: o mês voltou a aberto.');
    } catch (e) { fail(e); throw e; }
  }, [fail, reloadFiado]);

  const value = useMemo<ClubValue>(() => ({
    local, authState, me, canEdit, canAgenda, canFlyer, canMensalidade, canContas, canEstoque, canChamada, invite, clearInvite, appUpdate, appUpdatePhase, applyAppUpdate, login, bootstrap, acceptInvite, logout, refreshMe, updateMe,
    members, meetings, events, rsvps, attendance, mensalidades, contas, notas, estoque, fiado, ranking, reloadRanking, summary, loading, error,
    reload, reloadSummary, reloadMembers, reloadRsvps, reloadAttendance, confirmPresence, cancelPresence, justifyRsvp, conferRsvp, confirmMeetingPresence, cancelMeetingPresence, setMemberRsvp, reloadMensalidades, setMensalidade,
    reloadContas, setConta, attachComprovante, lerComprovante, removeComprovante,
    addNota, patchNota, removeNota, anexarNota, lerNota, removerAnexoNota,
    reloadEstoque, saveEstoqueItem, deleteEstoqueItem,
    reloadFiado, addLancamento, patchLancamento, removeLancamento, setAcerto, desfazerAcerto,
    createMember, updateMember, deleteMember, bulkDeleteMembers, bulkActiveMembers,
    createMeeting, updateMeeting, deleteMeeting, startMeeting, endMeeting, getMeetingDetail,
    createEvent, updateEvent, deleteEvent, bulkDeleteEvents, seed,
  }), [local, authState, me, canEdit, canAgenda, canFlyer, canMensalidade, canContas, canEstoque, canChamada, invite, clearInvite, appUpdate, appUpdatePhase, applyAppUpdate, login, bootstrap, acceptInvite, logout, refreshMe, updateMe, members, meetings, events, rsvps, attendance, mensalidades, contas, notas, estoque, fiado, ranking, reloadRanking, summary, loading, error, reload, reloadSummary, reloadRsvps, reloadAttendance, confirmPresence, cancelPresence, justifyRsvp, conferRsvp, confirmMeetingPresence, cancelMeetingPresence, setMemberRsvp, reloadMensalidades, setMensalidade, reloadContas, setConta, attachComprovante, lerComprovante, removeComprovante, addNota, patchNota, removeNota, anexarNota, lerNota, removerAnexoNota, reloadEstoque, saveEstoqueItem, deleteEstoqueItem, reloadFiado, addLancamento, patchLancamento, removeLancamento, setAcerto, desfazerAcerto, createMember, updateMember, deleteMember, bulkDeleteMembers, bulkActiveMembers, createMeeting, updateMeeting, deleteMeeting, startMeeting, endMeeting, getMeetingDetail, createEvent, updateEvent, deleteEvent, bulkDeleteEvents, seed]);

  return <ClubContext.Provider value={value}>{children}</ClubContext.Provider>;
}

export function useClub(): ClubValue {
  const ctx = useContext(ClubContext);
  if (!ctx) throw new Error('useClub precisa estar dentro de ClubProvider');
  return ctx;
}