import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { CalendarDays, CalendarPlus, Check, ChevronRight, Clock, Flag, Gavel, LayoutDashboard, LayoutGrid, List, MapPin, Plus, Radio, Smartphone, Sparkles, Trophy, Wallet, Wine, X, Zap } from 'lucide-react';
import { useClub } from '@/store';
import type { ClubEvent, Extraction, Meeting, MensalidadeStatus, MinhaMensalidade, RankingItem } from '@/types';
import { MENSALIDADE_STATUS_META, brl, competenciaLabel, fmtTime, kindHue, parseDateStr, relativeDay, rsvpLocked, toDateStr } from '@/lib/format';
import { isNativeApp, isStandalone } from '@/lib/device';
import { Button } from '@/components/ui/button';
import { EmptyState, FiadoStatusPill, KindTag, Pill, Spinner } from '@/components/common';
import { MeetingDialog } from '@/components/MeetingDialog';
import { EventDialog, type EventDraft } from '@/components/EventDialog';
import { FlyerDialog } from '@/components/FlyerDialog';
import { PresenceReasonDialog } from '@/components/PresenceReasonDialog';
import { cn } from '@/lib/utils';

type Proximo = { id: string; title: string; kind: string; date: string; time: string | null; location: string | null; encontro: string; isMeeting: boolean };
const DIAS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
const MES_CURTO = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const MES_LONGO = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
// Marca do ranking: os três primeiros ganham cor de pódio, o resto fica na tinta discreta da lista.
const POSICAO_HUE = ['var(--amber-bright)', 'var(--tan)', 'var(--steel)'];
const qtd = (n: number, um: string, mais: string) => `${n} ${n === 1 ? um : mais}`;
const diaCurta = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
// O que cada status da mensalidade significa para quem paga, não para quem lança.
const MENSALIDADE_APOIO: Record<MensalidadeStatus, string> = {
  pago: 'quitada neste mês',
  pendente: 'ainda não lançada pela tesouraria',
  atrasado: 'passou do mês, acerte na tesouraria',
  isento: 'você está isento nesta competência',
};

// Quatro formatos do mesmo conteúdo: o integrante escolhe como quer ver o painel e a escolha fica no aparelho.
type LayoutPainel = 'resumo' | 'cartoes' | 'lista' | 'essencial';
const LAYOUT_KEY = 'painel.layout';
const LAYOUTS: { id: LayoutPainel; rotulo: string; icone: ReactNode }[] = [
  { id: 'resumo', rotulo: 'Resumo', icone: <LayoutDashboard className="size-3.5" /> },
  { id: 'cartoes', rotulo: 'Cartões', icone: <LayoutGrid className="size-3.5" /> },
  { id: 'lista', rotulo: 'Lista', icone: <List className="size-3.5" /> },
  { id: 'essencial', rotulo: 'Essencial', icone: <Zap className="size-3.5" /> },
];
const lerLayout = (): LayoutPainel => {
  try { const v = localStorage.getItem(LAYOUT_KEY); return LAYOUTS.some(l => l.id === v) ? (v as LayoutPainel) : 'cartoes'; }
  catch { return 'cartoes'; }
};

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

function LinhaAgenda({ p, onIr }: { p: Proximo; onIr: (v: 'reunioes' | 'agenda') => void }) {
  return (
    <li>
      <button onClick={() => onIr(p.isMeeting ? 'reunioes' : 'agenda')} className="flex w-full items-center gap-3 rounded-xl border border-border bg-muted/20 p-2.5 text-left transition-colors hover:border-amber/40">
        <span className="w-1 self-stretch rounded-full" style={{ background: kindHue(p.kind), minHeight: 44 }} />
        <span className="w-10 shrink-0 text-center">
          <span className="block font-display text-2xl leading-none" style={{ color: kindHue(p.kind) }}>{parseDateStr(p.date).getDate()}</span>
          <span className="block text-[10px] uppercase tracking-wide text-muted-foreground">{MES_CURTO[parseDateStr(p.date).getMonth()]}</span>
        </span>
        <span className="min-w-0 flex-1">
          <span className="line-clamp-2 text-sm font-semibold leading-snug text-bone">{p.title}</span>
          <span className="mt-0.5 block truncate text-xs text-muted-foreground">
            {p.isMeeting ? 'Reunião · ' : ''}{relativeDay(p.date)}{p.time ? ` · ${p.time}` : ''}{p.location ? ` · ${p.location}` : ''}
          </span>
        </span>
        <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
      </button>
    </li>
  );
}

