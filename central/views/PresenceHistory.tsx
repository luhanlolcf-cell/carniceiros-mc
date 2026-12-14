import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, CalendarDays, ClipboardCheck, Download, Search, Users } from 'lucide-react';
import { useClub } from '@/store';
import type { ClubEvent, EventRsvp } from '@/types';
import { cargoHue, eventStarted, fmtLongDateStr, memberLabel } from '@/lib/format';
import { entregarArquivo } from '@/lib/arquivo';
import { Avatar, EmptyState, KindTag, PageHeader, Pill } from '@/components/common';
import { EventChamadaDialog } from '@/components/EventChamadaDialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

type Falta = { event: ClubEvent; r: EventRsvp };

export function PresenceHistory({ onBack }: { onBack: () => void }) {
  const { events, rsvps, members, canChamada, reloadRsvps } = useClub();
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState<'membros' | 'eventos'>('membros');
  const [chamadaEvent, setChamadaEvent] = useState<ClubEvent | null>(null);

  useEffect(() => { void reloadRsvps(); }, [reloadRsvps]);

  const memberById = useMemo(() => new Map(members.map(m => [m.id, m])), [members]);
  const nomeDe = (id: string) => memberById.get(id)?.name ?? 'Membro removido';

  const past = useMemo(() => events
    .filter(e => eventStarted(e))
    .sort((a, b) => `${b.event_date} ${b.start_time ?? ''}`.localeCompare(`${a.event_date} ${a.start_time ?? ''}`)), [events]);

  const byEvent = useMemo(() => {
    const map = new Map<string, EventRsvp[]>();
    for (const r of rsvps) { const arr = map.get(r.event_id); if (arr) arr.push(r); else map.set(r.event_id, [r]); }
    return map;
  }, [rsvps]);

  const resumo = useMemo(() => past.map(e => {
    const rows = byEvent.get(e.id) ?? [];
    const foram = rows.filter(r => r.presenca_real === 'foi');
    const naoFoi = rows.filter(r => r.presenca_real === 'nao_foi');
    const semAviso = naoFoi.filter(r => r.status === 'confirmado');
    const avisaram = naoFoi.filter(r => r.status !== 'confirmado');
    const semConferencia = members.filter(m => m.active && !rows.some(r => r.member_id === m.id && r.presenca_real)).length;
    return { event: e, foram, naoFoi, semAviso, avisaram, semConferencia };
  }), [past, byEvent, members]);

  const faltas = useMemo(() => {
    const map = new Map<string, Falta[]>();
    const ausencias = new Map<string, number>();
    for (const { event, semAviso, avisaram } of resumo) {
      for (const r of semAviso) { const arr = map.get(r.member_id); if (arr) arr.push({ event, r }); else map.set(r.member_id, [{ event, r }]); }
      for (const r of avisaram) ausencias.set(r.member_id, (ausencias.get(r.member_id) ?? 0) + 1);
    }
    return [...map.entries()]
      .map(([id, itens]) => ({ id, itens, avisos: ausencias.get(id) ?? 0 }))
      .sort((a, b) => b.itens.length - a.itens.length || nomeDe(a.id).localeCompare(nomeDe(b.id)));
  }, [resumo, memberById]);

  const q = query.trim().toLowerCase();
  const faltasVisiveis = faltas.filter(f => !q || `${nomeDe(f.id)} ${memberById.get(f.id)?.nickname ?? ''} ${f.itens.map(i => i.event.title).join(' ')}`.toLowerCase().includes(q));
  const eventosVisiveis = resumo.filter(r => !q || `${r.event.title} ${r.event.location ?? ''} ${[...r.foram, ...r.naoFoi].map(x => nomeDe(x.member_id)).join(' ')}`.toLowerCase().includes(q));
  const totalForam = resumo.reduce((n, r) => n + r.foram.length, 0);
  const totalFaltas = resumo.reduce((n, r) => n + r.semAviso.length, 0);

  const exportar = async () => {
    const lines: string[] = ['CARNICEIROS MC — HISTÓRICO DE PRESENÇA', `Gerado em ${new Date().toLocaleString('pt-BR')}`, ''];
    lines.push('QUEM CONFIRMOU E NÃO FOI:');
    if (faltas.length === 0) lines.push('(nenhuma falta marcada)');
    for (const f of faltas) {
      const m = memberById.get(f.id);
      lines.push(`- ${nomeDe(f.id)}${m ? ` (${memberLabel(m)})` : ''} — ${f.itens.length} falta(s)`);
      for (const { event, r } of f.itens) {
        lines.push(`    ${fmtLongDateStr(event.event_date)} — ${event.title}`);
        lines.push(`    Motivo: ${r.justificativa || 'sem justificativa'}${r.justificativa_tardia ? ' (tardia)' : ''}`);
      }
    }
    lines.push('', 'EVENTOS PASSADOS:');
    if (resumo.length === 0) lines.push('(nenhum evento passado)');
    for (const r of resumo) {
      lines.push(`${fmtLongDateStr(r.event.event_date)}${r.event.start_time ? ` ${r.event.start_time}` : ''} — ${r.event.title}`);
      lines.push(`  Foram (${r.foram.length}): ${r.foram.map(x => nomeDe(x.member_id)).join(', ') || '—'}`);
      lines.push(`  Confirmaram e faltaram (${r.semAviso.length}): ${r.semAviso.map(x => `${nomeDe(x.member_id)}${x.justificativa ? ` — ${x.justificativa}${x.justificativa_tardia ? ' (tardia)' : ''}` : ' — sem justificativa'}`).join('; ') || '—'}`);
      lines.push(`  Avisaram ausência (${r.avisaram.length}): ${r.avisaram.map(x => `${nomeDe(x.member_id)}${x.justificativa ? ` — ${x.justificativa}` : ''}`).join('; ') || '—'}`);
      lines.push(`  Sem conferência: ${r.semConferencia}`);
      lines.push('');
    }
    const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
    await entregarArquivo(blob, 'historico-presenca-carniceiros.txt', 'Histórico de presença — Carniceiros MC');
  };

  return (
    <div className="animate-fade-up">
      <PageHeader title="Histórico de presença" subtitle="Quem realmente foi aos eventos e quem confirmou presença mas não apareceu."
        actions={<>
          <Button variant="ghost" onClick={onBack}><ArrowLeft className="size-4" /> Agenda</Button>
          <Button variant="outline" onClick={() => void exportar()}><Download className="size-4 text-amber" /> Exportar</Button>
        </>} />

      <div className="mb-4 grid grid-cols-3 gap-2">
        {[{ label: 'Eventos', value: past.length, hue: 'var(--amber)' }, { label: 'Foram', value: totalForam, hue: 'var(--acid)' }, { label: 'Faltas', value: totalFaltas, hue: 'var(--blood)' }].map(s => (
          <div key={s.label} className="panel px-3 py-2.5">
            <div className="font-display text-2xl leading-none" style={{ color: s.hue }}>{s.value}</div>
            <div className="mt-1 text-[10px] font-bold uppercase tracking-wide text-muted-foreground">{s.label}</div>
          </div>
        ))}
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="relative min-w-[180px] flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={query} onChange={e => setQuery(e.target.value)} placeholder="Buscar membro ou evento…" className="pl-9" />
        </div>
        <div className="flex gap-1.5">
          {([['membros', 'Faltas por membro'], ['eventos', 'Eventos passados']] as const).map(([key, label]) => (
            <button key={key} onClick={() => setTab(key)}
              className={cn('rounded-full border px-3 py-1 text-xs font-semibold transition-colors', tab === key ? 'border-transparent bg-amber text-asphalt' : 'border-border text-muted-foreground hover:text-bone')}>
              {label}
            </button>
          ))}
        </div>
      </div>

      {past.length === 0
        ? <EmptyState icon={<CalendarDays className="size-6" />} title="Nenhum evento passado" hint="O histórico começa a aparecer depois que o evento acontece e a liderança confere a presença." />
        : tab === 'membros'
          ? (faltasVisiveis.length === 0
              ? <EmptyState icon={<Users className="size-6" />} title={faltas.length === 0 ? 'Nenhuma falta marcada' : 'Nada encontrado'} hint={faltas.length === 0 ? 'Quem confirma presença e não aparece entra aqui depois da conferência.' : 'Ajuste a busca para ver outras faltas.'} />
              : <div className="grid gap-2.5">
                  {faltasVisiveis.map(f => {
                    const m = memberById.get(f.id);
                    return (
                      <div key={f.id} className="panel p-3.5">
                        <div className="flex items-center gap-3">
                          <Avatar name={m?.nickname || nomeDe(f.id)} size={36} hue={cargoHue(m?.cargo)} />
                          <div className="min-w-0 flex-1">
                            <div className="truncate font-semibold text-bone">{nomeDe(f.id)}</div>
                            <div className="truncate text-[10px] font-bold uppercase tracking-wide" style={{ color: cargoHue(m?.cargo) }}>{m ? memberLabel(m) : 'Sem cadastro'}</div>
                          </div>
                          <Pill hue="var(--blood)">{f.itens.length} falta(s)</Pill>
                        </div>
                        <ul className="mt-2.5 grid gap-2 border-t border-border pt-2.5">
                          {f.itens.map(({ event, r }) => (
                            <li key={event.id} className="text-[11px] leading-snug">
                              <span className="text-muted-foreground">{fmtLongDateStr(event.event_date)}</span> · <span className="font-semibold text-bone">{event.title}</span>
                              <div className={cn('mt-0.5', r.justificativa ? 'text-muted-foreground' : 'font-semibold text-amber')}>
                                {r.justificativa
                                  ? <>Motivo: <span className="text-bone">{r.justificativa}</span>{r.justificativa_tardia && <span className="ml-1 font-bold uppercase tracking-wide text-amber">tardia</span>}</>
                                  : 'Sem justificativa'}
                              </div>
                            </li>
                          ))}
                        </ul>
                        {f.avisos > 0 && <p className="mt-2 text-[11px] text-muted-foreground">Avisou ausência em {f.avisos} evento(s).</p>}
                      </div>
                    );
                  })}
                </div>)
          : (eventosVisiveis.length === 0
              ? <EmptyState icon={<CalendarDays className="size-6" />} title="Nada encontrado" hint="Ajuste a busca para ver outros eventos." />
              : <div className="grid gap-2.5">
                  {eventosVisiveis.map(({ event, foram, semAviso, avisaram, semConferencia }) => (
                    <div key={event.id} className="panel p-3.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <KindTag kind={event.kind} />
                        <span className="text-xs text-muted-foreground">{fmtLongDateStr(event.event_date)}{event.start_time ? ` · ${event.start_time}` : ''}</span>
                      </div>
                      <h3 className="mt-1.5 truncate font-semibold text-bone">{event.title}</h3>
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        <Pill hue="var(--acid)">{foram.length} {foram.length === 1 ? 'foi' : 'foram'}</Pill>
                        <Pill hue="var(--blood)">{semAviso.length} {semAviso.length === 1 ? 'faltou sem avisar' : 'faltaram sem avisar'}</Pill>
                        {semConferencia > 0 && <Pill hue="var(--steel)">{semConferencia} sem conferência</Pill>}
                      </div>
                      {semAviso.length > 0 && (
                        <ul className="mt-2.5 grid gap-1.5 border-t border-border pt-2.5">
                          {semAviso.map(r => (
                            <li key={r.id} className="text-[11px] leading-snug">
                              <span className="font-semibold text-bone">{nomeDe(r.member_id)}</span>
                              <span className={cn('ml-1', r.justificativa ? 'text-muted-foreground' : 'font-semibold text-amber')}>
                                {r.justificativa ? <>— {r.justificativa}{r.justificativa_tardia && <span className="ml-1 font-bold uppercase tracking-wide text-amber">tardia</span>}</> : '— sem justificativa'}
                              </span>
                            </li>
                          ))}
                        </ul>
                      )}
                      {avisaram.length > 0 && <p className="mt-2 text-[11px] text-muted-foreground">Avisaram ausência: {avisaram.map(r => nomeDe(r.member_id)).join(', ')}.</p>}
                      {foram.length > 0 && <p className="mt-1 text-[11px] text-muted-foreground">Foram: {foram.map(r => nomeDe(r.member_id)).join(', ')}.</p>}
                      {canChamada && (
                        <div className="mt-2.5 border-t border-border pt-2.5">
                          <Button variant="ghost" size="sm" onClick={() => setChamadaEvent(event)}><ClipboardCheck className="size-4 text-acid" /> Conferir presença</Button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>)}

      <EventChamadaDialog open={!!chamadaEvent} event={chamadaEvent} onOpenChange={v => !v && setChamadaEvent(null)} />
    </div>
  );
}