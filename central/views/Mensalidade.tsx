import { useMemo, useState } from 'react';
import { BadgeCheck, ChevronLeft, ChevronRight, Clock, FileDown, Info, Share2, Sparkles, Users, Wallet, XCircle } from 'lucide-react';
import { toast } from 'sonner';
import { useClub } from '@/store';
import { MENSALIDADE_STATUS, type MensalidadeStatus } from '@/types';
import { MENSALIDADE_STATUS_META, competenciaLabel, currentCompetencia, shiftCompetencia } from '@/lib/format';
import { baixarBlob, compartilharPdf, gerarMensalidadePdf } from '@/lib/mensalidadePdf';
import { EmptyState, PageHeader, Pill, UserAvatar, photoSrc } from '@/components/common';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

const ROLE_HUE: Record<string, string> = {
  'DIRETORIA/PRESIDENTE': 'var(--blood)', 'DIRETOR/VICE-PRESIDENTE': 'var(--amber)', 'CONSELHO/SECRETARIO': 'var(--steel)',
  'DIRETORIA/FINANCEIRO': 'var(--acid)', 'DIRETORIA/DISCIPLINA': 'var(--rust)', 'CONSELHO/MANUTENÇÃO': 'var(--magenta)',
  'CONSELHO/ESTOQUE': 'var(--violet)', 'FULL PATCH/MENSALIDADE': 'var(--teal)', 'FULL PATCH': 'var(--tan)',
  'HALF PATCH': 'var(--steel)', 'PROSPECT': 'var(--violet)',
};

type Filtro = 'todos' | 'devem' | 'em_dia';
const FILTROS: { key: Filtro; label: string }[] = [
  { key: 'todos', label: 'Todos' },
  { key: 'devem', label: 'Em aberto' },
  { key: 'em_dia', label: 'Em dia' },
];

