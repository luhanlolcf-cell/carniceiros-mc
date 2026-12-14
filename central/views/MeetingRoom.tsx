import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import { ArrowLeft, ArrowUp, ArrowDown, Play, Square, Plus, GripVertical, Trash2, FileText, Download, Save, Users, ClipboardList, Clock, MapPin, Wand2, ChevronRight, Check, Gavel, Copy, MessageCircle } from 'lucide-react';
import { toast } from 'sonner';
import { useClub } from '@/store';
import { jsonInit, message, requestBackend } from '@/api';
import { ATTENDANCE_STATUS, PAUTA_STATUS, type AtaTopico, type Attendance, type AttendanceStatus, type Meeting, type MeetingDetail, type PautaItem, type PautaStatus } from '@/types';
import { ATTENDANCE_META, MEETING_STATUS_META, PAUTA_STATUS_META, durationLabel, fmtDateTime, kindHue, memberLabel } from '@/lib/format';
import { entregarArquivo } from '@/lib/arquivo';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { cn } from '@/lib/utils';
import { Avatar, EmptyState, KindTag, Pill, Spinner } from '@/components/common';
import { PresenceReasonDialog } from '@/components/PresenceReasonDialog';

const uid = () => crypto.randomUUID();

// A ata já abre montada: cada tópico é uma caixa de texto com a lista numerada de assuntos pronta para preencher.
const esqueletoTopico = () => '1. \n2. \n3. \n4. \n5. ';
const novoTopico = (): AtaTopico => ({ titulo: '', texto: esqueletoTopico() });
const topicosPadrao = (): AtaTopico[] => [novoTopico(), novoTopico(), novoTopico()];

// A linha é o alvo de toque inteiro: com o título sozinho numa faixa de 20px o toque erra no celular,
// e o bloco de controle precisa de uma linha própria para não deixar espaço morto à esquerda.
function PautaRow({ item, index, total, canEdit, destacada, onEdit, onSave, onDelete, onMove, dragProps }: {
  item: PautaItem; index: number; total: number; canEdit: boolean; destacada: boolean; onEdit: () => void;
  onSave: (patch: Partial<PautaItem>) => void; onDelete: () => void; onMove: (dir: -1 | 1) => void;
  dragProps: { draggable: boolean; onDragStart: () => void; onDragOver: (e: DragEvent) => void; onDrop: () => void; dragging: boolean };
}) {
  const meta = PAUTA_STATUS_META[item.status];
  const { dragging, ...handlers } = dragProps;

  return (
    <div {...handlers} className={cn('panel overflow-hidden transition-colors', dragging && 'opacity-40', destacada && 'border-amber/50')}>
      <button onClick={onEdit} aria-label={`Editar item ${index + 1}: ${item.title}`} className="flex min-h-[52px] w-full items-center gap-2.5 px-3 py-2.5 text-left transition-colors hover:bg-muted/40">
        {canEdit && <span className="hidden shrink-0 cursor-grab text-muted-foreground active:cursor-grabbing sm:inline-flex" title="Arraste para reordenar"><GripVertical className="size-4" /></span>}
        <span className="grid size-6 shrink-0 place-items-center rounded-md bg-muted font-display text-sm text-amber">{index + 1}</span>
        <span className="min-w-0 flex-1">
          <span className="block text-[15px] leading-snug font-semibold text-bone [overflow-wrap:anywhere] sm:text-sm">{item.title}</span>
          {item.decision && <span className="mt-0.5 block text-xs text-muted-foreground [overflow-wrap:anywhere]">Decisão: {item.decision}</span>}
        </span>
        <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
      </button>
      <div className="flex items-center gap-2 border-t border-border/60 bg-muted/25 px-3 py-1.5">
        {canEdit ? (
          <Select value={item.status} onValueChange={v => onSave({ status: v as PautaStatus })}>
            <SelectTrigger size="sm" className="gap-1.5 px-2.5" style={{ color: meta.hue }} aria-label={`Situação do item ${index + 1}`}><SelectValue /></SelectTrigger>
            <SelectContent>{PAUTA_STATUS.map(s => <SelectItem key={s} value={s}>{PAUTA_STATUS_META[s].label}</SelectItem>)}</SelectContent>
          </Select>
        ) : <Pill hue={meta.hue}>{meta.label}</Pill>}
        <span className="ml-auto flex shrink-0 items-center gap-1">
          {canEdit && <Button variant="outline" size="icon-sm" className="sm:hidden" aria-label="Mover para cima" disabled={index === 0} onClick={() => onMove(-1)}><ArrowUp /></Button>}
          {canEdit && <Button variant="outline" size="icon-sm" className="sm:hidden" aria-label="Mover para baixo" disabled={index === total - 1} onClick={() => onMove(1)}><ArrowDown /></Button>}
          {canEdit && <Button variant="ghost" size="icon-sm" aria-label="Excluir item" className="text-danger hover:text-danger" onClick={onDelete}><Trash2 /></Button>}
        </span>
      </div>
    </div>
  );
}

