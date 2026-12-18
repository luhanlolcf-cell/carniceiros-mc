import { useEffect, useMemo, useState } from 'react';
import { CalendarPlus, Sparkles, Plus, Search, MapPin, Clock, Pencil, Trash2, CalendarDays, X, MessageCircle, Mail, MailCheck, Check, Users, Gavel, Flag, ClipboardCheck, ClipboardList, PenLine, Pin } from 'lucide-react';
import { toast } from 'sonner';
import { useClub } from '@/store';
import { EVENT_KINDS, type ClubEvent, type Extraction, type MeetingStatus } from '@/types';
import { eventStarted, fmtLongDateStr, fmtTime, kindHue, monthLabel, parseDateStr, relativeDay, rsvpLocked, toDateStr } from '@/lib/format';
import { message, requestBackend } from '@/api';
import { enviarImagemAgenda } from '@/lib/imagemAgenda';
import { Calendar } from '@/components/ui/calendar';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import { EmptyState, KindTag, PageHeader, Pill, ConfirmDialog, Spinner } from '@/components/common';
import { EventDialog, type EventDraft } from '@/components/EventDialog';
import { FlyerDialog } from '@/components/FlyerDialog';
import { EventRsvpDialog } from '@/components/EventRsvpDialog';
import { EventChamadaDialog } from '@/components/EventChamadaDialog';
import { PresenceReasonDialog } from '@/components/PresenceReasonDialog';

type AgendaItem = ClubEvent & { isMeeting?: boolean; meetingStatus?: MeetingStatus };

const meetupOf = (e: Pick<ClubEvent, 'meetup_time' | 'meetup_location'>) => [e.meetup_time, e.meetup_location].filter(Boolean).join(' · ');