// A ficha financeira do integrante: mesma régua no resumo, nos cartões e na lista densa.
// A régua do cartão segue a largura do próprio cartão (@container): dentro da grade de cartões o cartão tem
// metade da tela, e dividir por 640px de viewport deixava a etiqueta e a pílula em cima da coluna ao lado.
function Situacao({ minhaMensalidade, minhaFicha, legenda, carregando, onNavigate }: {
  minhaMensalidade: MinhaMensalidade | null; minhaFicha: { saldo_cents: number; lancamentos: unknown[] } | null;
  legenda: string | null; carregando: boolean; onNavigate: (v: 'mensalidade' | 'fiado') => void;
}) {
  return (
    <div className="grid @xl:grid-cols-2">
      <button onClick={() => onNavigate('mensalidade')} className="grid content-start gap-2 border-b border-border p-4 text-left transition-colors hover:bg-accent @xl:border-b-0 @xl:border-r">
        <span className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
          <span className="inline-flex min-w-0 items-center gap-1.5 text-[11px] font-bold uppercase tracking-widest text-muted-foreground"><Wallet className="size-3.5" /> Mensalidade</span>
          {minhaMensalidade && <Pill hue={MENSALIDADE_STATUS_META[minhaMensalidade.status].hue}>{MENSALIDADE_STATUS_META[minhaMensalidade.status].label}</Pill>}
        </span>
        {minhaMensalidade ? (
          <>
            <span className="font-display text-4xl leading-none text-bone">R$ {brl(minhaMensalidade.valor_cents)}</span>
            <span className="text-xs text-muted-foreground">{competenciaLabel(minhaMensalidade.competencia)} · {MENSALIDADE_APOIO[minhaMensalidade.status]}</span>
          </>
        ) : <span className="text-sm text-muted-foreground">Nenhum integrante vinculado a este login.</span>}
      </button>

      <button onClick={() => onNavigate('fiado')} className="grid content-start gap-2 p-4 text-left transition-colors hover:bg-accent">
        <span className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
          <span className="inline-flex min-w-0 items-center gap-1.5 text-[11px] font-bold uppercase tracking-widest text-muted-foreground"><Wine className="size-3.5" /> Fiado</span>
          {minhaFicha && <FiadoStatusPill m={minhaFicha as never} />}
        </span>
        {minhaFicha ? (
          <>
            <span className="font-display text-4xl leading-none" style={{ color: minhaFicha.saldo_cents > 0 ? 'var(--blood-bright)' : 'var(--acid)' }}>
              R$ {brl(minhaFicha.saldo_cents)}
            </span>
            <span className="text-xs text-muted-foreground">{legenda}</span>
          </>
        ) : <span className="text-sm text-muted-foreground">{carregando ? 'Abrindo o caderno de fiados…' : 'Nada lançado no seu nome nesta competência.'}</span>}
      </button>
    </div>
  );
}

