import { useMemo, useState } from 'react';
import { CalendarDays, Users, Gavel, Radio, Plus, Sparkles, ChevronRight, Clock, MapPin, CalendarPlus, Flame } from 'lucide-react';
import { useClub } from '@/store';
import type { ClubEvent, Extraction, Meeting } from '@/types';
import { MEETING_STATUS_META, fmtDateTime, kindHue, parseDateStr, relativeDay, toDateStr } from '@/lib/format';
import { Button } from '@/components/ui/button';
import { EmptyState, KindTag, Pill, Stat } from '@/components/common';
import { MeetingDialog } from '@/components/MeetingDialog';
import { EventDialog, type EventDraft } from '@/components/EventDialog';
import { FlyerDialog } from '@/components/FlyerDialog';

export function Dashboard({ onOpenMeeting, onNavigate }: { onOpenMeeting: (id: string) => void; onNavigate: (view: 'reunioes' | 'agenda' | 'membros') => void }) {
  const { summary, meetings, events, members, local, canEdit, canAgenda, canFlyer } = useClub();
  const [meetingDialog, setMeetingDialog] = useState(false);
  const [eventDialog, setEventDialog] = useState<{ open: boolean; prefill?: EventDraft | null }>({ open: false });
  const [flyerOpen, setFlyerOpen] = useState(false);

  const todayStr = toDateStr(new Date());
  const upcoming = useMemo(() => events.filter(e => e.event_date >= todayStr).slice(0, 5), [events, todayStr]);
  const nextMeeting = useMemo(() => {
    if (summary?.nextMeeting) return summary.nextMeeting;
    return meetings.filter(m => m.status === 'agendada' || m.status === 'em_andamento').sort((a, b) => a.scheduled_at.localeCompare(b.scheduled_at))[0] || null;
  }, [summary, meetings]);
  const liveMeeting = meetings.find(m => m.status === 'em_andamento');
  const stats = summary ?? {
    activeMembers: members.filter(m => m.active).length,
    meetingsScheduled: meetings.filter(m => m.status === 'agendada').length,
    upcomingEvents: upcoming.length, meetingsLive: meetings.filter(m => m.status === 'em_andamento').length,
  };

  const onExtracted = (ex: Extraction, flyerId: string) => {
    setEventDialog({ open: true, prefill: { title: ex.title, kind: ex.kind, location: ex.location, event_date: ex.event_date || todayStr, start_time: ex.start_time, end_time: ex.end_time, description: ex.description, source: 'ia', flyer_id: flyerId } });
  };

  return (
    <div className="animate-fade-up grid gap-5">
      <section className="panel ember-border relative overflow-hidden p-6 sm:p-8">
        <div className="pointer-events-none absolute -top-16 -right-10 size-64 rounded-full bg-blood/20 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-20 left-1/3 size-56 rounded-full bg-amber/10 blur-3xl" />
        <div className="relative flex flex-col items-start gap-6 sm:flex-row sm:items-center">
          <img src="/emblem.webp" alt="Emblema do Carniceiros Moto Clube" width={132} height={132} className="ember size-28 shrink-0 drop-shadow-[0_8px_24px_rgba(216,54,42,0.35)] sm:size-32" />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-blood/40 bg-blood/10 px-2.5 py-0.5 text-xs font-bold uppercase tracking-widest text-blood-bright"><Flame className="size-3" /> Moto Clube</span>
              {local && <span className="rounded-full border border-amber/40 bg-amber/10 px-2.5 py-0.5 text-xs font-semibold text-amber">Modo local · dados de exemplo</span>}
            </div>
            <h1 className="mt-2 font-display text-5xl leading-[0.9] text-bone sm:text-6xl">CARNICEIROS <span className="text-gradient-fire">MC</span></h1>
            <p className="mt-2 max-w-xl text-sm text-muted-foreground sm:text-base">A central do clube: reuniões com ata, pauta e chamada de presença, agenda de eventos no calendário e leitura de panfletos com IA.</p>
            {(canEdit || canAgenda || canFlyer) && (
              <div className="mt-4 flex flex-wrap gap-2">
                {canEdit && <Button onClick={() => setMeetingDialog(true)}><Plus className="size-4" /> Nova reunião</Button>}
                {canFlyer && <Button variant="outline" onClick={() => setFlyerOpen(true)}><Sparkles className="size-4 text-amber" /> Ler panfleto com IA</Button>}
                {canAgenda && <Button variant="outline" onClick={() => setEventDialog({ open: true })}><CalendarPlus className="size-4" /> Novo evento</Button>}
              </div>
            )}
          </div>
        </div>
      </section>

      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Membros ativos" value={stats.activeMembers} hue="var(--amber)" icon={<Users className="size-5" />} />
        <Stat label="Reuniões agendadas" value={stats.meetingsScheduled} hue="var(--steel)" icon={<Gavel className="size-5" />} />
        <Stat label="Eventos futuros" value={stats.upcomingEvents} hue="var(--magenta)" icon={<CalendarDays className="size-5" />} />
        <Stat label="Ao vivo agora" value={stats.meetingsLive} hue="var(--blood)" icon={<Radio className="size-5" />} />
      </section>

      <div className="grid gap-5 lg:grid-cols-2">
        <section className="panel p-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-display text-xl text-bone">Próxima reunião</h2>
            <Button variant="ghost" size="sm" onClick={() => onNavigate('reunioes')}>Ver todas <ChevronRight className="size-4" /></Button>
          </div>
          {nextMeeting ? (
            <div className="rounded-xl border border-border bg-muted/30 p-4">
              <div className="flex flex-wrap items-center gap-2">
                <KindTag kind={nextMeeting.kind} />
                <Pill hue={MEETING_STATUS_META[nextMeeting.status as keyof typeof MEETING_STATUS_META].hue} pulse={nextMeeting.status === 'em_andamento'}>{MEETING_STATUS_META[nextMeeting.status as keyof typeof MEETING_STATUS_META].label}</Pill>
              </div>
              <h3 className="mt-2 font-display text-2xl text-bone">{nextMeeting.title}</h3>
              <div className="mt-1.5 flex items-center gap-1.5 text-sm text-muted-foreground"><Clock className="size-4" />{fmtDateTime(nextMeeting.scheduled_at)}</div>
              <Button className="mt-4 w-full" onClick={() => onOpenMeeting(nextMeeting.id)}>{nextMeeting.status === 'em_andamento' ? 'Entrar na reunião ao vivo' : 'Abrir reunião'} <ChevronRight className="size-4" /></Button>
            </div>
          ) : (
            <EmptyState icon={<Gavel className="size-6" />} title="Nenhuma reunião marcada" hint={canEdit ? 'Agende o próximo encontro do clube.' : 'O administrador ainda não agendou uma reunião.'} action={canEdit ? <Button onClick={() => setMeetingDialog(true)}><Plus className="size-4" /> Nova reunião</Button> : undefined} />
          )}
          {liveMeeting && nextMeeting?.id !== liveMeeting.id && (
            <button onClick={() => onOpenMeeting(liveMeeting.id)} className="mt-3 flex w-full items-center gap-2 rounded-lg border border-blood/50 bg-blood/10 px-3 py-2 text-left text-sm text-bone">
              <span className="live-dot size-2 rounded-full bg-blood" /> Reunião ao vivo: {liveMeeting.title} <ChevronRight className="ml-auto size-4" />
            </button>
          )}
        </section>

        <section className="panel p-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-display text-xl text-bone">Próximos eventos</h2>
            <Button variant="ghost" size="sm" onClick={() => onNavigate('agenda')}>Agenda <ChevronRight className="size-4" /></Button>
          </div>
          {upcoming.length === 0
            ? <EmptyState icon={<CalendarDays className="size-6" />} title="Agenda livre" hint={canFlyer ? 'Envie o panfleto de uma festa que a IA adiciona à agenda.' : 'Nenhum evento futuro na agenda.'} action={canFlyer ? <Button variant="outline" onClick={() => setFlyerOpen(true)}><Sparkles className="size-4 text-amber" /> Ler panfleto</Button> : undefined} />
            : <div className="grid gap-2">
                {upcoming.map((e: ClubEvent) => (
                  <button key={e.id} onClick={() => onNavigate('agenda')} className="flex items-center gap-3 rounded-lg border border-border bg-muted/20 p-2.5 text-left transition-colors hover:border-amber/40">
                    <div className="grid w-12 shrink-0 place-items-center rounded-lg border border-border bg-muted/40 py-1">
                      <span className="font-display text-lg leading-none" style={{ color: kindHue(e.kind) }}>{parseDateStr(e.event_date).getDate()}</span>
                      <span className="text-[10px] uppercase text-muted-foreground">{parseDateStr(e.event_date).toLocaleDateString('pt-BR', { month: 'short' })}</span>
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-semibold text-bone">{e.title}</div>
                      <div className="truncate text-xs text-muted-foreground">{relativeDay(e.event_date)}{e.start_time ? ` · ${e.start_time}` : ''}{e.location ? ` · ${e.location}` : ''}</div>
                    </div>
                    {e.source === 'ia' && <Sparkles className="size-4 shrink-0 text-violet" />}
                  </button>
                ))}
              </div>}
        </section>
      </div>

      <MeetingDialog open={meetingDialog} onOpenChange={setMeetingDialog} onCreated={(m: Meeting) => onOpenMeeting(m.id)} />
      <EventDialog open={eventDialog.open} onOpenChange={v => setEventDialog(d => ({ ...d, open: v }))} prefill={eventDialog.prefill} />
      <FlyerDialog open={flyerOpen} onOpenChange={setFlyerOpen} onExtracted={onExtracted} allowManual={canAgenda} onManual={() => { setFlyerOpen(false); setEventDialog({ open: true }); }} />
    </div>
  );
}