export function Agenda({ onOpenMeeting, onOpenHistory }: { onOpenMeeting?: (id: string) => void; onOpenHistory?: () => void }) {
  const { events, meetings, deleteEvent, bulkDeleteEvents, canEdit, canAgenda, canFlyer, canChamada, me, rsvps, attendance, confirmPresence, cancelPresence, justifyRsvp, confirmMeetingPresence, cancelMeetingPresence, reloadRsvps, reloadAttendance } = useClub();
  const [month, setMonth] = useState(() => { const d = new Date(); d.setDate(1); return d; });
  const [selected, setSelected] = useState<Date | undefined>(new Date());
  const [kindFilter, setKindFilter] = useState('Todos');
  const [query, setQuery] = useState('');
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [dialog, setDialog] = useState<{ open: boolean; editing?: ClubEvent | null; prefill?: EventDraft | null; defaultDate?: string }>({ open: false });
  const [flyerOpen, setFlyerOpen] = useState(false);
  const [confirm, setConfirm] = useState<{ ids: string[] } | null>(null);
  const [sendingWhats, setSendingWhats] = useState(false);
  const [sendingEmail, setSendingEmail] = useState(false);
  const [testingEmail, setTestingEmail] = useState(false);
  const [rsvpEvent, setRsvpEvent] = useState<ClubEvent | null>(null);
  const [chamadaEvent, setChamadaEvent] = useState<ClubEvent | null>(null);
  const [selfBusy, setSelfBusy] = useState<Set<string>>(new Set());
  const [reasonMeeting, setReasonMeeting] = useState<{ id: string; title: string } | null>(null);
  const [reasonEvent, setReasonEvent] = useState<{ id: string; title: string; mode: 'cancelar' | 'justificar'; initial?: string } | null>(null);

  // A presença pode ter mudado na sala de reunião: ao abrir a agenda, atualiza os próprios estados.
  useEffect(() => { void reloadRsvps(); void reloadAttendance(); }, [reloadRsvps, reloadAttendance]);

  const items = useMemo<AgendaItem[]>(() => {
    const evs = events.map(e => ({ ...e, isMeeting: false }));
    const mts = meetings
      .filter(m => m.status === 'agendada' || m.status === 'em_andamento')
      .map(m => {
        const d = new Date(m.scheduled_at);
        return { id: m.id, title: m.title, kind: 'Reunião', location: m.location, meetup_location: null, meetup_time: null, event_date: toDateStr(d), start_time: fmtTime(m.scheduled_at), end_time: null, description: null, source: 'manual' as const, flyer_id: null, isMeeting: true, meetingStatus: m.status };
      });
    return [...evs, ...mts].sort((a, b) => a.event_date.localeCompare(b.event_date));
  }, [events, meetings]);

  const byDate = useMemo(() => {
    const map: Record<string, AgendaItem[]> = {};
    for (const e of items) (map[e.event_date] ||= []).push(e);
    return map;
  }, [items]);

  const matches = (e: AgendaItem) =>
    (kindFilter === 'Todos' || e.kind === kindFilter) &&
    (!query.trim() || `${e.title} ${e.location ?? ''} ${e.meetup_location ?? ''} ${e.description ?? ''}`.toLowerCase().includes(query.trim().toLowerCase()));

  const selectedStr = selected ? toDateStr(selected) : null;
  const dayEvents = (selectedStr ? byDate[selectedStr] || [] : []).filter(matches);
  const todayStr = toDateStr(new Date());
  const upcoming = items.filter(e => e.event_date >= todayStr && matches(e)).slice(0, 8);

  const toggle = (id: string) => setChecked(prev => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const openNew = (date?: string) => setDialog({ open: true, editing: null, prefill: null, defaultDate: date });
  const onExtracted = (ex: Extraction, flyerId: string) => {
    setDialog({ open: true, editing: null, prefill: { title: ex.title, kind: ex.kind, location: ex.location, event_date: ex.event_date || toDateStr(new Date()), start_time: ex.start_time, end_time: ex.end_time, description: ex.description, source: 'ia', flyer_id: flyerId } });
  };
  const sendWhats = async () => {
    setSendingWhats(true);
    try {
      const r = await requestBackend('/api/whatsapp/agenda', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
      // A AGENDA 2027 recebe a janela desenhada no modelo do clube, não mais a lista em texto.
      const imagem = await enviarImagemAgenda('botao');
      const extra = imagem === 'enviado' ? ' · imagem dos próximos compromissos na AGENDA 2027'
        : imagem === 'sem_eventos' ? ' · sem eventos futuros para a AGENDA 2027'
        : ' · a imagem da AGENDA 2027 não saiu';
      toast.success(`Resumo/lista enviado ao grupo do WhatsApp (${r.count} evento(s))${extra}.`);
    } catch (e) {
      toast.error(message(e));
    } finally {
      setSendingWhats(false);
    }
  };
  const sendEmail = async () => {
    setSendingEmail(true);
    try {
      const r = await requestBackend('/api/email/agenda', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
      toast.success(`Agenda enviada por e-mail a ${r.recipients} membro(s) (${r.count} evento(s)).`);
    } catch (e) {
      toast.error(message(e));
    } finally {
      setSendingEmail(false);
    }
  };

  const testEmail = async () => {
    setTestingEmail(true);
    try {
      const r = await requestBackend('/api/email/teste', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
      toast.success(`Agenda de teste enviada para o seu e-mail (${r.count} evento(s)).`);
    } catch (e) {
      toast.error(message(e));
    } finally {
      setTestingEmail(false);
    }
  };

  const toggleSelf = async (eventId: string, going: boolean, justificativa?: string) => {
    setSelfBusy(prev => new Set(prev).add(eventId));
    try { await (going ? confirmPresence(eventId) : cancelPresence(eventId, justificativa)); }
    catch { /* o store já exibe o erro */ }
    finally { setSelfBusy(prev => { const n = new Set(prev); n.delete(eventId); return n; }); }
  };

  const justifySelf = async (eventId: string, justificativa: string) => {
    setSelfBusy(prev => new Set(prev).add(eventId));
    try { await justifyRsvp(eventId, justificativa); }
    catch { /* o store já exibe o erro */ }
    finally { setSelfBusy(prev => { const n = new Set(prev); n.delete(eventId); return n; }); }
  };

  const toggleSelfMeeting = async (meetingId: string, justificativa?: string) => {
    setSelfBusy(prev => new Set(prev).add(meetingId));
    try { await (justificativa ? cancelMeetingPresence(meetingId, justificativa) : confirmMeetingPresence(meetingId)); }
    catch { /* o store já exibe o erro */ }
    finally { setSelfBusy(prev => { const n = new Set(prev); n.delete(meetingId); return n; }); }
  };

  const EventCard = ({ e }: { e: ClubEvent }) => {
    const meetup = meetupOf(e);
    const rows = rsvps.filter(r => r.event_id === e.id);
    const conf = rows.filter(r => r.status === 'confirmado');
    const foram = rows.filter(r => r.presenca_real === 'foi').length;
    const faltaram = rows.filter(r => r.presenca_real === 'nao_foi').length;
    const mine = me?.member_id ? rows.find(r => r.member_id === me.member_id) : undefined;
    const going = mine?.status === 'confirmado';
    const real = mine?.presenca_real ?? null;
    const noShow = going && real === 'nao_foi';
    const busy = selfBusy.has(e.id);
    const locked = rsvpLocked(e);
    const started = eventStarted(e);
    const showFooter = rows.length > 0 || !!me?.member_id || canEdit || canChamada;
    return (
    <div className={cn('panel group relative flex gap-3 p-3.5 transition-colors hover:border-amber/40', checked.has(e.id) && 'border-amber/60 bg-amber/5')}>
      <div className="flex flex-col items-center gap-2 pt-0.5">
        {canEdit && <Checkbox checked={checked.has(e.id)} onCheckedChange={() => toggle(e.id)} aria-label={`Selecionar ${e.title}`} />}
        <span className="w-1 self-stretch rounded-full" style={{ background: kindHue(e.kind), minHeight: 28 }} />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <KindTag kind={e.kind} />
          {e.fixado === true && <Pill hue="var(--amber)"><Pin className="size-3" /> FIXADOS</Pill>}
          {e.source === 'ia' && <Pill hue="var(--violet)"><Sparkles className="size-3" /> IA</Pill>}
        </div>
        <h3 className="mt-1.5 truncate font-semibold text-bone">{e.title}</h3>
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
          {(e.start_time || e.end_time) && <span className="inline-flex items-center gap-1"><Clock className="size-3" />{e.start_time || '—'}{e.end_time ? ` – ${e.end_time}` : ''}</span>}
          {e.location && <span className="inline-flex items-center gap-1"><MapPin className="size-3" />{e.location}</span>}
          {meetup && <span className="inline-flex items-center gap-1 text-amber"><Flag className="size-3" />Encontro {meetup}</span>}
        </div>
        {e.description && <p className="mt-1.5 line-clamp-2 text-xs text-muted-foreground/90">{e.description}</p>}
        {showFooter && (
          <div className="mt-2.5 grid gap-2 border-t border-border pt-2.5">
            <div className="flex flex-wrap items-center gap-2">
              {started
                ? <>
                    {foram > 0 && <Pill hue="var(--acid)"><Check className="size-3" /> {foram} {foram === 1 ? 'foi' : 'foram'}</Pill>}
                    {faltaram > 0 && <Pill hue="var(--blood)">{faltaram} {faltaram === 1 ? 'faltou' : 'faltaram'}</Pill>}
                    {foram + faltaram === 0 && <Pill hue="var(--steel)">Presença não conferida</Pill>}
                  </>
                : conf.length > 0 && <Pill hue="var(--amber)"><Users className="size-3" /> {conf.length} confirmado(s)</Pill>}
              {real === 'foi' && <Pill hue="var(--acid)"><Check className="size-3" /> Você foi</Pill>}
              {real === 'nao_foi' && <Pill hue="var(--blood)">Você faltou</Pill>}
              {!real && !started && going && <Pill hue="var(--acid)"><Check className="size-3" /> Você vai</Pill>}
              {!real && !started && mine?.status === 'ausente' && <Pill hue="var(--blood)">Você não vai</Pill>}
              {locked && !started && <span className="text-[11px] font-bold uppercase tracking-wide text-amber">Avisos encerrados</span>}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {me?.member_id && !locked && (going
                ? <Button variant="ghost" size="sm" disabled={busy} onClick={() => setReasonEvent({ id: e.id, title: e.title, mode: 'cancelar' })}>Cancelar</Button>
                : <Button variant="outline" size="sm" disabled={busy} onClick={() => void toggleSelf(e.id, true)}>
                    {busy ? <Spinner className="size-4" /> : <Check className="size-4 text-acid" />} Estarei presente
                  </Button>)}
              {me?.member_id && locked && mine && (
                <Button variant="outline" size="sm" disabled={busy} className={cn(noShow && 'border-blood/50 text-blood')}
                  onClick={() => setReasonEvent({ id: e.id, title: e.title, mode: 'justificar', initial: mine.justificativa ?? '' })}>
                  {busy ? <Spinner className="size-4" /> : <PenLine className="size-4" />} {mine.justificativa ? 'Alterar motivo' : 'Justificar falta'}
                </Button>)}
              {canEdit && <Button variant="ghost" size="sm" onClick={() => setRsvpEvent(e)}><Users className="size-4" /> Presenças</Button>}
              {canChamada && started && <Button variant="ghost" size="sm" onClick={() => setChamadaEvent(e)}><ClipboardCheck className="size-4 text-acid" /> Conferir presença</Button>}
            </div>
            {mine?.justificativa && (
              <p className="text-[11px] text-muted-foreground">
                Motivo enviado: <span className="text-bone">{mine.justificativa}</span>
                {mine.justificativa_tardia && <span className="ml-1 font-bold uppercase tracking-wide text-amber">tardia</span>}
              </p>
            )}
          </div>
        )}
      </div>
      {canEdit && (
        <div className="flex shrink-0 flex-col gap-1 opacity-70 transition-opacity group-hover:opacity-100">
          <Button variant="ghost" size="icon-xs" aria-label="Editar" onClick={() => setDialog({ open: true, editing: e })}><Pencil /></Button>
          <Button variant="ghost" size="icon-xs" aria-label="Excluir" className="text-danger hover:text-danger" onClick={() => setConfirm({ ids: [e.id] })}><Trash2 /></Button>
        </div>
      )}
    </div>
    );
  };

  const MeetingCard = ({ e }: { e: AgendaItem }) => {
    const mine = me?.member_id ? attendance.find(a => a.meeting_id === e.id) : undefined;
    const going = mine?.status === 'presente';
    const absent = mine?.status === 'ausente';
    const busy = selfBusy.has(e.id);
    return (
    <div className="panel flex gap-3 p-3.5">
      <div className="flex flex-col items-center gap-2 pt-0.5">
        <span className="w-1 self-stretch rounded-full" style={{ background: kindHue('Reunião'), minHeight: 28 }} />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <KindTag kind="Reunião" />
          <Pill hue="var(--steel)"><Gavel className="size-3" /> {e.meetingStatus === 'em_andamento' ? 'Em andamento' : 'Agendada'}</Pill>
        </div>
        <h3 className="mt-1.5 truncate font-semibold text-bone">{e.title}</h3>
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
          {e.start_time && <span className="inline-flex items-center gap-1"><Clock className="size-3" />{e.start_time}</span>}
          {e.location && <span className="inline-flex items-center gap-1"><MapPin className="size-3" />{e.location}</span>}
        </div>
        {(me?.member_id || onOpenMeeting) && (
          <div className="mt-2.5 grid gap-2 border-t border-border pt-2.5">
            {me?.member_id && (
              <div className="flex flex-wrap items-center gap-2">
                {going && <span className="inline-flex items-center gap-1"><Pill hue="var(--acid)"><Check className="size-3" /> Você vai</Pill></span>}
                {absent && <Pill hue="var(--blood)">Ausente</Pill>}
                {!going && (
                  <Button variant="outline" size="sm" disabled={busy} onClick={() => void toggleSelfMeeting(e.id)}>
                    {busy ? <Spinner className="size-4" /> : <Check className="size-4 text-acid" />} Estarei presente
                  </Button>
                )}
                {!absent && <Button variant="ghost" size="sm" disabled={busy} onClick={() => setReasonMeeting({ id: e.id, title: e.title })}>Não vou</Button>}
                {absent && mine?.justificativa && (
                  <span className="w-full text-[11px] text-muted-foreground">Motivo enviado: <span className="text-bone">{mine.justificativa}</span></span>
                )}
              </div>
            )}
            {onOpenMeeting && (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] uppercase tracking-wide text-muted-foreground">Reunião na estrutura de atas</span>
                <Button variant="ghost" size="sm" onClick={() => onOpenMeeting(e.id)}><Gavel className="size-4" /> Abrir reunião</Button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
    );
  };

  return (
    <div className="animate-fade-up">
      <PageHeader title="Agenda de eventos" subtitle="Marque no calendário ou deixe a IA ler o panfleto da festa."
        actions={(canEdit || canAgenda || canFlyer) ? <>
          {onOpenHistory && <Button variant="outline" onClick={onOpenHistory} title="Histórico de presença nos eventos"><ClipboardList className="size-4 text-amber" /> Histórico</Button>}
          {canEdit && <Button variant="outline" disabled={sendingWhats} onClick={() => void sendWhats()} title="Envia a lista ao grupo do WhatsApp e desenha a agenda com os próximos compromissos para o grupo AGENDA 2027">
            {sendingWhats ? <Spinner className="size-4" /> : <MessageCircle className="size-4 text-acid" />} Enviar por Whats
          </Button>}
          {canEdit && <Button variant="outline" disabled={sendingEmail} onClick={() => void sendEmail()} title="Envia a lista dos próximos eventos por e-mail aos membros ativos com e-mail cadastrado">
            {sendingEmail ? <Spinner className="size-4" /> : <Mail className="size-4 text-amber" />} Enviar por e-mail
          </Button>}
          {canEdit && <Button variant="outline" disabled={testingEmail} onClick={() => void testEmail()} title="Envia a mesma agenda só para o seu e-mail: serve para conferir o envio sem incomodar os membros">
            {testingEmail ? <Spinner className="size-4" /> : <MailCheck className="size-4 text-muted-foreground" />} Testar
          </Button>}
          {canFlyer && <Button variant="outline" onClick={() => setFlyerOpen(true)}><Sparkles className="size-4 text-amber" /> Ler panfleto</Button>}
          {canAgenda && <Button onClick={() => openNew(selectedStr || undefined)}><Plus className="size-4" /> Novo evento</Button>}
        </> : undefined} />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="relative min-w-[180px] flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={query} onChange={e => setQuery(e.target.value)} placeholder="Buscar evento, local…" className="pl-9" />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {['Todos', ...EVENT_KINDS].map(k => (
            <button key={k} onClick={() => setKindFilter(k)}
              className={cn('rounded-full border px-3 py-1 text-xs font-semibold transition-colors',
                kindFilter === k ? 'border-transparent text-asphalt' : 'border-border text-muted-foreground hover:text-bone')}
              style={kindFilter === k ? { background: k === 'Todos' ? 'var(--amber)' : kindHue(k) } : undefined}>
              {k}
            </button>
          ))}
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-[minmax(320px,380px)_1fr]">
        <div className="panel ember-border h-fit p-3">
          <div className="mb-1 flex items-center justify-between px-1">
            <span className="font-display text-lg capitalize text-bone">{monthLabel(month)}</span>
            <Button variant="ghost" size="sm" onClick={() => { const d = new Date(); d.setDate(1); setMonth(d); setSelected(new Date()); }}>Hoje</Button>
          </div>
          <Calendar mode="single" month={month} onMonthChange={setMonth} selected={selected} onSelect={setSelected}
            className="w-full bg-transparent p-1 [--cell-size:--spacing(9)]"
            modifiers={{ booked: Object.keys(byDate).map(parseDateStr) }}
            components={{ DayButton: ({ day, modifiers, children, ...props }: any) => {
              const list = byDate[toDateStr(day.date)] || [];
              return (
                <button {...props} className={cn('rdp-day_button relative flex aspect-square w-full flex-col items-center justify-center gap-1 rounded-lg text-sm transition-colors hover:bg-accent',
                  modifiers.selected && 'bg-primary text-primary-foreground hover:bg-primary',
                  modifiers.today && !modifiers.selected && 'font-bold text-amber-bright',
                  modifiers.outside && 'opacity-35')}>
                  <span>{children}</span>
                  {list.length > 0 && <span className="flex gap-0.5">{list.slice(0, 3).map((e, i) => <span key={i} className="size-1.5 rounded-full" style={{ background: modifiers.selected ? 'var(--bone)' : kindHue(e.kind) }} />)}</span>}
                </button>
              );
            } }} />
          <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 border-t border-border px-1 pt-2.5 text-[11px] text-muted-foreground">
            {EVENT_KINDS.map(k => <span key={k} className="inline-flex items-center gap-1"><span className="size-2 rounded-full" style={{ background: kindHue(k) }} />{k}</span>)}
          </div>
        </div>

        <div className="grid gap-4">
          {canEdit && checked.size > 0 && (
            <div className="flex items-center justify-between gap-3 rounded-lg border border-amber/40 bg-amber/10 px-3 py-2 text-sm">
              <span className="text-bone">{checked.size} selecionado(s)</span>
              <div className="flex gap-2">
                <Button variant="ghost" size="sm" onClick={() => setChecked(new Set())}><X className="size-4" /> Limpar</Button>
                <Button variant="destructive" size="sm" onClick={() => setConfirm({ ids: [...checked] })}><Trash2 className="size-4" /> Excluir</Button>
              </div>
            </div>
          )}
          <div>
            <div className="mb-2.5 flex items-center justify-between">
              <h2 className="font-display text-xl text-bone">{selected ? fmtLongDateStr(toDateStr(selected)) : 'Selecione um dia'}</h2>
              {canAgenda && <Button variant="outline" size="sm" onClick={() => openNew(selectedStr || undefined)}><CalendarPlus className="size-4" /> Adicionar</Button>}
            </div>
            {dayEvents.length > 0
              ? <div className="grid gap-2.5">{dayEvents.map(e => e.isMeeting ? <MeetingCard key={e.id} e={e} /> : <EventCard key={e.id} e={e} />)}</div>
              : <EmptyState icon={<CalendarDays className="size-6" />} title="Nenhum evento neste dia" hint={canFlyer ? 'Envie um panfleto que a IA preenche a agenda para você revisar.' : 'Nenhum evento cadastrado para este dia.'}
                  action={(canFlyer || canAgenda) ? <div className="flex gap-2">{canFlyer && <Button variant="outline" onClick={() => setFlyerOpen(true)}><Sparkles className="size-4 text-amber" /> Ler panfleto</Button>}{canAgenda && <Button onClick={() => openNew(selectedStr || undefined)}><Plus className="size-4" /> Novo evento</Button>}</div> : undefined} />}
          </div>

          {upcoming.length > 0 && (
            <div>
              <h2 className="mb-2.5 font-display text-xl text-bone">Próximos eventos</h2>
              <div className="grid gap-2.5">
                {upcoming.map(e => (
                  <button key={e.id} onClick={() => { if (e.isMeeting) { if (onOpenMeeting) onOpenMeeting(e.id); return; } setSelected(parseDateStr(e.event_date)); const d = parseDateStr(e.event_date); d.setDate(1); setMonth(d); }}
                    className="panel flex items-center gap-3 p-3 text-left transition-colors hover:border-amber/40">
                    <div className="grid w-14 shrink-0 place-items-center rounded-lg border border-border bg-muted/40 py-1.5">
                      <span className="font-display text-xl leading-none" style={{ color: kindHue(e.kind) }}>{parseDateStr(e.event_date).getDate()}</span>
                      <span className="text-[10px] uppercase text-muted-foreground">{parseDateStr(e.event_date).toLocaleDateString('pt-BR', { month: 'short' })}</span>
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-semibold text-bone">{e.isMeeting ? <Gavel className="mr-1 inline size-3.5 align-[-1px]" style={{ color: 'var(--steel)' }} /> : null}{e.title}</div>
                      <div className="text-xs text-muted-foreground">{relativeDay(e.event_date)}{e.start_time ? ` · ${e.start_time}` : ''}{e.location ? ` · ${e.location}` : ''}{meetupOf(e) ? <span className="text-amber"> · Encontro {meetupOf(e)}</span> : null}</div>
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1">
                      <KindTag kind={e.kind} />
                      {e.fixado === true && <Pill hue="var(--amber)"><Pin className="size-3" /> FIXADOS</Pill>}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      <EventDialog open={dialog.open} onOpenChange={v => setDialog(d => ({ ...d, open: v }))} editing={dialog.editing} prefill={dialog.prefill} defaultDate={dialog.defaultDate} />
      <FlyerDialog open={flyerOpen} onOpenChange={setFlyerOpen} onExtracted={onExtracted} allowManual={canAgenda} onManual={() => { setFlyerOpen(false); openNew(selectedStr || undefined); }} />
      <EventRsvpDialog open={!!rsvpEvent} event={rsvpEvent} onOpenChange={v => !v && setRsvpEvent(null)} />
      <EventChamadaDialog open={!!chamadaEvent} event={chamadaEvent} onOpenChange={v => !v && setChamadaEvent(null)} />
      <PresenceReasonDialog open={!!reasonMeeting} onOpenChange={v => !v && setReasonMeeting(null)} meetingTitle={reasonMeeting?.title ?? ''}
        onSubmit={j => reasonMeeting ? toggleSelfMeeting(reasonMeeting.id, j) : undefined} />
      <PresenceReasonDialog
        open={!!reasonEvent}
        onOpenChange={v => !v && setReasonEvent(null)}
        meetingTitle={reasonEvent?.title ?? ''}
        title={reasonEvent?.mode === 'justificar' ? 'Justificar falta' : 'Avisar que não vai'}
        description={reasonEvent?.mode === 'justificar'
          ? 'Conte o motivo para a liderança. Passado o prazo de 1 hora antes do evento, ele fica marcado como tardio.'
          : 'O motivo é opcional no evento e aparece para a liderança na conferência de presença.'}
        submitLabel={reasonEvent?.mode === 'justificar' ? 'Enviar justificativa' : 'Registrar ausência'}
        hint={reasonEvent?.mode === 'justificar' ? 'vale mesmo se você tinha confirmado' : 'o registro fica como ausente'}
        required={reasonEvent?.mode === 'justificar'}
        destructive={reasonEvent?.mode !== 'justificar'}
        initial={reasonEvent?.initial ?? ''}
        onSubmit={j => {
          if (!reasonEvent) return;
          return reasonEvent.mode === 'justificar' ? justifySelf(reasonEvent.id, j) : toggleSelf(reasonEvent.id, false, j || undefined);
        }} />
      <ConfirmDialog open={!!confirm} onOpenChange={v => !v && setConfirm(null)} destructive
        title={confirm && confirm.ids.length > 1 ? `Excluir ${confirm.ids.length} eventos?` : 'Excluir evento?'}
        description="Os eventos saem da agenda. Você pode desfazer logo após a exclusão."
        confirmLabel="Excluir"
        onConfirm={() => { if (!confirm) return; const ids = confirm.ids; setConfirm(null); setChecked(new Set()); if (ids.length === 1) void deleteEvent(ids[0]); else void bulkDeleteEvents(ids); }} />
    </div>
  );
}