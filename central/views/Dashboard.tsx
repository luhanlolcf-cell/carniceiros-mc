import { useEffect, useMemo, useState } from 'react';
import { CalendarDays, CalendarPlus, Check, ChevronRight, Clock, Flag, Gavel, MapPin, Plus, Radio, Smartphone, Sparkles, X } from 'lucide-react';
import { useClub } from '@/store';
import type { ClubEvent, Extraction, Meeting } from '@/types';
import { fmtTime, kindHue, parseDateStr, relativeDay, rsvpLocked, toDateStr } from '@/lib/format';
import { isNativeApp, isStandalone } from '@/lib/device';
import { Button } from '@/components/ui/button';
import { EmptyState, KindTag, Pill, Spinner } from '@/components/common';
import { MeetingDialog } from '@/components/MeetingDialog';
import { EventDialog, type EventDraft } from '@/components/EventDialog';
import { FlyerDialog } from '@/components/FlyerDialog';
import { PresenceReasonDialog } from '@/components/PresenceReasonDialog';
import { cn } from '@/lib/utils';

type Proximo = { id: string; title: string; kind: string; date: string; time: string | null; location: string | null; encontro: string; isMeeting: boolean };
const DIAS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
const MES_CURTO = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const MES_LONGO = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

const dataDoEvento = (e: ClubEvent): Proximo => ({
  id: e.id, title: e.title, kind: e.kind, date: e.event_date, time: e.start_time, location: e.location,
  encontro: [e.meetup_time, e.meetup_location].filter(Boolean).join(' · '), isMeeting: false,
});

// Quantos dias faltam para a data, contados de meia-noite a meia-noite no fuso do aparelho.
function diasAte(date: string, hoje: Date): number {
  const inicio = new Date(hoje); inicio.setHours(0, 0, 0, 0);
  return Math.round((parseDateStr(date).getTime() - inicio.getTime()) / 86_400_000);
}

// Rodinhas de hodômetro: cada dígito sobe de dentro da sua janela.
function Hodometro({ dias }: { dias: number }) {
  if (dias <= 0) return <span className="font-display text-3xl leading-none text-amber-bright sm:text-4xl">É hoje</span>;
  if (dias === 1) return <span className="font-display text-3xl leading-none text-amber-bright sm:text-4xl">Amanhã</span>;
  return (
    <span className="flex items-baseline gap-2">
      {String(dias).split('').map((d, i, todos) => (
        <span key={todos.length - i} className="odo-janela"><span className="odo-digito" style={{ animationDelay: `${i * 70}ms` }}>{d}</span></span>
      ))}
      <span className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">dias</span>
    </span>
  );
}