function PautaItemDialog({ item, index, canEdit, onClose, onSave, onDelete }: {
  item: PautaItem | null; index: number; canEdit: boolean; onClose: () => void;
  onSave: (patch: Partial<PautaItem>) => void; onDelete: () => void;
}) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [discussion, setDiscussion] = useState('');
  const [decision, setDecision] = useState('');
  useEffect(() => {
    if (item) { setTitle(item.title); setDescription(item.description ?? ''); setDiscussion(item.discussion ?? ''); setDecision(item.decision ?? ''); }
  }, [item]);
  const dirty = !!item && (title !== item.title || description !== (item.description ?? '') || discussion !== (item.discussion ?? '') || decision !== (item.decision ?? ''));
  const submit = () => {
    if (!item) return;
    onSave({ title: title.trim() || item.title, description: description.trim() || null, discussion: discussion.trim() || null, decision: decision.trim() || null });
    onClose();
  };

  return (
    <Dialog open={!!item} onOpenChange={v => { if (!v) onClose(); }}>
      <DialogContent className="gap-3 p-4 sm:gap-4 sm:p-6 [&_[data-slot=dialog-close]]:grid [&_[data-slot=dialog-close]]:size-9 [&_[data-slot=dialog-close]]:place-items-center">
        <DialogHeader>
          <DialogTitle className="font-display text-xl">Item {index + 1} da pauta</DialogTitle>
          <DialogDescription>{canEdit ? 'Registro do debate e do que ficou decidido.' : 'Só a diretoria edita os itens da pauta.'}</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block min-w-0"><span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-muted-foreground">Título</span><Input value={title} onChange={e => setTitle(e.target.value)} disabled={!canEdit} /></label>
          <label className="block min-w-0"><span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-muted-foreground">Situação</span>
            {canEdit ? (
              <Select value={item?.status} onValueChange={v => item && onSave({ status: v as PautaStatus })}>
                <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>{PAUTA_STATUS.map(s => <SelectItem key={s} value={s}>{PAUTA_STATUS_META[s].label}</SelectItem>)}</SelectContent>
              </Select>
            ) : <span className="flex h-9 items-center"><Pill hue={item ? PAUTA_STATUS_META[item.status].hue : 'var(--muted-foreground)'}>{item ? PAUTA_STATUS_META[item.status].label : ''}</Pill></span>}
          </label>
          <label className="block min-w-0 sm:col-span-2"><span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-muted-foreground">Descrição</span><Input value={description} onChange={e => setDescription(e.target.value)} placeholder="Detalhe do item" disabled={!canEdit} /></label>
          <label className="block min-w-0"><span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-muted-foreground">Discussão</span><Textarea rows={3} value={discussion} onChange={e => setDiscussion(e.target.value)} placeholder="Registro do debate…" disabled={!canEdit} /></label>
          <label className="block min-w-0"><span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-muted-foreground">Decisão / encaminhamento</span><Textarea rows={3} value={decision} onChange={e => setDecision(e.target.value)} placeholder="O que ficou decidido…" disabled={!canEdit} /></label>
        </div>
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center">
          {canEdit && <Button variant="outline" className="w-full text-danger hover:text-danger sm:w-auto" onClick={() => { onDelete(); onClose(); }}><Trash2 className="size-4" /> Excluir item</Button>}
          <Button variant="ghost" className="w-full sm:ml-auto sm:w-auto" onClick={onClose}>Fechar</Button>
          {canEdit && <Button className="w-full sm:w-auto" disabled={!dirty} onClick={submit}><Save className="size-4" /> Salvar item</Button>}
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function MeetingRoom({ id, onBack }: { id: string; onBack: () => void }) {
  const { members, startMeeting, endMeeting, updateMeeting, getMeetingDetail, canEdit, me, confirmMeetingPresence, cancelMeetingPresence } = useClub();
  const [detail, setDetail] = useState<MeetingDetail | null>(null);
  const [meeting, setMeeting] = useState<Meeting | null>(null);
  const [pauta, setPauta] = useState<PautaItem[]>([]);
  const [attendance, setAttendance] = useState<Attendance[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState('pauta');
  const [newItem, setNewItem] = useState('');
  const [adding, setAdding] = useState(false);
  const [abertura, setAbertura] = useState('');
  const [encerramento, setEncerramento] = useState('');
  const [topicos, setTopicos] = useState<AtaTopico[]>([]);
  const [savingAta, setSavingAta] = useState(false);
  const [sendingAta, setSendingAta] = useState(false);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [editar, setEditar] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const [selfBusy, setSelfBusy] = useState(false);
  const [selfReason, setSelfReason] = useState(false);
  const epoch = useRef(0);

  const load = useCallback(async () => {
    const guard = ++epoch.current;
    setLoading(true); setError(null);
    try {
      const d = await getMeetingDetail(id);
      if (guard !== epoch.current) return;
      setDetail(d); setMeeting(d.meeting); setPauta(d.pauta); setAttendance(d.attendance);
      setAbertura(d.meeting.ata_abertura ?? ''); setEncerramento(d.meeting.ata_encerramento ?? '');
      const salvos = d.meeting.ata_topicos;
      setTopicos(salvos && salvos.length ? salvos : (canEdit ? topicosPadrao() : []));
    } catch (e) { if (guard === epoch.current) setError(message(e)); }
    finally { if (guard === epoch.current) setLoading(false); }
  }, [id, getMeetingDetail, canEdit]);

  useEffect(() => { void load(); }, [load]);

  const live = meeting?.status === 'em_andamento';
  useEffect(() => {
    if (!live) return;
    const t = setInterval(() => setTick(x => x + 1), 1000);
    return () => clearInterval(t);
  }, [live]);

  const roster = useMemo(() => members.filter(m => m.active), [members]);
  const attByMember = useMemo(() => { const map: Record<string, AttendanceStatus> = {}; for (const a of attendance) map[a.member_id] = a.status; return map; }, [attendance]);
  // O motivo é escrito só pelo próprio membro; a sala apenas expõe o que foi gravado.
  const attReason = useMemo(() => { const map: Record<string, string> = {}; for (const a of attendance) { const t = a.justificativa?.trim(); if (t) map[a.member_id] = t; } return map; }, [attendance]);
  const counts = useMemo(() => {
    const c: Record<AttendanceStatus, number> = { presente: 0, ausente: 0, justificado: 0, pendente: 0 };
    for (const m of roster) c[attByMember[m.id] || 'pendente']++;
    return c;
  }, [roster, attByMember]);

  // Presença própria só faz sentido para quem é um membro ativo do clube.
  const selfStatus: AttendanceStatus | null = me?.member_id && roster.some(m => m.id === me.member_id)
    ? attByMember[me.member_id] ?? 'pendente' : null;

  const doStart = async () => { try { await startMeeting(id); await load(); } catch { /* toast */ } };
  const doEnd = async () => { try { await endMeeting(id); await load(); } catch { /* toast */ } };

  const addItem = async () => {
    if (!newItem.trim()) return;
    setAdding(true);
    const temp: PautaItem = { id: uid(), meeting_id: id, sort_order: pauta.length, title: newItem.trim(), description: null, status: 'pendente', discussion: null, decision: null };
    setPauta(p => [...p, temp]); setNewItem('');
    try {
      const row = await requestBackend(`/api/meetings/${id}/pauta`, jsonInit('POST', { id: temp.id, title: temp.title }));
      setPauta(p => p.map(x => x.id === temp.id ? row : x));
    } catch (e) { setPauta(p => p.filter(x => x.id !== temp.id)); toast.error(message(e)); }
    finally { setAdding(false); }
  };

  const saveItem = async (itemId: string, patch: Partial<PautaItem>) => {
    setPauta(p => p.map(x => x.id === itemId ? { ...x, ...patch } : x));
    try { await requestBackend(`/api/pauta/${itemId}`, jsonInit('PATCH', patch)); }
    catch (e) { toast.error(message(e)); void load(); }
  };

  const deleteItem = async (itemId: string) => {
    const snapshot = pauta;
    setPauta(p => p.filter(x => x.id !== itemId));
    try { await requestBackend(`/api/pauta/${itemId}`, { method: 'DELETE' }); }
    catch (e) { setPauta(snapshot); toast.error(message(e)); }
  };

  const reorder = async (from: number, to: number) => {
    if (from === to || to < 0 || to >= pauta.length) return;
    const next = [...pauta]; const [moved] = next.splice(from, 1); next.splice(to, 0, moved);
    const ordered = next.map((x, i) => ({ ...x, sort_order: i }));
    setPauta(ordered);
    try { await requestBackend(`/api/meetings/${id}/pauta/reorder`, jsonInit('POST', { order: ordered.map(x => x.id) })); }
    catch (e) { toast.error(message(e)); void load(); }
  };

  const markAttendance = async (memberId: string, status: AttendanceStatus) => {
    const prev = attendance;
    const existing = attendance.find(a => a.member_id === memberId);
    setAttendance(a => existing ? a.map(x => x.member_id === memberId ? { ...x, status } : x) : [...a, { id: uid(), meeting_id: id, member_id: memberId, status }]);
    try {
      const row = await requestBackend(`/api/meetings/${id}/attendance`, jsonInit('POST', { member_id: memberId, status }));
      setAttendance(a => a.map(x => x.member_id === memberId ? row : x));
    } catch (e) { setAttendance(prev); toast.error(message(e)); }
  };

  const markAll = async (status: AttendanceStatus) => {
    try {
      const all = await requestBackend(`/api/meetings/${id}/attendance/bulk`, jsonInit('POST', { status }));
      setAttendance(all);
      toast.success(status === 'presente' ? 'Todos marcados como presentes.' : 'Chamada atualizada.');
    } catch (e) { toast.error(message(e)); }
  };

  // A própria presença usa a rota self: membro comum não passa do guard de edição da chamada.
  const markSelf = async (status: 'presente' | 'ausente', justificativa?: string) => {
    if (!me?.member_id) return;
    const memberId = me.member_id;
    const prev = attendance;
    const existing = attendance.find(a => a.member_id === memberId);
    setAttendance(a => existing ? a.map(x => x.member_id === memberId ? { ...x, status, justificativa: justificativa ?? null } : x) : [...a, { id: uid(), meeting_id: id, member_id: memberId, status, justificativa: justificativa ?? null }]);
    setSelfBusy(true);
    try {
      const row = await (status === 'presente' ? confirmMeetingPresence(id) : cancelMeetingPresence(id, justificativa ?? ''));
      setAttendance(a => a.map(x => x.member_id === memberId ? { ...x, ...(row as Attendance) } : x));
    } catch { setAttendance(prev); /* o store já exibe o erro */ }
    finally { setSelfBusy(false); }
  };

  const addTopico = () => setTopicos(t => [...t, novoTopico()]);
  const updateTopico = (i: number, patch: Partial<AtaTopico>) => setTopicos(t => t.map((x, k) => k === i ? { ...x, ...patch } : x));
  const removeTopico = (i: number) => setTopicos(t => t.filter((_, k) => k !== i));
  const moveTopico = (i: number, dir: -1 | 1) => setTopicos(t => {
    const j = i + dir; if (j < 0 || j >= t.length) return t;
    const next = [...t]; const [m] = next.splice(i, 1); next.splice(j, 0, m); return next;
  });

  const saveAta = async ({ silent = false }: { silent?: boolean } = {}) => {
    if (!meeting) return false;
    setSavingAta(true);
    try {
      const updated = await updateMeeting(id, { ata_abertura: abertura.trim() || null, ata_encerramento: encerramento.trim() || null, ata_topicos: topicos }, meeting.version);
      setMeeting(updated);
      if (!silent) toast.success('Ata salva.');
      return true;
    } catch { /* toast */ return false; }
    finally { setSavingAta(false); }
  };

  const generateSummary = () => {
    const lines: string[] = [];
    lines.push(`Reunião: ${meeting?.title ?? ''}`);
    lines.push(`Data: ${meeting ? fmtDateTime(meeting.scheduled_at) : ''}`);
    lines.push(`Presença: ${counts.presente} presente(s), ${counts.ausente} ausente(s), ${counts.justificado} justificado(s), ${counts.pendente} sem registro.`);
    lines.push('');
    lines.push('PAUTA E DELIBERAÇÕES:');
    pauta.forEach((p, i) => {
      lines.push(`${i + 1}. ${p.title} [${PAUTA_STATUS_META[p.status].label}]`);
      if (p.decision) lines.push(`   Decisão: ${p.decision}`);
    });
    const text = lines.join('\n');
    setEncerramento(prev => prev ? `${prev}\n\n${text}` : text);
    toast.success('Resumo gerado no encerramento.');
  };

  // Texto único da ata: usado tanto pelo Exportar .txt quanto pelo Copiar resumo.
  const buildAtaText = () => {
    const lines: string[] = [];
    lines.push('CARNICEIROS MOTO CLUBE');
    lines.push(`ATA — ${meeting?.title ?? ''}`);
    lines.push(`Tipo: ${meeting?.kind ?? ''} | Data: ${meeting ? fmtDateTime(meeting.scheduled_at) : ''}${meeting?.location ? ` | Local: ${meeting.location}` : ''}`);
    lines.push('');
    lines.push('ABERTURA:'); lines.push(abertura || '(não registrada)'); lines.push('');
    lines.push('CHAMADA DE PRESENÇA:');
    roster.forEach(m => lines.push(`- ${m.name}${m.nickname ? ` (${m.nickname})` : ''} — ${ATTENDANCE_META[attByMember[m.id] || 'pendente'].label}${attReason[m.id] ? ` (motivo: ${attReason[m.id]})` : ''}`));
    lines.push(''); lines.push('PAUTA:');
    pauta.forEach((p, i) => {
      lines.push(`${i + 1}. ${p.title} — ${PAUTA_STATUS_META[p.status].label}`);
      if (p.description) lines.push(`   ${p.description}`);
      if (p.discussion) lines.push(`   Discussão: ${p.discussion}`);
      if (p.decision) lines.push(`   Decisão: ${p.decision}`);
    });
    if (topicos.length) {
      lines.push(''); lines.push('TÓPICOS DA ATA:');
      topicos.forEach((t, i) => {
        lines.push(`➤ TÓPICO ${i + 1}${t.titulo ? ` — ${t.titulo}` : ''}`);
        lines.push(t.texto || '(vazio)');
        lines.push('');
      });
    }
    lines.push('ENCERRAMENTO:'); lines.push(encerramento || '(não registrado)');
    return lines.join('\n');
  };

  const copyResumo = async () => {
    try { await navigator.clipboard.writeText(buildAtaText()); toast.success('Resumo copiado para a área de transferência.'); }
    catch { toast.error('Não foi possível copiar aqui. Use “Exportar .txt”.'); }
  };

  const exportAta = async () => {
    if (!meeting) return;
    const blob = new Blob([buildAtaText()], { type: 'text/plain;charset=utf-8' });
    await entregarArquivo(blob, `ata-${meeting.title.replace(/[^\w]+/g, '-').toLowerCase()}.txt`, `ATA — ${meeting.title}`);
  };

  // Salvar antes de enviar: o grupo tem que ler a ata que está na tela, não uma versão perdida no rascunho.
  const sendAtaWhats = async () => {
    setSendingAta(true);
    try {
      if (!await saveAta({ silent: true })) return;
      await requestBackend('/api/whatsapp/ata', jsonInit('POST', { meeting_id: id }));
      toast.success('Ata enviada ao grupo CARNICEIROS MC.');
    } catch (e) {
      toast.error(message(e));
    } finally {
      setSendingAta(false);
    }
  };

  if (loading) return <div className="grid place-items-center py-24 text-muted-foreground"><Spinner className="size-6 text-amber" /></div>;
  if (error || !meeting) return <EmptyState icon={<Gavel className="size-6" />} title="Não foi possível abrir a reunião" hint={error ?? undefined} action={<Button onClick={onBack}><ArrowLeft className="size-4" /> Voltar</Button>} />;

  const meta = MEETING_STATUS_META[meeting.status];
  const elapsed = live && meeting.started_at ? durationLabel(meeting.started_at) : meeting.started_at && meeting.ended_at ? durationLabel(meeting.started_at, meeting.ended_at) : null;
  void tick;

  return (
    <div className="animate-fade-up">
      <button onClick={onBack} className="mb-2 inline-flex min-h-11 items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-amber sm:mb-3 sm:min-h-0"><ArrowLeft className="size-4" /> Todas as reuniões</button>

      <div className={cn('panel ember-border mb-5 p-4 sm:p-5', live && 'border-blood/50')}>
        <div className="flex flex-wrap items-start justify-between gap-3 sm:gap-4">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <KindTag kind={meeting.kind} />
              <Pill hue={meta.hue} pulse={live}>{meta.label}</Pill>
              {elapsed && <span className="inline-flex min-w-0 items-center gap-1 rounded-full border border-border px-2.5 py-0.5 text-xs text-muted-foreground"><Clock className="size-3 shrink-0" /> <span className="truncate">{live ? 'Ao vivo · ' : 'Duração · '}{elapsed}</span></span>}
            </div>
            <h1 className="mt-2 font-display text-[26px] leading-tight text-bone [overflow-wrap:anywhere] sm:text-3xl sm:leading-none lg:text-4xl">{meeting.title}</h1>
            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
              <span className="inline-flex items-center gap-1.5"><Clock className="size-4 shrink-0" />{fmtDateTime(meeting.scheduled_at)}</span>
              {meeting.location && <span className="inline-flex min-w-0 items-start gap-1.5"><MapPin className="mt-0.5 size-4 shrink-0" /><span className="break-words">{meeting.location}</span></span>}
            </div>
          </div>
          <div className="flex w-full flex-wrap gap-2 sm:ml-auto sm:w-auto sm:justify-end">
            {canEdit && meeting.status === 'agendada' && <Button onClick={doStart} className="flex-1 bg-acid text-asphalt hover:bg-acid/90 sm:flex-none"><Play className="size-4" /> Iniciar reunião</Button>}
            {canEdit && live && <Button variant="destructive" onClick={doEnd} className="flex-1 sm:flex-none"><Square className="size-4" /> Encerrar</Button>}
            {meeting.status === 'encerrada' && <Button variant="outline" onClick={() => void exportAta()} className="flex-1 sm:flex-none"><Download className="size-4" /> Exportar ATA</Button>}
          </div>
        </div>
      </div>

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className="mb-4 w-full justify-start gap-1 overflow-x-auto sm:w-fit">
          <TabsTrigger value="pauta" className="min-w-0 justify-center px-2 text-[13px] sm:gap-2 sm:text-sm"><ClipboardList className="hidden size-4 sm:block" /> Pauta <span className="rounded-full bg-muted px-1.5 text-xs">{pauta.length}</span></TabsTrigger>
          <TabsTrigger value="chamada" className="min-w-0 justify-center px-2 text-[13px] sm:gap-2 sm:text-sm"><Users className="hidden size-4 sm:block" /> Chamada <span className="whitespace-nowrap rounded-full bg-muted px-1.5 text-xs">{counts.presente}/{roster.length}</span></TabsTrigger>
          <TabsTrigger value="ata" className="min-w-0 justify-center px-2 text-[13px] sm:gap-2 sm:text-sm"><FileText className="hidden size-4 sm:block" /> Ata</TabsTrigger>
        </TabsList>

        <TabsContent value="pauta">
          {canEdit && (
            <div className="mb-3 flex gap-2">
              <Input value={newItem} onChange={e => setNewItem(e.target.value)} placeholder="Novo item de pauta…" className="h-11 min-w-0 flex-1 sm:h-9" onKeyDown={e => { if (e.key === 'Enter') void addItem(); }} />
              <Button onClick={() => void addItem()} disabled={adding || !newItem.trim()} className="h-11 shrink-0 sm:h-9">{adding ? <Spinner /> : <Plus className="size-4" />} Adicionar</Button>
            </div>
          )}
          {pauta.length === 0
            ? <EmptyState icon={<ClipboardList className="size-6" />} title="Pauta vazia" hint={canEdit ? 'Adicione os itens que serão discutidos. No celular, use as setas para reordenar.' : 'Nenhum item de pauta registrado.'} />
            : <div className="grid gap-2">
                {pauta.map((item, i) => (
                  <PautaRow key={item.id} item={item} index={i} total={pauta.length} canEdit={canEdit} destacada={editar === item.id} onEdit={() => setEditar(item.id)}
                    onSave={patch => void saveItem(item.id, patch)} onDelete={() => void deleteItem(item.id)} onMove={dir => void reorder(i, i + dir)}
                    dragProps={{ draggable: canEdit, dragging: dragIndex === i, onDragStart: () => setDragIndex(i), onDragOver: e => e.preventDefault(), onDrop: () => { if (dragIndex !== null) void reorder(dragIndex, i); setDragIndex(null); } }} />
                ))}
              </div>}
          <PautaItemDialog item={pauta.find(p => p.id === editar) ?? null} index={pauta.findIndex(p => p.id === editar)} canEdit={canEdit} onClose={() => setEditar(null)}
            onSave={patch => editar && void saveItem(editar, patch)} onDelete={() => editar && void deleteItem(editar)} />
        </TabsContent>

        <TabsContent value="chamada">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <div className="flex flex-wrap gap-1.5">
              {(['presente', 'ausente', 'justificado', 'pendente'] as AttendanceStatus[]).map(s => (
                <span key={s} className="inline-flex items-center gap-1.5 rounded-full border border-border px-2.5 py-1 text-xs" style={{ color: ATTENDANCE_META[s].hue }}>
                  <span className="size-1.5 rounded-full" style={{ background: ATTENDANCE_META[s].hue }} />{ATTENDANCE_META[s].label}: <strong>{counts[s]}</strong>
                </span>
              ))}
            </div>
            {canEdit && (
              <div className="ml-auto flex w-full gap-2 sm:w-auto">
                <Button variant="outline" size="sm" className="flex-1 sm:flex-none" onClick={() => void markAll('presente')}><Check className="size-4 text-acid" /> Todos presentes</Button>
                <Button variant="ghost" size="sm" className="flex-1 sm:flex-none" onClick={() => void markAll('pendente')}>Limpar</Button>
              </div>
            )}
          </div>
          {selfStatus && (
            <div className="panel mb-3 flex flex-wrap items-center gap-2 p-3">
              <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Minha presença</span>
              <Pill hue={ATTENDANCE_META[selfStatus].hue}>{ATTENDANCE_META[selfStatus].label}</Pill>
              <div className="ml-auto grid w-full grid-cols-2 gap-1.5 sm:w-auto">
                {(['presente', 'ausente'] as const).map(s => {
                  const active = selfStatus === s; const hue = ATTENDANCE_META[s].hue;
                  return (
                    <button key={s} disabled={selfBusy || active} onClick={() => s === 'ausente' ? setSelfReason(true) : void markSelf('presente')}
                      className={cn('min-h-9 rounded-md border px-3 text-xs font-semibold transition-colors disabled:opacity-60', active ? 'border-transparent' : 'border-border text-muted-foreground hover:text-bone')}
                      style={active ? { background: `color-mix(in srgb, ${hue} 20%, transparent)`, color: hue, borderColor: `color-mix(in srgb, ${hue} 50%, transparent)` } : undefined}>
                      {ATTENDANCE_META[s].label}
                    </button>
                  );
                })}
              </div>
              {me?.member_id && attReason[me.member_id] && (
                <p className="w-full text-xs text-muted-foreground">Seu motivo: <span className="text-bone">{attReason[me.member_id]}</span></p>
              )}
            </div>
          )}
          {roster.length === 0
            ? <EmptyState icon={<Users className="size-6" />} title="Sem membros ativos" hint="Cadastre membros na aba Membros para fazer a chamada." />
            : <div className="grid gap-2">
                {roster.map(m => {
                  const status = attByMember[m.id] || 'pendente';
                  return (
                    <div key={m.id} className="panel flex flex-wrap items-center gap-x-3 gap-y-2.5 p-3">
                      <Avatar name={m.nickname || m.name} size={34} hue={ATTENDANCE_META[status].hue} />
                      <div className="min-w-0 flex-1 basis-[8rem]">
                        <div className="truncate text-sm font-semibold text-bone">{m.name}</div>
                        <div className="truncate text-xs text-muted-foreground">{m.nickname ? `“${m.nickname}” · ` : ''}{memberLabel(m)}</div>
                        {attReason[m.id] && <div className="mt-0.5 line-clamp-2 text-[11px] text-muted-foreground">Motivo: <span className="text-bone">{attReason[m.id]}</span></div>}
                      </div>
                      {canEdit ? (
                        <div className="grid w-full shrink-0 grid-cols-3 gap-1.5 sm:ml-auto sm:w-auto">
                          {(['presente', 'ausente', 'justificado'] as AttendanceStatus[]).map(s => {
                            const active = status === s; const hue = ATTENDANCE_META[s].hue;
                            return (
                              <button key={s} onClick={() => void markAttendance(m.id, active ? 'pendente' : s)}
                                className={cn('min-h-9 truncate rounded-md border px-2 text-xs font-semibold transition-colors', active ? 'border-transparent' : 'border-border text-muted-foreground hover:text-bone')}
                                style={active ? { background: `color-mix(in srgb, ${hue} 20%, transparent)`, color: hue, borderColor: `color-mix(in srgb, ${hue} 50%, transparent)` } : undefined}>
                                {ATTENDANCE_META[s].label}
                              </button>
                            );
                          })}
                        </div>
                      ) : <Pill hue={ATTENDANCE_META[status].hue} className="ml-auto shrink-0">{ATTENDANCE_META[status].label}</Pill>}
                    </div>
                  );
                })}
              </div>}
        </TabsContent>

        <TabsContent value="ata">
          <div className="grid gap-4">
            <div className="panel p-4">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                <h3 className="min-w-0 font-display text-lg text-bone">Abertura</h3>
                <span className="min-w-0 text-xs text-muted-foreground">Registro inicial da reunião</span>
              </div>
              <Textarea rows={4} value={abertura} onChange={e => setAbertura(e.target.value)} placeholder="Aos … dias do mês de …, reuniu-se o Carniceiros Moto Clube…" disabled={!canEdit} />
            </div>
            <div className="panel p-4">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
                <h3 className="min-w-0 font-display text-lg text-bone">Tópicos</h3>
                {canEdit && <Button variant="outline" size="sm" className="shrink-0" onClick={addTopico}><Plus className="size-4" /> Adicionar tópico</Button>}
              </div>
              {topicos.length === 0
                ? <p className="text-sm text-muted-foreground">Nenhum tópico registrado.{canEdit ? ' Use “Adicionar tópico” para montar a estrutura.' : ''}</p>
                : <div className="grid gap-3">
                    {topicos.map((t, i) => (
                      <div key={i} className="rounded-lg border border-border bg-muted/20 p-3">
                        <div className="mb-2 flex items-center gap-2">
                          <span className="grid size-6 shrink-0 place-items-center rounded-md bg-muted font-display text-sm text-amber">{i + 1}</span>
                          <Input value={t.titulo} onChange={e => updateTopico(i, { titulo: e.target.value })} placeholder={`Título do tópico ${i + 1}`} disabled={!canEdit} className="h-9 min-w-0 flex-1" />
                          {canEdit && (
                            <span className="flex shrink-0 items-center gap-1">
                              <Button variant="outline" size="icon-sm" aria-label="Mover tópico para cima" disabled={i === 0} onClick={() => moveTopico(i, -1)}><ArrowUp /></Button>
                              <Button variant="outline" size="icon-sm" aria-label="Mover tópico para baixo" disabled={i === topicos.length - 1} onClick={() => moveTopico(i, 1)}><ArrowDown /></Button>
                              <Button variant="ghost" size="icon-sm" aria-label="Excluir tópico" className="text-danger hover:text-danger" onClick={() => removeTopico(i)}><Trash2 /></Button>
                            </span>
                          )}
                        </div>
                        <Textarea rows={6} value={t.texto} onChange={e => updateTopico(i, { texto: e.target.value })} disabled={!canEdit}
                          placeholder={'1. Primeiro assunto\n2. Segundo assunto\n3. …'} className="text-sm leading-relaxed" />
                      </div>
                    ))}
                  </div>}
            </div>
            <div className="panel p-4">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
                <h3 className="min-w-0 font-display text-lg text-bone">Encerramento</h3>
                {canEdit && <Button variant="outline" size="sm" className="shrink-0" onClick={generateSummary}><Wand2 className="size-4 text-amber" /> Gerar resumo</Button>}
              </div>
              <Textarea rows={6} value={encerramento} onChange={e => setEncerramento(e.target.value)} placeholder="Nada mais havendo a tratar… Use “Gerar resumo” para compilar pauta e presença." disabled={!canEdit} />
            </div>
            <div className="flex flex-wrap gap-2 sm:justify-end">
              <Button variant="outline" className="flex-1 sm:flex-none" onClick={() => void copyResumo()}><Copy className="size-4" /> Copiar resumo</Button>
              <Button variant="outline" className="flex-1 sm:flex-none" onClick={() => void exportAta()}><Download className="size-4" /> Exportar .txt</Button>
              {canEdit && <Button variant="outline" className="flex-1 sm:flex-none" disabled={sendingAta || savingAta} onClick={() => void sendAtaWhats()} title="Envia a ata salva para o grupo CARNICEIROS MC no WhatsApp">{sendingAta ? <Spinner className="size-4" /> : <MessageCircle className="size-4 text-acid" />} Enviar ao grupo</Button>}
              {canEdit && <Button className="flex-1 sm:flex-none" onClick={() => void saveAta()} disabled={savingAta}>{savingAta ? <Spinner /> : <Save className="size-4" />} Salvar ata</Button>}
            </div>
          </div>
        </TabsContent>
      </Tabs>
      <PresenceReasonDialog open={selfReason} onOpenChange={setSelfReason} meetingTitle={meeting.title}
        onSubmit={j => markSelf('ausente', j)} />
    </div>
  );
}