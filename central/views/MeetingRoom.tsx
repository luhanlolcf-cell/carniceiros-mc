import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import { ArrowLeft, Play, Square, Plus, GripVertical, Trash2, FileText, Download, Save, Users, ClipboardList, Clock, MapPin, Wand2, ChevronDown, Check, Gavel } from 'lucide-react';
import { toast } from 'sonner';
import { useClub } from '@/store';
import { jsonInit, message, requestBackend } from '@/api';
import { ATTENDANCE_STATUS, PAUTA_STATUS, type Attendance, type AttendanceStatus, type Meeting, type MeetingDetail, type PautaItem, type PautaStatus } from '@/types';
import { ATTENDANCE_META, MEETING_STATUS_META, PAUTA_STATUS_META, durationLabel, fmtDateTime, kindHue } from '@/lib/format';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { cn } from '@/lib/utils';
import { Avatar, EmptyState, KindTag, Pill, Spinner } from '@/components/common';

const uid = () => crypto.randomUUID();

function PautaRow({ item, index, canEdit, onSave, onDelete, dragProps }: {
  item: PautaItem; index: number; canEdit: boolean; onSave: (patch: Partial<PautaItem>) => void; onDelete: () => void;
  dragProps: { draggable: boolean; onDragStart: () => void; onDragOver: (e: DragEvent) => void; onDrop: () => void; dragging: boolean };
}) {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState(item.title);
  const [description, setDescription] = useState(item.description ?? '');
  const [discussion, setDiscussion] = useState(item.discussion ?? '');
  const [decision, setDecision] = useState(item.decision ?? '');
  useEffect(() => { setTitle(item.title); setDescription(item.description ?? ''); setDiscussion(item.discussion ?? ''); setDecision(item.decision ?? ''); }, [item]);
  const meta = PAUTA_STATUS_META[item.status];
  const dirty = title !== item.title || description !== (item.description ?? '') || discussion !== (item.discussion ?? '') || decision !== (item.decision ?? '');
  const { dragging, ...handlers } = dragProps;

  return (
    <div {...handlers} className={cn('panel overflow-hidden transition-colors', dragging && 'opacity-40', open && 'border-amber/40')}>
      <div className="flex items-center gap-2.5 p-3">
        {canEdit && <span className="cursor-grab text-muted-foreground active:cursor-grabbing" title="Arraste para reordenar"><GripVertical className="size-4" /></span>}
        <span className="grid size-6 shrink-0 place-items-center rounded-md bg-muted font-display text-sm text-amber">{index + 1}</span>
        <button onClick={() => setOpen(o => !o)} className="min-w-0 flex-1 text-left">
          <div className="truncate text-sm font-semibold text-bone">{item.title}</div>
          {!open && item.decision && <div className="truncate text-xs text-muted-foreground">Decisão: {item.decision}</div>}
        </button>
        {canEdit ? (
          <Select value={item.status} onValueChange={v => onSave({ status: v as PautaStatus })}>
            <SelectTrigger size="sm" className="w-[130px] shrink-0" style={{ color: meta.hue }}><SelectValue /></SelectTrigger>
            <SelectContent>{PAUTA_STATUS.map(s => <SelectItem key={s} value={s}>{PAUTA_STATUS_META[s].label}</SelectItem>)}</SelectContent>
          </Select>
        ) : <Pill hue={meta.hue}>{meta.label}</Pill>}
        <Button variant="ghost" size="icon-xs" aria-label="Expandir" onClick={() => setOpen(o => !o)}><ChevronDown className={cn('transition-transform', open && 'rotate-180')} /></Button>
        {canEdit && <Button variant="ghost" size="icon-xs" aria-label="Excluir item" className="text-danger hover:text-danger" onClick={onDelete}><Trash2 /></Button>}
      </div>
      {open && (
        <div className="grid gap-3 border-t border-border bg-muted/20 p-3.5">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block"><span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-muted-foreground">Título</span><Input value={title} onChange={e => setTitle(e.target.value)} disabled={!canEdit} /></label>
            <label className="block"><span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-muted-foreground">Descrição</span><Input value={description} onChange={e => setDescription(e.target.value)} placeholder="Detalhe do item" disabled={!canEdit} /></label>
          </div>
          <label className="block"><span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-muted-foreground">Discussão</span><Textarea rows={2} value={discussion} onChange={e => setDiscussion(e.target.value)} placeholder="Registro do debate…" disabled={!canEdit} /></label>
          <label className="block"><span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-muted-foreground">Decisão / encaminhamento</span><Textarea rows={2} value={decision} onChange={e => setDecision(e.target.value)} placeholder="O que ficou decidido…" disabled={!canEdit} /></label>
          {canEdit && (
            <div className="flex justify-end">
              <Button size="sm" disabled={!dirty} onClick={() => onSave({ title: title.trim() || item.title, description: description.trim() || null, discussion: discussion.trim() || null, decision: decision.trim() || null })}><Save className="size-4" /> Salvar item</Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function MeetingRoom({ id, onBack }: { id: string; onBack: () => void }) {
  const { members, startMeeting, endMeeting, updateMeeting, getMeetingDetail, canEdit } = useClub();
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
  const [savingAta, setSavingAta] = useState(false);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [tick, setTick] = useState(0);
  const epoch = useRef(0);

  const load = useCallback(async () => {
    const guard = ++epoch.current;
    setLoading(true); setError(null);
    try {
      const d = await getMeetingDetail(id);
      if (guard !== epoch.current) return;
      setDetail(d); setMeeting(d.meeting); setPauta(d.pauta); setAttendance(d.attendance);
      setAbertura(d.meeting.ata_abertura ?? ''); setEncerramento(d.meeting.ata_encerramento ?? '');
    } catch (e) { if (guard === epoch.current) setError(message(e)); }
    finally { if (guard === epoch.current) setLoading(false); }
  }, [id, getMeetingDetail]);

  useEffect(() => { void load(); }, [load]);

  const live = meeting?.status === 'em_andamento';
  useEffect(() => {
    if (!live) return;
    const t = setInterval(() => setTick(x => x + 1), 1000);
    return () => clearInterval(t);
  }, [live]);

  const roster = useMemo(() => members.filter(m => m.active), [members]);
  const attByMember = useMemo(() => { const map: Record<string, AttendanceStatus> = {}; for (const a of attendance) map[a.member_id] = a.status; return map; }, [attendance]);
  const counts = useMemo(() => {
    const c: Record<AttendanceStatus, number> = { presente: 0, ausente: 0, justificado: 0, pendente: 0 };
    for (const m of roster) c[attByMember[m.id] || 'pendente']++;
    return c;
  }, [roster, attByMember]);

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
    if (from === to) return;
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

  const saveAta = async () => {
    if (!meeting) return;
    setSavingAta(true);
    try {
      const updated = await updateMeeting(id, { ata_abertura: abertura.trim() || null, ata_encerramento: encerramento.trim() || null }, meeting.version);
      setMeeting(updated);
      toast.success('Ata salva.');
    } catch { /* toast */ }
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

  const exportAta = () => {
    if (!meeting) return;
    const lines: string[] = [];
    lines.push('CARNICEIROS MOTO CLUBE');
    lines.push(`ATA — ${meeting.title}`);
    lines.push(`Tipo: ${meeting.kind} | Data: ${fmtDateTime(meeting.scheduled_at)}${meeting.location ? ` | Local: ${meeting.location}` : ''}`);
    lines.push('');
    lines.push('ABERTURA:'); lines.push(abertura || '(não registrada)'); lines.push('');
    lines.push('CHAMADA DE PRESENÇA:');
    roster.forEach(m => lines.push(`- ${m.name}${m.nickname ? ` (${m.nickname})` : ''} — ${ATTENDANCE_META[attByMember[m.id] || 'pendente'].label}`));
    lines.push(''); lines.push('PAUTA:');
    pauta.forEach((p, i) => {
      lines.push(`${i + 1}. ${p.title} — ${PAUTA_STATUS_META[p.status].label}`);
      if (p.description) lines.push(`   ${p.description}`);
      if (p.discussion) lines.push(`   Discussão: ${p.discussion}`);
      if (p.decision) lines.push(`   Decisão: ${p.decision}`);
    });
    lines.push(''); lines.push('ENCERRAMENTO:'); lines.push(encerramento || '(não registrado)');
    const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.download = `ata-${meeting.title.replace(/[^\w]+/g, '-').toLowerCase()}.txt`; a.click();
    URL.revokeObjectURL(url);
  };

  if (loading) return <div className="grid place-items-center py-24 text-muted-foreground"><Spinner className="size-6 text-amber" /></div>;
  if (error || !meeting) return <EmptyState icon={<Gavel className="size-6" />} title="Não foi possível abrir a reunião" hint={error ?? undefined} action={<Button onClick={onBack}><ArrowLeft className="size-4" /> Voltar</Button>} />;

  const meta = MEETING_STATUS_META[meeting.status];
  const elapsed = live && meeting.started_at ? durationLabel(meeting.started_at) : meeting.started_at && meeting.ended_at ? durationLabel(meeting.started_at, meeting.ended_at) : null;
  void tick;

  return (
    <div className="animate-fade-up">
      <button onClick={onBack} className="mb-3 inline-flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-amber"><ArrowLeft className="size-4" /> Todas as reuniões</button>

      <div className={cn('panel ember-border mb-5 p-5', live && 'border-blood/50')}>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <KindTag kind={meeting.kind} />
              <Pill hue={meta.hue} pulse={live}>{meta.label}</Pill>
              {elapsed && <span className="inline-flex items-center gap-1 rounded-full border border-border px-2.5 py-0.5 text-xs text-muted-foreground"><Clock className="size-3" /> {live ? 'Ao vivo · ' : 'Duração · '}{elapsed}</span>}
            </div>
            <h1 className="mt-2 font-display text-3xl leading-none text-bone sm:text-4xl">{meeting.title}</h1>
            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
              <span className="inline-flex items-center gap-1.5"><Clock className="size-4" />{fmtDateTime(meeting.scheduled_at)}</span>
              {meeting.location && <span className="inline-flex items-center gap-1.5"><MapPin className="size-4" />{meeting.location}</span>}
            </div>
          </div>
          <div className="flex shrink-0 gap-2">
            {canEdit && meeting.status === 'agendada' && <Button onClick={doStart} className="bg-acid text-asphalt hover:bg-acid/90"><Play className="size-4" /> Iniciar reunião</Button>}
            {canEdit && live && <Button variant="destructive" onClick={doEnd}><Square className="size-4" /> Encerrar</Button>}
            {meeting.status === 'encerrada' && <Button variant="outline" onClick={exportAta}><Download className="size-4" /> Exportar ATA</Button>}
          </div>
        </div>
      </div>

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className="mb-4 w-full justify-start overflow-x-auto sm:w-fit">
          <TabsTrigger value="pauta" className="gap-2"><ClipboardList className="size-4" /> Pauta <span className="rounded-full bg-muted px-1.5 text-xs">{pauta.length}</span></TabsTrigger>
          <TabsTrigger value="chamada" className="gap-2"><Users className="size-4" /> Chamada <span className="rounded-full bg-muted px-1.5 text-xs">{counts.presente}/{roster.length}</span></TabsTrigger>
          <TabsTrigger value="ata" className="gap-2"><FileText className="size-4" /> Ata</TabsTrigger>
        </TabsList>

        <TabsContent value="pauta">
          {canEdit && (
            <div className="mb-3 flex gap-2">
              <Input value={newItem} onChange={e => setNewItem(e.target.value)} placeholder="Novo item de pauta…" onKeyDown={e => { if (e.key === 'Enter') void addItem(); }} />
              <Button onClick={() => void addItem()} disabled={adding || !newItem.trim()}>{adding ? <Spinner /> : <Plus className="size-4" />} Adicionar</Button>
            </div>
          )}
          {pauta.length === 0
            ? <EmptyState icon={<ClipboardList className="size-6" />} title="Pauta vazia" hint={canEdit ? 'Adicione os itens que serão discutidos. Arraste para reordenar.' : 'Nenhum item de pauta registrado.'} />
            : <div className="grid gap-2.5">
                {pauta.map((item, i) => (
                  <PautaRow key={item.id} item={item} index={i} canEdit={canEdit}
                    onSave={patch => void saveItem(item.id, patch)} onDelete={() => void deleteItem(item.id)}
                    dragProps={{ draggable: canEdit, dragging: dragIndex === i, onDragStart: () => setDragIndex(i), onDragOver: e => e.preventDefault(), onDrop: () => { if (dragIndex !== null) void reorder(dragIndex, i); setDragIndex(null); } }} />
                ))}
              </div>}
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
              <div className="ml-auto flex gap-2">
                <Button variant="outline" size="sm" onClick={() => void markAll('presente')}><Check className="size-4 text-acid" /> Todos presentes</Button>
                <Button variant="ghost" size="sm" onClick={() => void markAll('pendente')}>Limpar</Button>
              </div>
            )}
          </div>
          {roster.length === 0
            ? <EmptyState icon={<Users className="size-6" />} title="Sem membros ativos" hint="Cadastre membros na aba Membros para fazer a chamada." />
            : <div className="grid gap-2">
                {roster.map(m => {
                  const status = attByMember[m.id] || 'pendente';
                  return (
                    <div key={m.id} className="panel flex flex-wrap items-center gap-3 p-3">
                      <Avatar name={m.nickname || m.name} hue={ATTENDANCE_META[status].hue} />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-semibold text-bone">{m.name}</div>
                        <div className="text-xs text-muted-foreground">{m.nickname ? `“${m.nickname}” · ` : ''}{m.role}</div>
                      </div>
                      {canEdit ? (
                        <div className="flex gap-1">
                          {(['presente', 'ausente', 'justificado'] as AttendanceStatus[]).map(s => {
                            const active = status === s; const hue = ATTENDANCE_META[s].hue;
                            return (
                              <button key={s} onClick={() => void markAttendance(m.id, active ? 'pendente' : s)}
                                className={cn('rounded-md border px-2.5 py-1 text-xs font-semibold transition-colors', active ? 'border-transparent' : 'border-border text-muted-foreground hover:text-bone')}
                                style={active ? { background: `color-mix(in srgb, ${hue} 20%, transparent)`, color: hue, borderColor: `color-mix(in srgb, ${hue} 50%, transparent)` } : undefined}>
                                {ATTENDANCE_META[s].label}
                              </button>
                            );
                          })}
                        </div>
                      ) : <Pill hue={ATTENDANCE_META[status].hue}>{ATTENDANCE_META[status].label}</Pill>}
                    </div>
                  );
                })}
              </div>}
        </TabsContent>

        <TabsContent value="ata">
          <div className="grid gap-4">
            <div className="panel p-4">
              <div className="mb-2 flex items-center justify-between">
                <h3 className="font-display text-lg text-bone">Abertura</h3>
                <span className="text-xs text-muted-foreground">Registro inicial da reunião</span>
              </div>
              <Textarea rows={4} value={abertura} onChange={e => setAbertura(e.target.value)} placeholder="Aos … dias do mês de …, reuniu-se o Carniceiros Moto Clube…" disabled={!canEdit} />
            </div>
            <div className="panel p-4">
              <div className="mb-2 flex items-center justify-between">
                <h3 className="font-display text-lg text-bone">Encerramento</h3>
                {canEdit && <Button variant="outline" size="sm" onClick={generateSummary}><Wand2 className="size-4 text-amber" /> Gerar resumo</Button>}
              </div>
              <Textarea rows={6} value={encerramento} onChange={e => setEncerramento(e.target.value)} placeholder="Nada mais havendo a tratar… Use “Gerar resumo” para compilar pauta e presença." disabled={!canEdit} />
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="outline" onClick={exportAta}><Download className="size-4" /> Exportar .txt</Button>
              {canEdit && <Button onClick={() => void saveAta()} disabled={savingAta}>{savingAta ? <Spinner /> : <Save className="size-4" />} Salvar ata</Button>}
            </div>
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}