export function Dashboard({ onOpenMeeting, onNavigate }: { onOpenMeeting: (id: string) => void; onNavigate: (view: 'reunioes' | 'agenda' | 'membros' | 'instalar') => void }) {
  const { summary, meetings, events, me, rsvps, local, canEdit, canAgenda, canFlyer, confirmPresence, cancelPresence, reloadRsvps } = useClub();
  const [meetingDialog, setMeetingDialog] = useState(false);
  const [eventDialog, setEventDialog] = useState<{ open: boolean; prefill?: EventDraft | null }>({ open: false });
  const [flyerOpen, setFlyerOpen] = useState(false);
  const [semIr, setSemIr] = useState<ClubEvent | null>(null);
  const [confirmando, setConfirmando] = useState(false);

  useEffect(() => { void reloadRsvps(); }, [reloadRsvps]);

  const hoje = new Date();
  const hojeStr = toDateStr(hoje);
  const liveMeeting = meetings.find(m => m.status === 'em_andamento') ?? null;
  const proximos = useMemo<Proximo[]>(() => [
    ...events.filter(e => e.event_date >= hojeStr).map(dataDoEvento),
    ...meetings.filter(m => m.status === 'agendada').map(m => ({
      id: m.id, title: m.title, kind: m.kind, date: toDateStr(new Date(m.scheduled_at)), time: fmtTime(m.scheduled_at),
      location: m.location, encontro: '', isMeeting: true,
    })),
  ].sort((a, b) => a.date.localeCompare(b.date) || (a.time ?? '').localeCompare(b.time ?? '')), [events, meetings, hojeStr]);

  const destaque: Proximo = liveMeeting
    ? { id: liveMeeting.id, title: liveMeeting.title, kind: liveMeeting.kind, date: hojeStr, time: fmtTime(liveMeeting.started_at ?? liveMeeting.scheduled_at), location: liveMeeting.location, encontro: '', isMeeting: true }
    : proximos[0];
  const agenda = proximos.filter(p => p.id !== destaque?.id).slice(0, 5);
  const proximoEvento = destaque && !destaque.isMeeting ? events.find(e => e.id === destaque.id) ?? null : null;
  const fechado = proximoEvento ? rsvpLocked(proximoEvento) : false;
  const meuRsvp = me?.member_id && proximoEvento ? rsvps.find(r => r.event_id === proximoEvento.id && r.member_id === me.member_id) : undefined;
  const vou = meuRsvp?.status === 'confirmado';
  const mostraPresenca = !!me?.member_id && !!proximoEvento && !fechado;

  const stats = summary ?? {
    activeMembers: 0, meetingsDone: meetings.filter(m => m.status === 'encerrada').length,
    meetingsScheduled: meetings.filter(m => m.status === 'agendada').length, upcomingEvents: proximos.length,
  };

  const confirmar = async () => {
    if (!proximoEvento) return;
    setConfirmando(true);
    try { await confirmPresence(proximoEvento.id); }
    catch { /* o store já exibe o erro */ }
    finally { setConfirmando(false); }
  };

  const onExtracted = (ex: Extraction, flyerId: string) => {
    setEventDialog({ open: true, prefill: { title: ex.title, kind: ex.kind, location: ex.location, event_date: ex.event_date || hojeStr, start_time: ex.start_time, end_time: ex.end_time, description: ex.description, source: 'ia', flyer_id: flyerId } });
  };

  const saudacao = hoje.getHours() < 12 ? 'Bom dia' : hoje.getHours() < 18 ? 'Boa tarde' : 'Boa noite';
  const primeiroNome = (me?.name ?? '').trim().split(/\s+/)[0];
  const dataDeHoje = `${DIAS[hoje.getDay()]}, ${hoje.getDate()} de ${MES_LONGO[hoje.getMonth()]}`;
  const acoes = [
    ...(canEdit ? [{ rotulo: 'Nova reunião', icone: <Gavel className="size-5" />, abrir: () => setMeetingDialog(true) }] : []),
    ...(canFlyer ? [{ rotulo: 'Ler panfleto', icone: <Sparkles className="size-5 text-amber" />, abrir: () => setFlyerOpen(true) }] : []),
    ...(canAgenda ? [{ rotulo: 'Novo evento', icone: <CalendarPlus className="size-5" />, abrir: () => setEventDialog({ open: true }) }] : []),
  ];
  const numeros = [
    { rotulo: 'Membros ativos', valor: stats.activeMembers, ir: 'membros' as const },
    { rotulo: 'Reuniões realizadas', valor: stats.meetingsDone, ir: 'reunioes' as const },
    { rotulo: 'Eventos na agenda', valor: stats.upcomingEvents, ir: 'agenda' as const },
    { rotulo: 'Reuniões marcadas', valor: stats.meetingsScheduled, ir: 'reunioes' as const },
  ];

  return (
    <div className="animate-fade-up grid gap-5">
      <p className="text-sm text-muted-foreground">
        {primeiroNome ? <>{saudacao}, <span className="font-semibold text-bone">{primeiroNome}</span> · </> : null}
        <span>{dataDeHoje.charAt(0).toUpperCase() + dataDeHoje.slice(1)}</span>
        {local && <span className="mt-1.5 block w-fit rounded-full border border-amber/40 px-2 py-0.5 text-xs font-semibold text-amber">dados de exemplo</span>}
      </p>

      {liveMeeting && (
        <button onClick={() => onOpenMeeting(liveMeeting.id)} className="live-strip flex w-full items-center gap-3 rounded-xl border border-blood/50 bg-blood/15 px-4 py-3 text-left text-bone">
          <span className="live-dot grid size-9 shrink-0 place-items-center rounded-full bg-blood"><Radio className="size-4" /></span>
          <span className="min-w-0 flex-1">
            <span className="block text-xs font-bold uppercase tracking-widest text-blood-bright">Reunião ao vivo agora</span>
            <span className="block truncate font-semibold">{liveMeeting.title}</span>
          </span>
          <span className="shrink-0 text-sm font-semibold text-blood-bright">Entrar</span>
        </button>
      )}

      {!destaque ? (
        <EmptyState icon={<CalendarDays className="size-6" />} title="Agenda livre"
          hint={canEdit || canAgenda ? 'Nada está marcado. Marque o próximo passeio ou reunião do clube.' : 'Nenhum passeio ou reunião está marcado por enquanto.'}
          action={acoes[0] ? <Button onClick={acoes[0].abrir}><Plus className="size-4" /> {acoes[0].rotulo}</Button> : undefined} />
      ) : (
        <section className="ingresso panel ember-border overflow-hidden">
          <span className="absolute inset-y-0 left-0 w-1.5" style={{ background: kindHue(destaque.kind) }} />
          <img src="/emblem.webp" alt="" aria-hidden className="pointer-events-none absolute -right-10 -top-9 size-44 opacity-[0.05] grayscale" />
          <div className="relative flex gap-4 p-4 pl-6 sm:gap-6 sm:p-6 sm:pl-8">
            <div className="w-[72px] shrink-0 text-center sm:w-24">
              <div className="font-display text-6xl leading-[0.85] sm:text-7xl" style={{ color: kindHue(destaque.kind) }}>{parseDateStr(destaque.date).getDate()}</div>
              <div className="mt-1 font-display text-lg uppercase leading-none tracking-widest text-bone">{MES_CURTO[parseDateStr(destaque.date).getMonth()]}</div>
              <div className="mt-1 text-xs capitalize text-muted-foreground">{DIAS[parseDateStr(destaque.date).getDay()]}</div>
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <KindTag kind={destaque.kind} />
                {destaque.isMeeting && liveMeeting && <Pill hue="var(--blood)" pulse>Ao vivo</Pill>}
                {proximoEvento?.source === 'ia' && <Pill hue="var(--violet)"><Sparkles className="size-3" /> IA</Pill>}
              </div>
              <h1 className="mt-2 font-display text-[2rem] leading-[0.95] text-bone sm:text-5xl">{destaque.title}</h1>
              <div className="mt-3 grid gap-1.5 text-sm text-muted-foreground">
                <span className="inline-flex items-center gap-1.5"><Clock className="size-4 shrink-0" />{relativeDay(destaque.date)}{destaque.time ? ` · ${destaque.time}` : ''}</span>
                {destaque.location && <span className="inline-flex items-center gap-1.5"><MapPin className="size-4 shrink-0" />{destaque.location}</span>}
                {destaque.encontro && <span className="inline-flex items-center gap-1.5 text-amber"><Flag className="size-4 shrink-0" />Encontro {destaque.encontro}</span>}
              </div>
            </div>
          </div>

          <div className="relative flex flex-wrap items-center justify-between gap-x-6 gap-y-4 border-t border-dashed border-tan/40 p-4 pl-6 sm:px-6 sm:pl-8">
            <div className="grid gap-1.5">
              <span className="text-[11px] font-bold uppercase tracking-widest text-muted-foreground">{liveMeeting ? 'Começou às' : 'Faltam'}</span>
              {liveMeeting ? <span className="font-display text-4xl leading-none text-blood-bright">{destaque.time}</span> : <Hodometro dias={diasAte(destaque.date, hoje)} />}
            </div>

            {destaque.isMeeting ? (
              <Button className="min-h-11 flex-1 sm:flex-none" onClick={() => onOpenMeeting(destaque.id)}>
                {liveMeeting ? 'Entrar na reunião' : 'Abrir reunião'} <ChevronRight className="size-4" />
              </Button>
            ) : mostraPresenca ? (
              <div className="flex flex-1 flex-wrap items-center gap-2 sm:flex-none">
                {vou && <Pill hue="var(--acid)"><Check className="size-3" /> Você vai</Pill>}
                {!vou && (
                  <Button className="min-h-11 flex-1 sm:flex-none" disabled={confirmando} onClick={() => void confirmar()}>
                    {confirmando ? <Spinner /> : <Check className="size-4" />} Vou estar presente
                  </Button>
                )}
                <Button variant={vou ? 'outline' : 'ghost'} className="min-h-11" disabled={confirmando} onClick={() => setSemIr(proximoEvento ?? null)}>
                  <X className="size-4" /> Não vou
                </Button>
              </div>
            ) : meuRsvp && (
              <div className="flex flex-wrap items-center gap-2">
                {vou && <Pill hue="var(--acid)"><Check className="size-3" /> Você vai</Pill>}
                {meuRsvp.status === 'ausente' && <Pill hue="var(--blood)"><X className="size-3" /> Você não vai</Pill>}
                <span className="text-xs font-bold uppercase tracking-wide text-amber">Avisos encerrados</span>
              </div>
            )}
          </div>
        </section>
      )}

      <section className="panel overflow-hidden">
        <div className="marca-passo h-1.5" aria-hidden />
        <div className="grid grid-cols-2 lg:grid-cols-4">
          {numeros.map((n, i) => (
            <button key={n.rotulo} onClick={() => onNavigate(n.ir)}
              className={cn('flex flex-col gap-1 border-border px-4 py-4 text-left transition-colors hover:bg-accent sm:px-5', i % 2 === 1 && 'border-l', i >= 2 && 'border-t', i > 0 && 'lg:border-l lg:border-t-0')}>
              <span className="text-[11px] font-bold uppercase tracking-widest text-muted-foreground">{n.rotulo}</span>
              <span className="font-display text-5xl leading-none text-bone">{n.valor}</span>
            </button>
          ))}
        </div>
      </section>

      {acoes.length > 0 && (
        <section className="grid gap-2" style={{ gridTemplateColumns: `repeat(${acoes.length}, minmax(0, 1fr))` }}>
          {acoes.map(a => (
            <button key={a.rotulo} onClick={a.abrir} className="panel flex min-h-11 items-center justify-center gap-2 px-4 py-3 text-sm font-semibold text-bone transition-colors hover:border-amber/50 active:bg-accent">
              {a.icone} {a.rotulo}
            </button>
          ))}
        </section>
      )}

      <section className="panel p-4 sm:p-5">
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 className="font-display text-xl text-bone">Na agenda</h2>
          <Button variant="ghost" size="sm" onClick={() => onNavigate('agenda')}>Ver agenda <ChevronRight className="size-4" /></Button>
        </div>
        {agenda.length === 0
          ? <p className="rounded-xl border border-dashed border-border px-4 py-6 text-center text-sm text-muted-foreground">
              {destaque ? 'Nada mais está marcado depois deste.' : 'Nenhum passeio ou reunião por enquanto.'}
            </p>
          : <ol className="grid gap-2">
              {agenda.map(e => (
                <li key={e.id}>
                  <button onClick={() => onNavigate(e.isMeeting ? 'reunioes' : 'agenda')} className="flex w-full items-center gap-3 rounded-xl border border-border bg-muted/20 p-2.5 text-left transition-colors hover:border-amber/40">
                    <span className="w-1 self-stretch rounded-full" style={{ background: kindHue(e.kind), minHeight: 44 }} />
                    <span className="w-10 shrink-0 text-center">
                      <span className="block font-display text-2xl leading-none" style={{ color: kindHue(e.kind) }}>{parseDateStr(e.date).getDate()}</span>
                      <span className="block text-[10px] uppercase tracking-wide text-muted-foreground">{MES_CURTO[parseDateStr(e.date).getMonth()]}</span>
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="line-clamp-2 text-sm font-semibold leading-snug text-bone">{e.title}</span>
                      <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                        {e.isMeeting ? 'Reunião · ' : ''}{relativeDay(e.date)}{e.time ? ` · ${e.time}` : ''}{e.location ? ` · ${e.location}` : ''}
                      </span>
                    </span>
                    <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
                  </button>
                </li>
              ))}
            </ol>}
      </section>

      {!isStandalone() && !isNativeApp() && (
        <section className="panel flex flex-col gap-3 border-amber/40 bg-amber/10 p-4 sm:flex-row sm:items-center">
          <Smartphone className="size-5 shrink-0 text-amber" />
          <div className="min-w-0 flex-1 text-sm text-bone">
            <strong className="font-display text-base">Central no seu celular.</strong> Instale como app para abrir em tela cheia,
            com o ícone do clube, e manter o login.
          </div>
          <Button size="sm" variant="outline" className="self-start sm:self-auto" onClick={() => onNavigate('instalar')}>Como instalar <ChevronRight className="size-4" /></Button>
        </section>
      )}

      <PresenceReasonDialog open={!!semIr} onOpenChange={v => !v && setSemIr(null)} meetingTitle={semIr?.title ?? ''}
        title="Avisar que não vai" description="O motivo é opcional e aparece para a liderança na conferência de presença."
        submitLabel="Registrar ausência" hint="o registro fica como ausente" required={false} destructive
        onSubmit={j => semIr ? cancelPresence(semIr.id, j || undefined) : undefined} />

      <MeetingDialog open={meetingDialog} onOpenChange={setMeetingDialog} onCreated={(m: Meeting) => onOpenMeeting(m.id)} />
      <EventDialog open={eventDialog.open} onOpenChange={v => setEventDialog(d => ({ ...d, open: v }))} prefill={eventDialog.prefill} />
      <FlyerDialog open={flyerOpen} onOpenChange={setFlyerOpen} onExtracted={onExtracted} allowManual={canAgenda} onManual={() => { setFlyerOpen(false); setEventDialog({ open: true }); }} />
    </div>
  );
}