function RankingLinhas({ itens, meuId, euFora }: { itens: RankingItem[]; meuId: string | null; euFora: RankingItem | null }) {
  return (
    <ol>
      {itens.map((p, i) => (
        <li key={p.member_id} className={cn('flex items-center gap-3 px-4 py-2.5', i > 0 && 'border-t border-border/60', p.member_id === meuId && 'bg-blood/10')}>
          <span className="w-5 shrink-0 font-display text-lg leading-none tabular-nums" style={{ color: POSICAO_HUE[i] ?? 'var(--muted-foreground)' }}>{i + 1}</span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-semibold text-bone">{p.apelido ?? p.nome}</span>
            <span className="block truncate text-[11px] text-muted-foreground">
              {qtd(p.reunioes, 'reunião', 'reuniões')} · {qtd(p.eventos, 'evento', 'eventos')}
            </span>
          </span>
          <span className="shrink-0 font-display text-2xl leading-none tabular-nums text-bone">{p.total}</span>
        </li>
      ))}
      {euFora && (
        <li className="flex items-center gap-3 border-t border-dashed border-border bg-blood/10 px-4 py-2.5">
          <span className="w-5 shrink-0 font-display text-lg leading-none tabular-nums text-amber-bright">{itens.length + 1}</span>
          <span className="min-w-0 flex-1 truncate text-sm font-semibold text-bone">
            Você · {qtd(euFora.reunioes, 'reunião', 'reuniões')} e {qtd(euFora.eventos, 'evento', 'eventos')}
          </span>
          <span className="shrink-0 font-display text-2xl leading-none tabular-nums text-bone">{euFora.total}</span>
        </li>
      )}
    </ol>
  );
}