export function Mensalidade() {
  const { members, mensalidades, canMensalidade, setMensalidade } = useClub();
  const hoje = currentCompetencia();
  const [competencia, setCompetencia] = useState(hoje);
  const [filtro, setFiltro] = useState<Filtro>('todos');
  const [query, setQuery] = useState('');
  const [incluirInativos, setIncluirInativos] = useState(false);
  const [busy, setBusy] = useState<Set<string>>(new Set());
  const [exportando, setExportando] = useState<'pdf' | 'share' | null>(null);

  const porMembro = useMemo(() => {
    const map = new Map<string, { status: MensalidadeStatus; observacao: string | null }>();
    for (const r of mensalidades) if (r.competencia === competencia) map.set(r.member_id, { status: r.status, observacao: r.observacao ?? null });
    return map;
  }, [mensalidades, competencia]);

  const contagem = useMemo(() => {
    const base: Record<MensalidadeStatus, number> = { pago: 0, pendente: 0, atrasado: 0, isento: 0 };
    for (const m of members) if (m.active || incluirInativos) base[porMembro.get(m.id)?.status ?? 'pendente']++;
    return base;
  }, [members, porMembro, incluirInativos]);

  const total = members.filter(m => m.active || incluirInativos).length;
  const emDia = contagem.pago + contagem.isento;
  const percentual = total ? Math.round((emDia / total) * 100) : 0;

  const lista = useMemo(() => {
    const q = query.trim().toLowerCase();
    return members
      .filter(m => (m.active || incluirInativos))
      .filter(m => {
        const status = porMembro.get(m.id)?.status ?? 'pendente';
        if (filtro === 'devem') return status === 'pendente' || status === 'atrasado';
        if (filtro === 'em_dia') return status === 'pago' || status === 'isento';
        return true;
      })
      .filter(m => !q || `${m.name} ${m.nickname ?? ''} ${m.role}`.toLowerCase().includes(q));
  }, [members, porMembro, filtro, query, incluirInativos]);

  const marcar = async (memberId: string, status: MensalidadeStatus, observacao?: string | null) => {
    setBusy(prev => new Set(prev).add(memberId));
    try { await setMensalidade(memberId, competencia, status, observacao); }
    catch { /* o store reverte e explica o erro */ }
    finally { setBusy(prev => { const n = new Set(prev); n.delete(memberId); return n; }); }
  };

  const exportar = async (modo: 'pdf' | 'share') => {
    setExportando(modo);
    try {
      const recorte = [
        FILTROS.find(f => f.key === filtro)?.label,
        incluirInativos ? 'inclui inativos' : null,
        query.trim() ? `busca “${query.trim()}”` : null,
      ].filter(Boolean).join(' · ') || null;
      const { blob, nome } = await gerarMensalidadePdf(
        { competencia, percentual, emDia, total, contagem, recorte },
        lista.map(m => ({ member: m, status: porMembro.get(m.id)?.status ?? 'pendente', observacao: porMembro.get(m.id)?.observacao ?? null })),
      );
      if (modo === 'pdf') {
        baixarBlob(blob, nome);
        toast.success(`PDF da ${competenciaLabel(competencia)} baixado.`);
      } else {
        const resultado = await compartilharPdf(blob, nome,
          `Mensalidades de ${competenciaLabel(competencia)} — ${percentual}% de adimplência, ${emDia} de ${total} membros em dia.`);
        if (resultado === 'baixado') toast('Este aparelho não compartilha arquivos; baixei o PDF para você anexar.');
      }
    } catch (error) {
      if ((error as Error)?.name !== 'AbortError') toast.error('Não foi possível gerar o PDF das mensalidades.');
    } finally { setExportando(null); }
  };

  return (
    <div className="animate-fade-up">
      <PageHeader title="Mensalidades" subtitle="Quadro por competência. Todos os membros consultam; a edição é do responsável pela mensalidade e da administração."
        actions={
          <>
            <div className="flex items-center gap-1.5">
              <Button variant="outline" size="icon-sm" aria-label="Mês anterior" onClick={() => setCompetencia(c => shiftCompetencia(c, -1))}><ChevronLeft className="size-4" /></Button>
              <span className="min-w-[150px] text-center font-display text-lg uppercase tracking-wide text-bone">{competenciaLabel(competencia)}</span>
              <Button variant="outline" size="icon-sm" aria-label="Próximo mês" onClick={() => setCompetencia(c => shiftCompetencia(c, 1))}><ChevronRight className="size-4" /></Button>
              {competencia !== hoje && <Button variant="ghost" size="sm" onClick={() => setCompetencia(hoje)}>Hoje</Button>}
            </div>
            <div className="flex items-center gap-1.5">
              <Button variant="outline" size="sm" disabled={!lista.length || !!exportando} onClick={() => void exportar('pdf')}>
                <FileDown className="size-4" /> PDF
              </Button>
              <Button variant="outline" size="sm" disabled={!lista.length || !!exportando} onClick={() => void exportar('share')}>
                <Share2 className="size-4" /> Compartilhar
              </Button>
            </div>
          </>
        } />

      {canMensalidade && (
        <div className="mb-4 flex items-start gap-2 rounded-lg border border-acid/40 bg-acid/10 px-3 py-2 text-xs text-bone">
          <Info className="mt-0.5 size-4 shrink-0 text-acid" />
          <span>Você pode lançar pagamentos. Marcar <strong>Pendente</strong> sem observação remove o lançamento do mês e devolve o membro ao quadro como pendente.</span>
        </div>
      )}

      <div className="panel ember-border relative overflow-hidden p-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Adimplência de {competenciaLabel(competencia)}</div>
            <div className="mt-1 font-display text-4xl leading-none" style={{ color: percentual >= 80 ? 'var(--acid)' : percentual >= 50 ? 'var(--amber)' : 'var(--blood)' }}>{percentual}%</div>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {MENSALIDADE_STATUS.map(s => {
              const meta = MENSALIDADE_STATUS_META[s];
              const Icon = s === 'pago' ? BadgeCheck : s === 'pendente' ? Clock : s === 'atrasado' ? XCircle : Sparkles;
              return (
                <span key={s} className="inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs font-semibold"
                  style={{ borderColor: `color-mix(in srgb, ${meta.hue} 40%, transparent)`, background: `color-mix(in srgb, ${meta.hue} 12%, transparent)`, color: meta.hue }}>
                  <Icon className="size-3.5" /> {contagem[s]} {meta.label.toLowerCase()}
                </span>
              );
            })}
          </div>
        </div>
        <div className="mt-3 h-2 overflow-hidden rounded-full bg-white/10">
          <div className="h-full rounded-full transition-all duration-500" style={{ width: `${percentual}%`, background: 'linear-gradient(90deg, var(--amber), var(--acid))' }} />
        </div>
        <div className="mt-2 text-xs text-muted-foreground">{emDia} de {total} membros ativos em dia{incluirInativos ? ' (inclui inativos)' : ''}.</div>
      </div>

      <div className="my-4 flex flex-wrap items-center gap-2">
        <div className="flex gap-1.5">
          {FILTROS.map(f => (
            <button key={f.key} onClick={() => setFiltro(f.key)}
              className={cn('rounded-full border px-3 py-1 text-xs font-semibold transition-colors', filtro === f.key ? 'border-amber bg-amber/15 text-amber' : 'border-border text-muted-foreground hover:text-bone')}>{f.label}</button>
          ))}
        </div>
        <button onClick={() => setIncluirInativos(v => !v)}
          className={cn('rounded-full border px-3 py-1 text-xs font-semibold transition-colors', incluirInativos ? 'border-amber bg-amber/15 text-amber' : 'border-border text-muted-foreground hover:text-bone')}>Incluir inativos</button>
        <div className="relative min-w-[170px] flex-1">
          <Users className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={query} onChange={e => setQuery(e.target.value)} placeholder="Buscar membro…" className="pl-9" aria-label="Buscar membro" />
        </div>
      </div>

      {total === 0
        ? <EmptyState icon={<Wallet className="size-6" />} title="Nenhum membro cadastrado" hint="Cadastre os integrantes na tela Membros para montar o quadro de mensalidades." />
        : lista.length === 0
          ? <EmptyState icon={<Wallet className="size-6" />} title="Ninguém neste filtro" hint="Ajuste a busca ou o filtro para ver outros membros do mês." />
          : <div className="grid gap-2.5 lg:grid-cols-2">
              {lista.map(m => {
                const rec = porMembro.get(m.id);
                const status = rec?.status ?? 'pendente';
                const meta = MENSALIDADE_STATUS_META[status];
                const bloqueado = busy.has(m.id);
                return (
                  <div key={m.id} className={cn('panel flex flex-col gap-2.5 p-3.5 transition-opacity', bloqueado && 'opacity-60', !m.active && 'opacity-70')}>
                    <div className="flex items-start gap-3">
                      <UserAvatar name={m.nickname || m.name} size={40} hue={ROLE_HUE[m.role] || 'var(--tan)'} photo={photoSrc(`/api/members/${m.id}/photo`, m.photo_version)} />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="truncate font-semibold text-bone">{m.name}</span>
                          {m.nickname && <span className="truncate text-xs text-amber">“{m.nickname}”</span>}
                          {!m.active && <Pill hue="var(--tan)">Inativo</Pill>}
                        </div>
                        <div className="mt-1 truncate text-[11px] font-bold uppercase tracking-wide" style={{ color: ROLE_HUE[m.role] || 'var(--tan)' }}>{m.role}</div>
                      </div>
                      {!canMensalidade && <Pill hue={meta.hue}>{meta.label}</Pill>}
                    </div>

                    {canMensalidade && (
                      <div className="flex flex-wrap gap-1" role="group" aria-label={`Situação de ${m.name} em ${competenciaLabel(competencia)}`}>
                        {MENSALIDADE_STATUS.map(s => {
                          const item = MENSALIDADE_STATUS_META[s];
                          const ativo = status === s;
                          return (
                            <button key={s} disabled={bloqueado} onClick={() => void marcar(m.id, s, rec?.observacao ?? null)}
                              className={cn('rounded-md border px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide transition-colors',
                                ativo ? '' : 'border-border text-muted-foreground hover:border-amber/50 hover:text-bone')}
                              style={ativo ? { borderColor: item.hue, background: `color-mix(in srgb, ${item.hue} 18%, transparent)`, color: item.hue } : undefined}>
                              {item.label}
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {canMensalidade && rec
                      ? <Input key={`${m.id}:${competencia}`} defaultValue={rec.observacao ?? ''} disabled={bloqueado}
                          placeholder="Observação (opcional)" aria-label={`Observação de ${m.name}`} className="h-8 text-xs"
                          onBlur={e => { const v = e.target.value.trim(); if (v === (rec.observacao ?? '')) return; void marcar(m.id, status, v || null); }}
                          onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
                      : !canMensalidade && rec?.observacao && <p className="text-xs text-muted-foreground">{rec.observacao}</p>}
                  </div>
                );
              })}
            </div>}
    </div>
  );
}
