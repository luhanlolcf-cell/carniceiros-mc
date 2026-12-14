import { useEffect, useMemo, useState } from 'react';
import { Banknote, CalendarClock, Check, ChevronLeft, ChevronRight, Info, Pencil, Plus, Trash2, Undo2, Wine, X } from 'lucide-react';
import { toast } from 'sonner';
import { useClub } from '@/store';
import { FIADO_DESCONTO_PCT, type FiadoLancamento, type FiadoMembro, type FiadoResumo } from '@/types';
import { brl, competenciaLabel, currentCompetencia, parseBRL, shiftCompetencia } from '@/lib/format';
import { EmptyState, Field, PageHeader, Pill, Spinner, UserAvatar } from '@/components/common';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';

const dia = (d: string | null) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}` : '—');
// Data de hoje no fuso do clube: o caderno é preenchido no Brasil, não no fuso do aparelho.
function hojeBRT() {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date()).map(x => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}
const diasAte = (d: string) => Math.round((new Date(`${d}T12:00:00`).getTime() - new Date(`${hojeBRT()}T12:00:00`).getTime()) / 86_400_000);
// Mesma conta do servidor: o desconto é do mês inteiro e só a data do pagamento decide.
const devidoPrevisto = (total: number, comDesconto: boolean) => (comDesconto ? Math.round((total * (100 - FIADO_DESCONTO_PCT)) / 100) : total);

function StatusPill({ m }: { m: FiadoMembro }) {
  if (m.pago_em) return m.desconto_aplicado
    ? <Pill hue="var(--acid)"><Check className="size-3" /> Acertou no prazo</Pill>
    : <Pill hue="var(--tan)">Pago sem desconto</Pill>;
  if (m.vencido) return <Pill hue="var(--blood)">Prazo vencido</Pill>;
  return <Pill hue="var(--amber)">Em aberto</Pill>;
}

// Uma linha do caderno: data na margem, o que foi consumido no meio, o valor na régua da direita.
function LinhaFiado({ linha, editing, podeLancar, onEdit, onSave, onCancel, onRemove }: {
  linha: FiadoLancamento; editing: boolean; podeLancar: boolean; onEdit: () => void; onCancel: () => void;
  onSave: (patch: { descricao: string; valor_cents: number; data: string | null }) => Promise<void>; onRemove: () => void;
}) {
  const [descricao, setDescricao] = useState(linha.descricao);
  const [valorTexto, setValorTexto] = useState(brl(linha.valor_cents));
  const [data, setData] = useState(linha.data ?? '');
  const [salvando, setSalvando] = useState(false);

  const salvar = async () => {
    const cents = parseBRL(valorTexto);
    if (!descricao.trim() || cents == null || cents <= 0) { toast.error('Informe o que foi consumido e um valor em reais.'); return; }
    setSalvando(true);
    try { await onSave({ descricao: descricao.trim(), valor_cents: cents, data: data || null }); }
    finally { setSalvando(false); }
  };

  if (!editing) {
    return (
      <li className="flex items-center gap-2 border-b border-dashed border-border/70 py-1.5 last:border-0">
        <span className="w-12 shrink-0 text-[11px] font-semibold uppercase tabular-nums text-tan">{dia(linha.data)}</span>
        <span className="min-w-0 flex-1 truncate text-sm text-bone">{linha.descricao}</span>
        <span className="shrink-0 text-sm font-semibold tabular-nums text-bone">R$ {brl(linha.valor_cents)}</span>
        {podeLancar && (
          <div className="flex shrink-0 items-center">
            <button onClick={onEdit} aria-label={`Editar ${linha.descricao}`} className="grid size-7 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-amber"><Pencil className="size-3.5" /></button>
            <button onClick={onRemove} aria-label={`Excluir ${linha.descricao}`} className="grid size-7 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-blood-bright"><Trash2 className="size-3.5" /></button>
          </div>
        )}
      </li>
    );
  }
  return (
    <li className="grid gap-2 border-b border-dashed border-border/70 py-2 last:border-0">
      <div className="flex flex-wrap items-center gap-2">
        <Input value={descricao} onChange={e => setDescricao(e.target.value)} className="h-9 min-w-[140px] flex-1 text-sm" aria-label="Descrição" />
        <Input value={valorTexto} onChange={e => setValorTexto(e.target.value)} inputMode="decimal" className="h-9 w-24 text-sm tabular-nums" aria-label="Valor" />
        <Input type="date" value={data} onChange={e => setData(e.target.value)} className="h-9 w-[140px] text-sm" aria-label="Data" />
      </div>
      <div className="flex gap-2">
        <Button size="sm" variant="outline" className="flex-1 sm:flex-none" disabled={salvando} onClick={() => void salvar()}>{salvando ? <Spinner /> : <Check className="size-4" />} Salvar</Button>
        <Button size="sm" variant="ghost" onClick={onCancel}><X className="size-4" /> Cancelar</Button>
      </div>
    </li>
  );
}

function FichaFiado({ m, resumo, podeLancar, onRemove, onAcerto, onDesfazer }: {
  m: FiadoMembro; resumo: FiadoResumo; podeLancar: boolean;
  onRemove: (linha: FiadoLancamento) => void; onAcerto: () => void; onDesfazer: () => void;
}) {
  const [editando, setEditando] = useState<string | null>(null);
  const { patchLancamento } = useClub();
  const aberto = m.saldo_cents > 0;

  return (
    <div className="panel ember-border p-4">
      <div className="flex flex-wrap items-center gap-2">
        <UserAvatar name={m.nome} size={30} />
        <div className="min-w-0 flex-1">
          <div className="truncate font-display text-lg uppercase leading-none tracking-wide text-bone">{m.nome}</div>
          <div className="mt-1 text-[11px] text-muted-foreground">
            {m.lancamentos.length} lançamento{m.lancamentos.length === 1 ? '' : 's'} em {competenciaLabel(resumo.competencia)}
            {resumo.prazo ? ` · corte ${dia(resumo.prazo.dia)}` : ' · sem reunião cadastrada'}
          </div>
        </div>
        <StatusPill m={m} />
      </div>

      <ul className="mt-3">
        {m.lancamentos.map(l => (
          <LinhaFiado key={l.id} linha={l} editing={podeLancar && editando === l.id} podeLancar={podeLancar}
            onEdit={() => setEditando(l.id ?? null)} onCancel={() => setEditando(null)}
            onRemove={() => onRemove(l)}
            onSave={async patch => { await patchLancamento(l.id!, patch, resumo.competencia); setEditando(null); }} />
        ))}
        {m.lancamentos.length === 0 && <li className="py-2 text-sm text-muted-foreground">Mês acertado sem lançamento pendente.</li>}
      </ul>

      <div className="mt-3 flex flex-wrap items-end justify-between gap-3 rounded-lg bg-muted/30 p-3">
        <div className="text-xs text-muted-foreground">
          <div className="flex items-center gap-2">
            <span className={cn('tabular-nums', m.desconto_cents ? 'text-muted-foreground line-through' : 'text-bone')}>Fiado R$ {brl(m.total_cents)}</span>
            {m.desconto_cents > 0 && <span className="font-semibold text-acid">−R$ {brl(m.desconto_cents)} ({FIADO_DESCONTO_PCT}%)</span>}
          </div>
          <div className="mt-1">Pago R$ {brl(m.pago_cents)}</div>
        </div>
        <div className="text-right">
          <div className="text-[10px] font-bold uppercase tracking-[0.18em] text-muted-foreground">{aberto ? 'Saldo a pagar' : 'Total do mês'}</div>
          <div className={cn('font-display text-3xl leading-none tabular-nums', aberto ? 'text-blood-bright' : 'text-acid')}>R$ {brl(aberto ? m.saldo_cents : m.devido_cents)}</div>
        </div>
      </div>

      {podeLancar && (
        <div className="mt-3 flex flex-wrap gap-2">
          {!m.pago_em
            ? <Button size="sm" variant="outline" className="flex-1 sm:flex-none" onClick={onAcerto} disabled={m.total_cents === 0}><Banknote className="size-4" /> Acertar a conta</Button>
            : <Button size="sm" variant="outline" className="flex-1 sm:flex-none" onClick={onDesfazer}><Undo2 className="size-4" /> Desfazer acerto</Button>}
        </div>
      )}
    </div>
  );
}

function AcertoDialog({ m, resumo, open, onOpenChange, onConfirm }: {
  m: FiadoMembro | null; resumo: FiadoResumo | null; open: boolean; onOpenChange: (v: boolean) => void;
  onConfirm: (p: { pago_em: string; valor_pago_cents: number | null; observacao: string | null }) => Promise<void>;
}) {
  const [pagoEm, setPagoEm] = useState(hojeBRT());
  const [valorTexto, setValorTexto] = useState('');
  const [observacao, setObservacao] = useState('');
  const [salvando, setSalvando] = useState(false);

  useEffect(() => {
    if (open) { setPagoEm(m?.pago_em ?? hojeBRT()); setValorTexto(''); setObservacao(''); }
  }, [open, m]);

  const total = m?.total_cents ?? 0;
  const comDesconto = !resumo?.prazo || pagoEm <= resumo.prazo.dia;
  const devido = devidoPrevisto(total, comDesconto);
  const pago = parseBRL(valorTexto) ?? devido;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="font-display text-2xl">Acertar {m?.nome}</DialogTitle>
          <DialogDescription>{competenciaLabel(resumo?.competencia ?? '')} · fiado de R$ {brl(total)}. A data do pagamento decide o desconto de {FIADO_DESCONTO_PCT}%.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-4">
          <Field label="Data do pagamento" hint={resumo?.prazo ? `A reunião da competência é ${dia(resumo.prazo.dia)}. Pagando até esse dia, entra o desconto.` : 'Sem reunião ordinária cadastrada nesta competência, então vale o desconto.'}>
            <Input type="date" value={pagoEm} onChange={e => setPagoEm(e.target.value)} />
          </Field>
          <div className={cn('rounded-lg border px-3 py-2.5 text-sm', comDesconto ? 'border-acid/40 bg-acid/10 text-bone' : 'border-amber/40 bg-amber/10 text-bone')}>
            {comDesconto
              ? <>Com o desconto, ele paga <strong className="font-display text-lg tabular-nums">R$ {brl(devido)}</strong> <span className="text-muted-foreground line-through">R$ {brl(total)}</span>.</>
              : <>Pagando depois do corte, o mês fecha integral: <strong className="font-display text-lg tabular-nums">R$ {brl(devido)}</strong>.</>}
          </div>
          <Field label="Valor recebido" hint="Deixe em branco para registrar o valor cheio devido no mês.">
            <Input value={valorTexto} onChange={e => setValorTexto(e.target.value)} inputMode="decimal" placeholder={brl(devido)} className="tabular-nums" />
          </Field>
          <Field label="Observação">
            <Input value={observacao} onChange={e => setObservacao(e.target.value)} placeholder="Ex.: Pix na conta do bar" maxLength={200} />
          </Field>
          {pago < devido && <div className="text-xs text-muted-foreground">Registrando R$ {brl(pago)} — fica um saldo de R$ {brl(Math.max(devido - pago, 0))}.</div>}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={salvando}>Cancelar</Button>
          <Button disabled={salvando || !pagoEm || total === 0} onClick={async () => {
            setSalvando(true);
            try { await onConfirm({ pago_em: pagoEm, valor_pago_cents: valorTexto.trim() ? pago : null, observacao: observacao.trim() || null }); }
            finally { setSalvando(false); }
          }}>{salvando && <Spinner />} Confirmar acerto</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function Fiado() {
  const { fiado, members, reloadFiado, addLancamento, removeLancamento, setAcerto, desfazerAcerto } = useClub();
  const hoje = currentCompetencia();
  const [competencia, setCompetencia] = useState(hoje);
  const [alvo, setAlvo] = useState<string | null>(null);
  const [descricao, setDescricao] = useState('');
  const [valorTexto, setValorTexto] = useState('');
  const [data, setData] = useState(hojeBRT());
  const [lancando, setLancando] = useState(false);
  const [acertoDe, setAcertoDe] = useState<string | null>(null);

  useEffect(() => { void reloadFiado(competencia); }, [competencia, reloadFiado]);

  const ativos = useMemo(() => members.filter(m => m.active).sort((a, b) => a.name.localeCompare(b.name)), [members]);
  const podeLancar = fiado?.pode_lancar === true;
  const membros = fiado?.membros ?? [];
  const totais = useMemo(() => membros.reduce((acc, m) => ({
    total: acc.total + m.total_cents, desconto: acc.desconto + m.desconto_cents, devido: acc.devido + m.devido_cents,
    pago: acc.pago + m.pago_cents, saldo: acc.saldo + m.saldo_cents, abertos: acc.abertos + (m.saldo_cents > 0 ? 1 : 0),
  }), { total: 0, desconto: 0, devido: 0, pago: 0, saldo: 0, abertos: 0 }), [membros]);

  const lancar = async () => {
    const cents = parseBRL(valorTexto);
    if (!alvo) { toast.error('Escolha o integrante.'); return; }
    if (!descricao.trim() || cents == null || cents <= 0) { toast.error('Informe o que foi consumido e um valor em reais.'); return; }
    setLancando(true);
    try {
      await addLancamento({ member_id: alvo, competencia, descricao: descricao.trim(), valor_cents: cents, data: data || null });
      // O bar lança copo por copo: mantém o integrante e a data, limpa só o que foi digitado.
      setDescricao(''); setValorTexto('');
    } catch { /* o store explica o erro */ }
    finally { setLancando(false); }
  };

  const acerto = membros.find(m => m.member_id === acertoDe) ?? null;

  return (
    <div className="animate-fade-up">
      <PageHeader title="Caderno de fiados" subtitle="O bar anota o mês inteiro em nome de cada integrante. Quem acerta a conta até a Reunião Ordinária paga 70% do valor."
        actions={
          <div className="flex items-center gap-1.5">
            <Button variant="outline" size="icon-sm" aria-label="Mês anterior" onClick={() => setCompetencia(c => shiftCompetencia(c, -1))}><ChevronLeft className="size-4" /></Button>
            <span className="min-w-[150px] text-center font-display text-lg uppercase tracking-wide text-bone">{competenciaLabel(competencia)}</span>
            <Button variant="outline" size="icon-sm" aria-label="Próximo mês" onClick={() => setCompetencia(c => shiftCompetencia(c, 1))}><ChevronRight className="size-4" /></Button>
            {competencia !== hoje && <Button variant="ghost" size="sm" onClick={() => setCompetencia(hoje)}>Hoje</Button>}
          </div>
        } />

      {!fiado ? (
        <div className="panel ember-border flex items-center gap-3 p-5 text-sm text-muted-foreground"><Spinner className="text-amber" /> Abrindo o caderno do mês…</div>
      ) : (
        <>
          <div className="panel ember-border relative overflow-hidden p-4">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Fiado de {competenciaLabel(competencia)}</div>
                <div className="mt-1 font-display text-4xl leading-none text-bone tabular-nums">R$ {brl(totais.total)}</div>
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs">
                  {totais.desconto > 0 && <span className="inline-flex items-center gap-1 font-semibold text-acid"><Info className="size-3.5" /> R$ {brl(totais.desconto)} de desconto</span>}
                  <span className="inline-flex items-center gap-1 font-semibold text-bone"><Wine className="size-3.5" /> a receber R$ {brl(totais.devido)}</span>
                  <span className="inline-flex items-center gap-1 font-semibold text-steel"><Check className="size-3.5" /> recebido R$ {brl(totais.pago)}</span>
                  {totais.saldo > 0 && <span className="inline-flex items-center gap-1 font-semibold text-blood-bright"><CalendarClock className="size-3.5" /> em aberto R$ {brl(totais.saldo)}</span>}
                </div>
              </div>
              <div className="text-right">
                {fiado.prazo ? (() => { const d = diasAte(fiado.prazo.dia); return (
                  <div className="rounded-lg border border-border bg-muted/30 px-3 py-2">
                    <div className="text-[10px] font-bold uppercase tracking-[0.18em] text-muted-foreground">Corte do mês</div>
                    <div className="font-display text-2xl leading-none text-amber tabular-nums">{dia(fiado.prazo.dia)}</div>
                    <div className="mt-1 text-[11px] text-muted-foreground">{fiado.prazo.title}</div>
                    <div className={cn('mt-1 text-[11px] font-semibold', d < 0 ? 'text-blood-bright' : 'text-acid')}>{d < 0 ? `${-d} dia${-d === 1 ? '' : 's'} após a reunião` : d === 0 ? 'é hoje' : `faltam ${d} dia${d === 1 ? '' : 's'}`}</div>
                  </div>
                ); })() : (
                  <div className="rounded-lg border border-border bg-muted/30 px-3 py-2 text-[11px] text-muted-foreground">
                    <div className="text-[10px] font-bold uppercase tracking-[0.18em]">Sem reunião</div>
                    Nenhuma Reunião Ordinária nesta competência — o desconto continua valendo.
                  </div>
                )}
              </div>
            </div>
          </div>

          {podeLancar ? (
            <div className="panel ember-border mt-4 p-4">
              <div className="flex items-center gap-2">
                <Wine className="size-4 text-blood-bright" />
                <h2 className="font-display text-lg uppercase tracking-wide text-bone">Lançar no caderno</h2>
              </div>
              <div className="mt-3 grid gap-2 sm:grid-cols-[1fr_120px_140px_auto] sm:items-end">
                <Field label="Integrante">
                  <Select value={alvo ?? ''} onValueChange={setAlvo}>
                    <SelectTrigger className="w-full"><SelectValue placeholder="Quem consumiu?" /></SelectTrigger>
                    <SelectContent>{ativos.map(m => <SelectItem key={m.id} value={m.id!}>{m.name}</SelectItem>)}</SelectContent>
                  </Select>
                </Field>
                <Field label="Valor (R$)"><Input value={valorTexto} onChange={e => setValorTexto(e.target.value)} inputMode="decimal" placeholder="25,00" className="tabular-nums" onKeyDown={e => { if (e.key === 'Enter') void lancar(); }} /></Field>
                <Field label="Data"><Input type="date" value={data} onChange={e => setData(e.target.value)} /></Field>
                <Field label="&nbsp;" className="sm:pb-0"><Button className="w-full sm:w-auto" disabled={lancando || !alvo || !descricao.trim() || !valorTexto.trim()} onClick={() => void lancar()}>{lancando ? <Spinner /> : <Plus className="size-4" />} Lançar</Button></Field>
              </div>
              <Field label="O que foi" className="mt-2"><Input value={descricao} onChange={e => setDescricao(e.target.value)} placeholder="Ex.: Cerveja long neck (3 un.)" maxLength={60} onKeyDown={e => { if (e.key === 'Enter') void lancar(); }} /></Field>
            </div>
          ) : (
            <div className="mt-4 flex items-start gap-2 rounded-lg border border-amber/40 bg-amber/10 px-3 py-2 text-xs text-bone">
              <Info className="mt-0.5 size-4 shrink-0 text-amber" />
              <span>Aqui você vê o seu fiado e o acerto do mês. Quem lança é o bar — peça para marcar a consumação na hora.</span>
            </div>
          )}

          <div className="mt-4 grid gap-3">
            {membros.length === 0 ? (
              <EmptyState icon={<Wine className="size-6" />} title={podeLancar ? 'Caderno limpo neste mês' : 'Nenhum fiado no seu nome'}
                hint={podeLancar ? 'Lance a consumação no formulário acima: o total, o desconto e o saldo do mês aparecem aqui na hora.'
                  : `Quem acerta até a ${fiado.prazo ? `reunião (${dia(fiado.prazo.dia)})` : 'reunião do mês'} paga ${100 - FIADO_DESCONTO_PCT}% do fiado.`} />
            ) : membros.map(m => (
              <FichaFiado key={m.member_id} m={m} resumo={fiado} podeLancar={podeLancar}
                onRemove={(linha: FiadoLancamento) => void removeLancamento(linha.id!, competencia)}
                onAcerto={() => setAcertoDe(m.member_id)}
                onDesfazer={() => void desfazerAcerto(m.member_id, competencia)} />
            ))}
          </div>
        </>
      )}

      <AcertoDialog m={acerto} resumo={fiado} open={!!acertoDe} onOpenChange={v => { if (!v) setAcertoDe(null); }}
        onConfirm={async p => {
          if (!acertoDe) return;
          try {
            await setAcerto({ member_id: acertoDe, competencia, ...p });
            setAcertoDe(null);
          } catch { /* o store explica o erro */ }
        }} />
    </div>
  );
}