export function Dashboard({ onOpenMeeting, onNavigate }: { onOpenMeeting: (id: string) => void; onNavigate: (view: 'reunioes' | 'agenda' | 'membros' | 'instalar' | 'mensalidade' | 'fiado' | 'presencas') => void }) {
  const { summary, meetings, events, me, rsvps, local, canEdit, canAgenda, canFlyer, confirmPresence, cancelPresence, reloadRsvps, fiado, reloadFiado, ranking, reloadRanking } = useClub();
  const [meetingDialog, setMeetingDialog] = useState(false);
  const [eventDialog, setEventDialog] = useState<{ open: boolean; prefill?: EventDraft | null }>({ open: false });
  const [flyerOpen, setFlyerOpen] = useState(false);
  const [semIr, setSemIr] = useState<ClubEvent | null>(null);
  const [confirmando, setConfirmando] = useState(false);
  const [layout, setLayout] = useState<LayoutPainel>(lerLayout);

  useEffect(() => { void reloadRanking(); }, [reloadRanking]);
  // O painel resume a vida do integrante: ao entrar na tela, reê-se a chamada do clube e a própria ficha de fiado.
  useEffect(() => { if (!fiado) void reloadFiado(); }, [fiado, reloadFiado]);
  useEffect(() => { try { localStorage.setItem(LAYOUT_KEY, layout); } catch { /* aparelho sem armazenamento: vale só nesta sessão */ } }, [layout]);

  const hoje = new Date();
  const hojeStr = toDateStr(hoje);
  const liveMeeting = meetings.find(m => m.status === 'em_andamento') ?? null;
  const proximos = useMemo<Proximo[]>(() => [
    ...events.filter(e => e.event_date >= hojeStr).map(dataDoEvento),
    ...meetings.filter(m => m.status === 'agendada' && toDateStr(new Date(m.scheduled_at)) >= hojeStr).map(m => ({
      id: m.id, title: m.title, kind: m.kind, date: toDateStr(new Date(m.scheduled_at)), time: fmtTime(m.scheduled_at),
      location: m.location, encontro: '', isMeeting: true,
    })),
  ].sort((a, b) => a.date.localeCompare(b.date) || (a.time ?? '').localeCompare(b.time ?? '')), [events, meetings, hojeStr]);

  const destaque: Proximo = liveMeeting
    ? { id: liveMeeting.id, title: liveMeeting.title, kind: liveMeeting.kind, date: hojeStr, time: fmtTime(liveMeeting.started_at ?? liveMeeting.scheduled_at), location: liveMeeting.location, encontro: '', isMeeting: true }
    : proximos[0];
  // "Próximos 4" do painel: o destaque é o primeiro da fila, a lista abaixo mostra os três que vêm depois.
  const depois = proximos.filter(p => p.id !== destaque?.id).slice(0, 3);
  const proximoEvento = destaque && !destaque.isMeeting ? events.find(e => e.id === destaque.id) ?? null : null;
  const fechado = proximoEvento ? rsvpLocked(proximoEvento) : false;
  const meuRsvp = me?.member_id && proximoEvento ? rsvps.find(r => r.event_id === proximoEvento.id && r.member_id === me.member_id) : undefined;
  const vou = meuRsvp?.status === 'confirmado';
  const mostraPresenca = !!me?.member_id && !!proximoEvento && !fechado;

  // Situação financeira do próprio integrante: a mensalidade vem pronta do /api/me, a ficha de fiado do caderno.
  const meuId = me?.member_id ?? null;
  const minhaMensalidade = me?.minha_mensalidade ?? null;
  const minhaFicha = meuId ? fiado?.membros.find(f => f.member_id === meuId) ?? null : null;
  const fiadoLegenda = minhaFicha && fiado
    ? `${qtd(minhaFicha.lancamentos.length, 'lançamento', 'lançamentos')} em ${competenciaLabel(fiado.competencia)}${fiado.prazo ? ` · corte ${diaCurta(fiado.prazo.dia)}` : ''}`
    : null;
  const rotuloAgenda = proximos.length === 0 ? 'Agenda' : proximos.length === 1 ? 'Próximo evento' : `Próximos ${Math.min(4, proximos.length)} eventos`;
  const topRanking = ranking?.itens.slice(0, 5) ?? [];
  const euFora = ranking?.eu && ranking.eu.posicao > topRanking.length ? ranking.eu : null;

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

  const blocos = {
    situacao: (
      <section className="panel @container overflow-hidden">
        <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
          <h2 className="font-display text-xl text-bone">Minha situação</h2>
          {!meuId && <span className="text-[11px] uppercase tracking-widest text-muted-foreground">sem cadastro vinculado</span>}
        </div>
        <Situacao minhaMensalidade={minhaMensalidade} minhaFicha={minhaFicha} legenda={fiadoLegenda} carregando={!fiado} onNavigate={onNavigate} />
      </section>
    ),
    ranking: (
      <section className="panel overflow-hidden">
        <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
          <h2 className="inline-flex items-center gap-2 font-display text-xl text-bone"><Trophy className="size-4 text-amber" /> Ranking de presença</h2>
          <Button variant="ghost" size="sm" onClick={() => onNavigate('presencas')}>Ver histórico <ChevronRight className="size-4" /></Button>
        </div>
        {topRanking.length === 0
          ? <p className="px-4 py-6 text-center text-sm text-muted-foreground">{ranking ? 'Ainda não há chamada conferida no clube.' : 'Contando as presenças…'}</p>
          : <>
              <RankingLinhas itens={topRanking} meuId={meuId} euFora={euFora} />
              {ranking && (ranking.base.reunioes > 0 || ranking.base.eventos > 0) && (
                <p className="border-t border-border px-4 py-2.5 text-[11px] text-muted-foreground">
                  Contamos {qtd(ranking.base.reunioes, 'reunião', 'reuniões')} com chamada feita e {qtd(ranking.base.eventos, 'evento', 'evento')} conferido{ranking.base.eventos === 1 ? '' : 's'} na lista do bar.
                </p>
              )}
            </>}
      </section>
    ),
    depois: depois.length > 0 && <ol className="grid gap-2">{depois.map(e => <LinhaAgenda key={e.id} p={e} onIr={onNavigate} />)}</ol>,
    acoes: acoes.length > 0 && (
      <section className="grid gap-2" style={{ gridTemplateColumns: `repeat(${acoes.length}, minmax(0, 1fr))` }}>
        {acoes.map(a => (
          <button key={a.rotulo} onClick={a.abrir} className="panel flex min-h-11 items-center justify-center gap-2 px-4 py-3 text-sm font-semibold text-bone transition-colors hover:border-amber/50 active:bg-accent">
            {a.icone} {a.rotulo}
          </button>
        ))}
      </section>
    ),
    numeros: (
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
    ),
    instalar: !isStandalone() && !isNativeApp() && (
      <section className="panel flex flex-col gap-3 border-amber/40 bg-amber/10 p-4 sm:flex-row sm:items-center">
        <Smartphone className="size-5 shrink-0 text-amber" />
        <div className="min-w-0 flex-1 text-sm text-bone">
          <strong className="font-display text-base">Central no seu celular.</strong> Instale como app para abrir em tela cheia,
          com o ícone do clube, e manter o login.
        </div>
        <Button size="sm" variant="outline" className="self-start sm:self-auto" onClick={() => onNavigate('instalar')}>Como instalar <ChevronRight className="size-4" /></Button>
      </section>
    ),
  };

  return (
    <div className="animate-fade-up grid gap-5">
      <div className="grid gap-1.5">
        <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.25em] text-blood-bright">
          <span className="h-px w-5 bg-blood/60" aria-hidden /> Meu painel
        </div>
        <p className="text-sm text-muted-foreground">
          {primeiroNome ? <>{saudacao}, <span className="font-semibold text-bone">{primeiroNome}</span> · </> : null}
          <span>{dataDeHoje.charAt(0).toUpperCase() + dataDeHoje.slice(1)}</span>
          {local && <span className="mt-1.5 block w-fit rounded-full border border-amber/40 px-2 py-0.5 text-xs font-semibold text-amber">dados de exemplo</span>}
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Formato do painel">
        <span className="mr-1 text-[11px] font-bold uppercase tracking-widest text-muted-foreground">Formato</span>
        {LAYOUTS.map(l => (
          <button key={l.id} onClick={() => setLayout(l.id)} aria-pressed={layout === l.id}
            className={cn('inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide transition-colors',
              layout === l.id ? 'border-amber/60 bg-amber/15 text-amber' : 'border-border text-muted-foreground hover:border-amber/40 hover:text-bone')}>
            {l.icone}{l.rotulo}
          </button>
        ))}
      </div>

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

      {layout === 'resumo' && (
        <>
          <section className="grid gap-3">
            <div className="flex items-center justify-between gap-3">
              <h2 className="font-display text-xl text-bone">{rotuloAgenda}</h2>
              <Button variant="ghost" size="sm" onClick={() => onNavigate('agenda')}>Ver agenda <ChevronRight className="size-4" /></Button>
            </div>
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
            {blocos.depois}
          </section>
          {blocos.situacao}
          {blocos.ranking}
          {blocos.acoes}
          {blocos.numeros}
          {blocos.instalar}
        </>
      )}

      {layout === 'cartoes' && (
        <>
          <section className="grid gap-3 sm:grid-cols-2">
            <section className="panel ember-border relative overflow-hidden p-4">
              <span className="absolute inset-y-0 left-0 w-1.5" style={{ background: destaque ? kindHue(destaque.kind) : 'var(--border)' }} />
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-[11px] font-bold uppercase tracking-widest text-muted-foreground">{destaque ? 'Próximo' : 'Agenda'}</h2>
                <Button variant="ghost" size="sm" onClick={() => onNavigate('agenda')}>Agenda <ChevronRight className="size-4" /></Button>
              </div>
              {destaque ? (
                <>
                  <div className="mt-2 flex items-center gap-3">
                    <span className="w-12 shrink-0 text-center">
                      <span className="block font-display text-4xl leading-none" style={{ color: kindHue(destaque.kind) }}>{parseDateStr(destaque.date).getDate()}</span>
                      <span className="block text-[10px] uppercase tracking-wide text-muted-foreground">{MES_CURTO[parseDateStr(destaque.date).getMonth()]}</span>
                    </span>
                    <span className="min-w-0 flex-1">
                      <KindTag kind={destaque.kind} />
                      <span className="mt-1 block font-display text-lg leading-tight text-bone">{destaque.title}</span>
                      <span className="block truncate text-xs text-muted-foreground">{relativeDay(destaque.date)}{destaque.time ? ` · ${destaque.time}` : ''}</span>
                    </span>
                  </div>
                  <div className="mt-3 flex items-center justify-between gap-3 border-t border-dashed border-tan/40 pt-3">
                    <Hodometro dias={diasAte(destaque.date, hoje)} />
                    <Button size="sm" variant="outline" onClick={() => onNavigate(destaque.isMeeting ? 'reunioes' : 'agenda')}>
                      Abrir <ChevronRight className="size-4" />
                    </Button>
                  </div>
                </>
              ) : <p className="mt-3 text-sm text-muted-foreground">Nada marcado por enquanto.</p>}
            </section>

            {blocos.situacao}

            <section className="panel overflow-hidden">
              <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
                <h2 className="inline-flex items-center gap-2 font-display text-lg text-bone"><Trophy className="size-4 text-amber" /> Top 3</h2>
                <Button variant="ghost" size="sm" onClick={() => onNavigate('presencas')}>Histórico <ChevronRight className="size-4" /></Button>
              </div>
              {topRanking.length === 0
                ? <p className="px-4 py-6 text-center text-sm text-muted-foreground">{ranking ? 'Sem chamada conferida.' : 'Contando…'}</p>
                : <RankingLinhas itens={topRanking.slice(0, 3)} meuId={meuId} euFora={null} />}
            </section>

            <section className="panel overflow-hidden">
              <div className="marca-passo h-1.5" aria-hidden />
              <div className="grid grid-cols-2">
                {numeros.map((n, i) => (
                  <button key={n.rotulo} onClick={() => onNavigate(n.ir)}
                    className={cn('flex flex-col gap-1 border-border px-4 py-3 text-left transition-colors hover:bg-accent', i % 2 === 1 && 'border-l', i >= 2 && 'border-t')}>
                    <span className="text-[11px] font-bold uppercase tracking-widest text-muted-foreground">{n.rotulo}</span>
                    <span className="font-display text-3xl leading-none text-bone">{n.valor}</span>
                  </button>
                ))}
              </div>
            </section>
          </section>
          {blocos.depois}
          {blocos.acoes}
          {blocos.instalar}
        </>
      )}

      {layout === 'lista' && (
        <>
          <section className="panel overflow-hidden">
            <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-2.5">
              <h2 className="font-display text-lg text-bone">{rotuloAgenda}</h2>
              <Button variant="ghost" size="sm" onClick={() => onNavigate('agenda')}>Ver agenda <ChevronRight className="size-4" /></Button>
            </div>
            {destaque ? (
              <button onClick={() => onNavigate(destaque.isMeeting ? 'reunioes' : 'agenda')} className="flex w-full items-center gap-3 border-b border-border/60 px-4 py-3 text-left transition-colors hover:bg-accent">
                <span className="w-10 shrink-0 text-center">
                  <span className="block font-display text-2xl leading-none" style={{ color: kindHue(destaque.kind) }}>{parseDateStr(destaque.date).getDate()}</span>
                  <span className="block text-[10px] uppercase tracking-wide text-muted-foreground">{MES_CURTO[parseDateStr(destaque.date).getMonth()]}</span>
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[11px] font-bold uppercase tracking-widest text-muted-foreground">Próximo</span>
                  <span className="block truncate text-sm font-semibold text-bone">{destaque.title}</span>
                  <span className="block truncate text-xs text-muted-foreground">{relativeDay(destaque.date)}{destaque.time ? ` · ${destaque.time}` : ''}{destaque.location ? ` · ${destaque.location}` : ''}</span>
                </span>
                <span className="shrink-0 text-right">
                  <span className="block font-display text-2xl leading-none text-amber-bright">{diasAte(destaque.date, hoje) > 1 ? diasAte(destaque.date, hoje) : diasAte(destaque.date, hoje) === 1 ? 1 : 0}</span>
                  <span className="block text-[10px] uppercase tracking-wide text-muted-foreground">dias</span>
                </span>
                <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
              </button>
            ) : <p className="px-4 py-4 text-center text-sm text-muted-foreground">Agenda livre.</p>}
            {depois.map(e => (
              <button key={e.id} onClick={() => onNavigate(e.isMeeting ? 'reunioes' : 'agenda')} className="flex w-full items-center gap-3 border-b border-border/60 px-4 py-2.5 text-left transition-colors hover:bg-accent">
                <span className="w-10 shrink-0 text-center">
                  <span className="block font-display text-xl leading-none" style={{ color: kindHue(e.kind) }}>{parseDateStr(e.date).getDate()}</span>
                  <span className="block text-[10px] uppercase tracking-wide text-muted-foreground">{MES_CURTO[parseDateStr(e.date).getMonth()]}</span>
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold text-bone">{e.title}</span>
                  <span className="block truncate text-xs text-muted-foreground">{e.isMeeting ? 'Reunião · ' : ''}{relativeDay(e.date)}{e.time ? ` · ${e.time}` : ''}</span>
                </span>
                <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
              </button>
            ))}
            <div className="flex items-center justify-between gap-2 bg-muted/30 px-4 py-2">
              <span className="text-[11px] font-bold uppercase tracking-widest text-muted-foreground">Minha situação</span>
              {!meuId && <span className="text-[11px] text-muted-foreground">sem cadastro vinculado</span>}
            </div>
            <button onClick={() => onNavigate('mensalidade')} className="flex w-full items-center justify-between gap-3 border-b border-border/60 px-4 py-2.5 text-left transition-colors hover:bg-accent">
              <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-bone"><Wallet className="size-4 text-muted-foreground" /> Mensalidade · {minhaMensalidade ? competenciaLabel(minhaMensalidade.competencia) : '—'}</span>
              <span className="flex shrink-0 items-center gap-2">
                {minhaMensalidade && <Pill hue={MENSALIDADE_STATUS_META[minhaMensalidade.status].hue}>{MENSALIDADE_STATUS_META[minhaMensalidade.status].label}</Pill>}
                <span className="font-display text-xl leading-none text-bone">{minhaMensalidade ? `R$ ${brl(minhaMensalidade.valor_cents)}` : '—'}</span>
              </span>
            </button>
            <button onClick={() => onNavigate('fiado')} className="flex w-full items-center justify-between gap-3 border-b border-border/60 px-4 py-2.5 text-left transition-colors hover:bg-accent">
              <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-bone"><Wine className="size-4 text-muted-foreground" /> Fiado {fiadoLegenda ? `· ${fiadoLegenda}` : ''}</span>
              <span className="flex shrink-0 items-center gap-2">
                {minhaFicha && <FiadoStatusPill m={minhaFicha} />}
                <span className="font-display text-xl leading-none" style={{ color: minhaFicha && minhaFicha.saldo_cents > 0 ? 'var(--blood-bright)' : 'var(--acid)' }}>
                  {minhaFicha ? `R$ ${brl(minhaFicha.saldo_cents)}` : 'R$ 0,00'}
                </span>
              </span>
            </button>
            <div className="flex items-center justify-between gap-2 bg-muted/30 px-4 py-2">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-widest text-muted-foreground"><Trophy className="size-3.5" /> Ranking de presença</span>
              <Button variant="ghost" size="sm" onClick={() => onNavigate('presencas')}>Ver histórico <ChevronRight className="size-4" /></Button>
            </div>
            {topRanking.length === 0
              ? <p className="px-4 py-4 text-center text-sm text-muted-foreground">{ranking ? 'Sem chamada conferida.' : 'Contando as presenças…'}</p>
              : <RankingLinhas itens={topRanking} meuId={meuId} euFora={euFora} />}
          </section>
          {blocos.acoes}
          {blocos.numeros}
        </>
      )}

      {layout === 'essencial' && (
        <>
          <section className="panel overflow-hidden">
            <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-2.5">
              <h2 className="text-[11px] font-bold uppercase tracking-widest text-muted-foreground">Próximo</h2>
              <Button variant="ghost" size="sm" onClick={() => onNavigate('agenda')}>Ver agenda <ChevronRight className="size-4" /></Button>
            </div>
            {destaque ? (
              <div className="grid gap-2 px-4 py-4">
                <span className="font-display text-2xl leading-tight text-bone">{destaque.title}</span>
                <span className="text-sm text-muted-foreground">
                  {parseDateStr(destaque.date).getDate()} de {MES_LONGO[parseDateStr(destaque.date).getMonth()]} · {relativeDay(destaque.date)}{destaque.time ? ` · ${destaque.time}` : ''}
                </span>
                <div className="mt-1"><Hodometro dias={diasAte(destaque.date, hoje)} /></div>
              </div>
            ) : <p className="px-4 py-4 text-sm text-muted-foreground">Nada marcado por enquanto.</p>}
          </section>

          <section className="panel grid grid-cols-2 overflow-hidden">
            <button onClick={() => onNavigate('mensalidade')} className="grid content-start justify-items-start gap-1 border-r border-border px-4 py-4 text-left transition-colors hover:bg-accent">
              <span className="text-[11px] font-bold uppercase tracking-widest text-muted-foreground">Mensalidade</span>
              <span className="font-display text-3xl leading-none text-bone">{minhaMensalidade ? `R$ ${brl(minhaMensalidade.valor_cents)}` : '—'}</span>
              {minhaMensalidade && <Pill hue={MENSALIDADE_STATUS_META[minhaMensalidade.status].hue}>{MENSALIDADE_STATUS_META[minhaMensalidade.status].label}</Pill>}
            </button>
            <button onClick={() => onNavigate('fiado')} className="grid content-start justify-items-start gap-1 px-4 py-4 text-left transition-colors hover:bg-accent">
              <span className="text-[11px] font-bold uppercase tracking-widest text-muted-foreground">Fiado</span>
              <span className="font-display text-3xl leading-none" style={{ color: minhaFicha && minhaFicha.saldo_cents > 0 ? 'var(--blood-bright)' : 'var(--acid)' }}>
                {minhaFicha ? `R$ ${brl(minhaFicha.saldo_cents)}` : 'R$ 0,00'}
              </span>
              {minhaFicha && <FiadoStatusPill m={minhaFicha} />}
            </button>
          </section>

          <section className="panel flex items-center justify-between gap-3 px-4 py-3">
            <span className="inline-flex items-center gap-2 text-sm font-semibold text-bone"><Trophy className="size-4 text-amber" /> Sua posição no ranking</span>
            {ranking?.eu
              ? <span className="font-display text-2xl leading-none text-amber-bright">Nº {ranking.eu.posicao} · {ranking.eu.total} pts</span>
              : <span className="text-xs text-muted-foreground">{ranking ? 'Ainda sem chamada conferida.' : 'Contando as presenças…'}</span>}
          </section>

          {acoes.length > 0 && (
            <section className="flex flex-wrap gap-2">
              {acoes.map(a => (
                <Button key={a.rotulo} variant="outline" size="sm" onClick={a.abrir}>{a.icone} {a.rotulo}</Button>
              ))}
            </section>
          )}
        </>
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
