import { useEffect, useMemo, useState } from 'react';
import { BadgeCheck, Banknote, ChevronLeft, ChevronRight, Clock, Download, FileDown, Image, Info, Send, Share2, Sparkles, Table, Trash2, Users, Wallet, XCircle } from 'lucide-react';
import { toast } from 'sonner';
import { backendUrl, fetchBlob, jsonInit, message, requestBackend, RequestError } from '@/api';
import { useClub } from '@/store';
import { MENSALIDADE_DESDE, MENSALIDADE_PADRAO_CENTS, MENSALIDADE_STATUS, type Member, type MensalidadeStatus, type MensalidadeValor, type MensalidadeValores, type ResumoDevendo, type ResumoMensalidade } from '@/types';
import { MENSALIDADE_STATUS_META, brl, cargoHue, competenciaLabel, currentCompetencia, memberLabel, parseBRL, shiftCompetencia, valorVigenteCents } from '@/lib/format';
import { baixarBlob, compartilharPdf, gerarMensalidadePdf } from '@/lib/mensalidadePdf';
import { imagemDoGrupo, linhasDoGrupo } from '@/lib/imagemGrupo';
import { gerarMensalidadeJpeg, gerarMensalidadeXlsx } from '@/lib/mensalidadePlanilha';
import { EmptyState, PageHeader, Pill, UserAvatar, photoSrc } from '@/components/common';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/lib/utils';

type Filtro = 'todos' | 'devem' | 'em_dia';
const FILTROS: { key: Filtro; label: string }[] = [
  { key: 'todos', label: 'Todos' },
  { key: 'devem', label: 'Em aberto' },
  { key: 'em_dia', label: 'Em dia' },
];
const MES_CURTO = ['JAN', 'FEV', 'MAR', 'ABR', 'MAI', 'JUN', 'JUL', 'AGO', 'SET', 'OUT', 'NOV', 'DEZ'];
const quando = (iso: string) => new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
const pluralMeses = (n: number) => `${n} ${n === 1 ? 'mês' : 'meses'}`;
const exemploValor = (cents: number) => String(Math.round(cents / 100));

// Valor do clube no tempo: cada reajuste vale da competência dele em diante, e as linhas antigas
// ficam no histórico para os meses anteriores continuarem cobrados pelo valor da época.
function ValoresDoClube({ competencia, historico, padraoCents, carregando, editing, onAlterado }: {
  competencia: string; historico: MensalidadeValor[]; padraoCents: number; carregando: boolean; editing: boolean; onAlterado: () => void;
}) {
  const [valorTexto, setValorTexto] = useState('');
  const [vigenciaEscolhida, setVigenciaEscolhida] = useState<string | null>(null);
  const [motivo, setMotivo] = useState('');
  const [salvando, setSalvando] = useState(false);
  const [confirmar, setConfirmar] = useState<string | null>(null);
  const [removendo, setRemovendo] = useState(false);

  const ordenado = useMemo(() => [...historico].sort((a, b) => a.competencia.localeCompare(b.competencia)), [historico]);
  const vigencia = vigenciaEscolhida || competencia;
  const existente = ordenado.find(v => v.competencia === vigencia) ?? null;
  const emVigor = valorVigenteCents(ordenado, competencia, padraoCents);
  const exemplo = exemploValor(emVigor);

  const salvar = async () => {
    const cents = parseBRL(valorTexto);
    if (cents === undefined) { toast.error(`Digite um valor como ${exemplo} ou ${exemplo},00.`); return; }
    if (cents === null) { toast.error('Informe o novo valor da mensalidade do clube.'); return; }
    if (cents < 100) { toast.error('O valor mínimo é R$ 1,00.'); return; }
    setSalvando(true);
    try {
      await requestBackend('/api/mensalidade/valores', jsonInit('PUT', { competencia: vigencia, valor_cents: cents, observacao: motivo.trim() || null }));
      toast.success(`Mensalidade do clube: R$ ${brl(cents)} a partir de ${competenciaLabel(vigencia)}. Meses anteriores não mudam.`);
      setValorTexto(''); setMotivo(''); setVigenciaEscolhida(null);
      onAlterado();
    } catch (e) { toast.error(message(e)); }
    finally { setSalvando(false); }
  };

  const remover = async (comp: string) => {
    setRemovendo(true);
    try {
      await requestBackend(`/api/mensalidade/valores?competencia=${comp}`, { method: 'DELETE' });
      toast.success(`Reajuste de ${competenciaLabel(comp)} removido: o clube volta ao valor anterior nesse mês e nos seguintes.`);
      setConfirmar(null);
      onAlterado();
    } catch (e) { toast.error(message(e)); }
    finally { setRemovendo(false); }
  };

  return (
    <div className="panel ember-border mt-4 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="font-display text-xl uppercase tracking-wide text-bone">Valor da mensalidade</h2>
          <p className="mt-0.5 text-xs text-muted-foreground">O reajuste vale da competência escolhida em diante. Os meses anteriores ficam com o valor da época.</p>
        </div>
        <div className="text-right">
          <div className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">{competenciaLabel(competencia)}</div>
          <div className="font-display text-3xl leading-none text-bone">R$ {brl(emVigor)}</div>
        </div>
      </div>

      {editing && (
        <div className="mt-3 grid gap-2 sm:grid-cols-[120px_150px_minmax(0,1fr)_auto] sm:items-center">
          <Input value={valorTexto} onChange={e => setValorTexto(e.target.value)} inputMode="decimal"
            placeholder={`Novo valor (ex. ${exemplo})`} aria-label="Novo valor da mensalidade do clube" className="h-9 text-sm"
            onKeyDown={e => { if (e.key === 'Enter') void salvar(); }} />
          <Input type="month" value={vigencia} onChange={e => setVigenciaEscolhida(e.target.value || null)}
            aria-label="Competência em que o novo valor passa a valer" className="h-9 text-sm" />
          <Input value={motivo} onChange={e => setMotivo(e.target.value.slice(0, 200))} maxLength={200}
            placeholder="Motivo (opcional)" aria-label="Motivo do reajuste" className="h-9 text-sm"
            onKeyDown={e => { if (e.key === 'Enter') void salvar(); }} />
          <Button size="sm" disabled={salvando || !valorTexto.trim()} onClick={() => void salvar()} className="justify-self-start sm:justify-self-auto">
            <Banknote className="size-4" /> {salvando ? 'Salvando…' : existente ? 'Corrigir este mês' : 'Registrar reajuste'}
          </Button>
        </div>
      )}
      {editing && existente && <p className="mt-1.5 text-xs text-amber">{competenciaLabel(vigencia)} já tem reajuste de R$ {brl(existente.valor_cents)} — registrar de novo corrige esse mês, sem tocar nos anteriores.</p>}

      <div className="mt-3 border-t border-border pt-2">
        <div className="text-xs font-bold uppercase tracking-wide text-muted-foreground">Histórico de valores</div>
        {carregando ? <p className="mt-1 text-sm text-muted-foreground">Consultando o valor do clube…</p> : (
          <ul className="mt-1 divide-y divide-border">
            <li className="flex items-baseline gap-3 py-1.5">
              <span className="shrink-0 font-semibold tabular-nums text-bone">R$ {brl(padraoCents)}</span>
              <span className="min-w-0 flex-1 text-xs text-muted-foreground">Valor padrão do clube · vale antes do primeiro reajuste</span>
            </li>
            {ordenado.map(v => (
              <li key={v.id ?? v.competencia} className="flex items-baseline gap-3 py-1.5">
                <span className="shrink-0 font-semibold tabular-nums" style={{ color: v.competencia >= competencia ? 'var(--acid)' : 'var(--tan)' }}>R$ {brl(v.valor_cents)}</span>
                <span className="min-w-0 flex-1 text-xs text-muted-foreground">
                  desde {competenciaLabel(v.competencia)}{v.observacao ? ` · ${v.observacao}` : ''}
                  {v.created_by ? ` · lançado por ${v.created_by}` : ''}
                </span>
                {editing && (
                  <Button variant={confirmar === v.competencia ? 'default' : 'ghost'} size="sm" disabled={removendo}
                    onClick={() => (confirmar === v.competencia ? void remover(v.competencia) : setConfirmar(v.competencia))}>
                    <Trash2 className="size-3.5" /> {removendo && confirmar === v.competencia ? 'Removendo…' : confirmar === v.competencia ? 'Confirmar' : 'Remover'}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
        {!carregando && !ordenado.length && <p className="mt-1 text-xs text-muted-foreground">Nenhum reajuste registrado: o clube inteiro paga o valor padrão desde janeiro.</p>}
        {editing && confirmar && <p className="mt-1.5 text-xs text-amber">Remover o reajuste devolve {competenciaLabel(confirmar)} e os meses seguintes ao valor anterior.</p>}
      </div>
    </div>
  );
}

// Resumo do ano com a conta da planilha: arrecadado, em atraso, em aberto, quem pagou, quem deve e a imagem do grupo.
function ResumoAnual({ competencia, envios, onEnviado }: { competencia: string; envios: number; onEnviado: () => void }) {
  const { canEdit, canMensalidade, members, mensalidades } = useClub();
  const [resumo, setResumo] = useState<ResumoMensalidade | null>(null);
  const [imagem, setImagem] = useState<{ url: string; blob: Blob; nome: string } | null>(null);
  const [ampliado, setAmpliado] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [confirmar, setConfirmar] = useState(false);
  const [planilha, setPlanilha] = useState<{ automatico: boolean; atrasados: boolean; enviado: string | null } | null>(null);
  const [baixandoPlanilha, setBaixandoPlanilha] = useState(false);
  const [enviandoPlanilha, setEnviandoPlanilha] = useState(false);
  const [confirmarPlanilha, setConfirmarPlanilha] = useState(false);
  const [salvandoAuto, setSalvandoAuto] = useState(false);
  const [salvandoAtraso, setSalvandoAtraso] = useState(false);
  const [ano, mes] = competencia.split('-');
  const mesNumero = Number(mes);

  useEffect(() => {
    let ativo = true;
    setConfirmarPlanilha(false);
    requestBackend(`/api/mensalidade/relatorio?ano=${ano}&mes=${mesNumero}`)
      .then((r: { automatico: boolean; atrasados: boolean; enviado: string | null }) => { if (ativo) setPlanilha(r); })
      .catch(() => { if (ativo) setPlanilha(null); });
    return () => { ativo = false; };
  }, [ano, mesNumero, members, mensalidades, envios]);

  const baixarPlanilha = async () => {
    setBaixandoPlanilha(true);
    try {
      const blob = await fetchBlob(backendUrl(`/api/mensalidade/relatorio.xlsx?ano=${ano}&mes=${mesNumero}`));
      baixarBlob(blob, `mensalidades-${ano}-ate-${MES_CURTO[mesNumero - 1].toLowerCase()}.xlsx`);
      toast.success('Planilha do ano baixada.');
    } catch (e) { toast.error(message(e)); }
    finally { setBaixandoPlanilha(false); }
  };

  const enviarPlanilha = async (reenviar: boolean) => {
    setEnviandoPlanilha(true);
    try {
      await requestBackend('/api/mensalidade/relatorio/enviar', jsonInit('POST', { competencia, confirmar: reenviar }));
      toast.success(`Planilha atualizada até ${competenciaLabel(competencia)} enviada ao grupo Contas.`);
      onEnviado();
    } catch (e) {
      if (e instanceof RequestError && e.code === 'relatorio_ja_enviado') setConfirmarPlanilha(true);
      else toast.error(message(e));
    } finally { setEnviandoPlanilha(false); }
  };

  const alternarAuto = async (ativo: boolean) => {
    setSalvandoAuto(true);
    try {
      await requestBackend('/api/mensalidade/relatorio/automatico', jsonInit('PUT', { ativo }));
      setPlanilha(p => (p ? { ...p, automatico: ativo } : p));
      toast.success(ativo ? 'A planilha do ano passa a ser enviada ao encerrar a reunião ordinária, uma vez por mês.' : 'O envio automático da planilha foi desligado.');
    } catch (e) { toast.error(message(e)); }
    finally { setSalvandoAuto(false); }
  };

  const alternarAtraso = async (ativo: boolean) => {
    setSalvandoAtraso(true);
    try {
      await requestBackend('/api/mensalidade/atrasados/automatico', jsonInit('PUT', { ativo }));
      setPlanilha(p => (p ? { ...p, atrasados: ativo } : p));
      toast.success(ativo
        ? 'Ao encerrar a reunião ordinária, todo mês fechado sem pagamento fica lançado como atrasado.'
        : 'O atraso volta a ser lançado à mão, mês a mês.');
    } catch (e) { toast.error(message(e)); }
    finally { setSalvandoAtraso(false); }
  };

  // A imagem do grupo é o padrão do relatório (brasão, KPIs, tabela), desenhada aqui no navegador — o mesmo
  // arquivo que o app manda sozinho no dia 1 e no fim da reunião ordinária.
  useEffect(() => {
    let ativo = true;
    let url: string | null = null;
    setResumo(null);
    setConfirmar(false);
    setImagem(null);
    void (async () => {
      let dados: ResumoMensalidade;
      try {
        dados = await requestBackend(`/api/mensalidade/resumo?ano=${ano}&mes=${mesNumero}`);
      } catch { return; }
      if (!ativo) return;
      setResumo(dados);
      try {
        const arquivo = await imagemDoGrupo(dados, linhasDoGrupo(dados, members, mensalidades));
        if (!ativo) return;
        url = URL.createObjectURL(arquivo.blob);
        setImagem({ url, blob: arquivo.blob, nome: arquivo.nome });
      } catch { /* sem canvas e sem PNG: a tela segue com os números, só a pré-visualização fica vazia */ }
    })();
    return () => { ativo = false; if (url) URL.revokeObjectURL(url); };
  }, [ano, mesNumero, members, mensalidades, envios]);

  const enviar = async (reenviar: boolean) => {
    setEnviando(true);
    try {
      // O arquivo mostrado na tela é o que sobe: a imagem do grupo e a pré-visualização são a mesma coisa.
      const consulta = new URLSearchParams({ competencia });
      if (reenviar) consulta.set('confirmar', '1');
      const init: RequestInit = imagem
        ? { method: 'POST', headers: { 'content-type': imagem.blob.type || 'image/jpeg' }, body: imagem.blob }
        : jsonInit('POST', { competencia, confirmar: reenviar });
      await requestBackend(`/api/mensalidade/resumo/enviar?${consulta}`, { ...init, signal: AbortSignal.timeout(60_000) });
      toast.success(reenviar ? `Resumo de ${competenciaLabel(competencia)} reenviado ao grupo Contas.` : `Resumo de ${competenciaLabel(competencia)} enviado ao grupo Contas.`);
      onEnviado();
    } catch (e) {
      if (e instanceof RequestError && e.code === 'resumo_ja_enviado') setConfirmar(true);
      else toast.error(message(e));
    } finally { setEnviando(false); }
  };

  const baixar = () => {
    if (!imagem) return;
    const a = document.createElement('a');
    a.href = imagem.url; a.download = imagem.nome;
    a.click();
  };

  const emDia = resumo ? [...resumo.pagaram, ...resumo.isentos.map(i => ({ ...i, name: `${i.name} (isento)` }))] : [];
  const diaGeral = emDia.filter(x => !x.fixo), diaFixo = emDia.filter(x => x.fixo);
  const deveGeral = resumo?.devem.filter(d => !d.fixo) ?? [], deveFixo = resumo?.devem.filter(d => d.fixo) ?? [];
  const valorFixo = (lista: { valorCents: number }[]) => {
    const valores = [...new Set(lista.map(x => x.valorCents))];
    return valores.length === 1 ? ` · R$ ${brl(valores[0])}` : '';
  };
  const periodo = (d: ResumoDevendo) => (d.ate > d.de ? `${MES_CURTO[d.de - 1]}–${MES_CURTO[d.ate - 1]}` : MES_CURTO[d.ate - 1]);
  const listaDevedores = (lista: ResumoDevendo[]) => (
    <ul className="mt-1 divide-y divide-border">
      {lista.map(d => (
        <li key={d.id} className="flex items-baseline justify-between gap-3 py-1.5 text-sm">
          <span className="min-w-0 truncate font-semibold text-bone">{d.name}</span>
          <span className="shrink-0 text-xs text-muted-foreground">{periodo(d)} · {pluralMeses(d.meses)}</span>
          <span className="shrink-0 font-semibold tabular-nums" style={{ color: d.mesesAtrasados ? 'var(--blood)' : 'var(--amber)' }}>{brl(d.totalCents)}</span>
        </li>
      ))}
    </ul>
  );

  return (
    <div className="panel ember-border mt-4 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="font-display text-xl uppercase tracking-wide text-bone">Resumo do ano</h2>
          <p className="mt-0.5 text-xs text-muted-foreground">A mesma conta da planilha até {competenciaLabel(competencia)}: meses em aberto × R$ {brl(resumo?.valorPadraoCents ?? MENSALIDADE_PADRAO_CENTS)} (valor do clube no mês).</p>
        </div>
        {resumo?.enviado && <Pill hue="var(--acid)">Enviado em {quando(resumo.enviado)}</Pill>}
      </div>

      {!resumo ? <p className="mt-3 text-sm text-muted-foreground">Calculando o resumo…</p> : (
        <>
          <div className="mt-3 grid gap-2 sm:grid-cols-3">
            {[
              { rotulo: 'Arrecadado no ano', valor: resumo.arrecadadoAnoCents, cor: 'var(--acid)', nota: resumo.mesesConsiderados ? `${MES_CURTO[(resumo.desdeMes ?? 1) - 1].toLowerCase()} a ${MES_CURTO[(resumo.ateMes ?? resumo.mes) - 1].toLowerCase()}` : `livro-razão desde ${competenciaLabel(MENSALIDADE_DESDE).toLowerCase()}` },
              { rotulo: 'Em atraso', valor: resumo.atrasadoCents, cor: resumo.atrasadoCents ? 'var(--blood)' : 'var(--bone)', nota: pluralMeses(resumo.mesesAtrasados) },
              { rotulo: 'Em aberto', valor: resumo.emAbertoCents, cor: resumo.aPagarCents ? 'var(--amber)' : 'var(--bone)', nota: `à pagar no mês: ${brl(resumo.aPagarCents)}` },
            ].map(item => (
              <div key={item.rotulo} className="rounded-md border border-border bg-black/20 px-3 py-2">
                <div className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">{item.rotulo}</div>
                <div className="font-display text-2xl leading-tight" style={{ color: item.cor }}>{brl(item.valor)}</div>
                <div className="text-[11px] text-muted-foreground">{item.nota}</div>
              </div>
            ))}
          </div>

          <p className="mt-3 text-sm text-muted-foreground">
            {resumo.emDiaMes} de {resumo.membros} membros em dia em {competenciaLabel(competencia)}.
            {' '}{diaGeral.length ? diaGeral.map(x => x.name).join(', ') + '.' : 'Ninguém do geral pagou o mês até agora.'}
          </p>
          {diaFixo.length > 0 && (
            <p className="mt-1 text-sm text-muted-foreground">
              Nômades em dia ({diaFixo.length}){valorFixo(diaFixo)}: {diaFixo.map(x => x.name).join(', ')}.
            </p>
          )}

          <div className="mt-4">
            <div className="text-xs font-bold uppercase tracking-wide text-amber">Quem deve ({deveGeral.length})</div>
            {deveGeral.length === 0 ? <p className="mt-1 text-sm text-muted-foreground">Nenhum membro do geral em débito.</p> : listaDevedores(deveGeral)}
          </div>
          {deveFixo.length > 0 && (
            <div className="mt-4">
              <div className="text-xs font-bold uppercase tracking-wide text-tan">Nômades em aberto ({deveFixo.length}){valorFixo(deveFixo)}</div>
              {listaDevedores(deveFixo)}
            </div>
          )}
        </>
      )}

      <div className="mt-4">
        <div className="mb-1.5 flex items-center justify-between">
          <div className="text-xs font-bold uppercase tracking-wide text-bone">Imagem para o grupo</div>
          {imagem && <Button variant="ghost" size="sm" onClick={() => setAmpliado(v => !v)}>{ampliado ? 'Reduzir' : 'Ampliar'}</Button>}
        </div>
        <div className="overflow-x-auto rounded-md border border-border bg-[#16120d]">
          {imagem
            ? <img src={imagem.url} alt={`Resumo das mensalidades de ${competenciaLabel(competencia)}`} className={cn('block', ampliado ? 'w-max min-w-full' : 'w-full')} />
            : <div className="flex h-24 items-center justify-center text-xs text-muted-foreground">Gerando a imagem…</div>}
        </div>
      </div>

      <div className="mt-2 flex flex-wrap gap-1.5">
        <Button variant="outline" size="sm" disabled={!imagem} onClick={baixar}><Download className="size-4" /> Baixar imagem</Button>
        {canMensalidade && (
          <Button variant={confirmar ? 'default' : 'outline'} size="sm" disabled={!resumo || enviando} onClick={() => void enviar(confirmar)}>
            <Send className="size-4" /> {enviando ? 'Enviando…' : confirmar ? 'Enviar de novo' : 'Enviar no grupo Contas'}
          </Button>
        )}
      </div>
      {canMensalidade && confirmar && <p className="mt-1.5 text-xs text-amber">O resumo deste mês já foi ao grupo. Confirme para enviar uma segunda vez.</p>}

      <div className="mt-4 border-t border-border pt-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="font-display text-xl uppercase tracking-wide text-bone">Planilha do ano</h2>
            <p className="mt-0.5 text-xs text-muted-foreground">Uma linha por membro e uma coluna por mês, de {competenciaLabel(MENSALIDADE_DESDE)} até {competenciaLabel(competencia)}, com o valor do clube em cada mês e arrecadado, em atraso, a pagar e em aberto por membro e no total.</p>
          </div>
          {planilha?.enviado && <Pill hue="var(--acid)">Enviada em {quando(planilha.enviado)}</Pill>}
        </div>
        <div className="mt-3 flex flex-wrap gap-1.5">
          <Button variant="outline" size="sm" disabled={baixandoPlanilha} onClick={() => void baixarPlanilha()}>
            <Download className="size-4" /> {baixandoPlanilha ? 'Baixando…' : 'Baixar planilha (.xlsx)'}
          </Button>
          {canMensalidade && (
            <Button variant={confirmarPlanilha ? 'default' : 'outline'} size="sm" disabled={enviandoPlanilha} onClick={() => void enviarPlanilha(confirmarPlanilha)}>
              <Send className="size-4" /> {enviandoPlanilha ? 'Enviando…' : confirmarPlanilha ? 'Enviar de novo' : 'Enviar no grupo Contas'}
            </Button>
          )}
        </div>
        {canMensalidade && confirmarPlanilha && <p className="mt-1.5 text-xs text-amber">A planilha atualizada até este mês já foi ao grupo. Confirme para enviar uma segunda vez.</p>}
        {canEdit && planilha && (
          <div className="mt-3 flex items-center justify-between gap-3 rounded-md border border-border bg-black/20 px-3 py-2">
            <div className="min-w-0">
              <label htmlFor="relatorio-automatico" className="text-sm font-semibold text-bone">Enviar ao encerrar a reunião mensal</label>
              <div className="text-xs text-muted-foreground">Ao encerrar uma reunião ordinária, a planilha do ano até o mês dela vai ao grupo Contas. Uma vez por mês.</div>
            </div>
            <Switch id="relatorio-automatico" checked={planilha.automatico} disabled={salvandoAuto} onCheckedChange={v => void alternarAuto(v)} />
          </div>
        )}
        {canMensalidade && planilha && (
          <div className="mt-2 flex items-center justify-between gap-3 rounded-md border border-border bg-black/20 px-3 py-2">
            <div className="min-w-0">
              <label htmlFor="atrasados-automatico" className="text-sm font-semibold text-bone">Lançar atraso ao encerrar a reunião</label>
              <div className="text-xs text-muted-foreground">Todo mês já fechado sem pagamento vira lançamento <strong>Atrasado</strong> no quadro. Quem pagou ou é isento não muda, e o mês da reunião continua no prazo.</div>
            </div>
            <Switch id="atrasados-automatico" checked={planilha.atrasados} disabled={salvandoAtraso} onCheckedChange={v => void alternarAtraso(v)} />
          </div>
        )}
      </div>
    </div>
  );
}

export function Mensalidade() {
  const { members, mensalidades, canMensalidade, setMensalidade, reloadMembers } = useClub();
  const hoje = currentCompetencia();
  const [competencia, setCompetencia] = useState(hoje);
  const [filtro, setFiltro] = useState<Filtro>('todos');
  const [query, setQuery] = useState('');
  const [incluirInativos, setIncluirInativos] = useState(false);
  const [busy, setBusy] = useState<Set<string>>(new Set());
  const [exportando, setExportando] = useState<'pdf' | 'share' | 'jpeg' | 'xlsx' | null>(null);
  const [envios, setEnvios] = useState(0);
  const [editarValores, setEditarValores] = useState(false);
  const [valores, setValores] = useState<MensalidadeValores | null>(null);

  useEffect(() => {
    let ativo = true;
    requestBackend('/api/mensalidade/valores')
      .then((r: MensalidadeValores) => { if (ativo) setValores(r); })
      .catch(() => { if (ativo) setValores(null); });
    return () => { ativo = false; };
  }, [envios, mensalidades]);

  const padraoCents = valores?.padraoCents ?? MENSALIDADE_PADRAO_CENTS;
  const historicoValores = valores?.valores ?? [];
  // O quadro, a imagem e a planilha do mês usam o valor do clube que vigora na competência aberta.
  const emVigor = valorVigenteCents(historicoValores, competencia, padraoCents);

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
      .filter(m => !q || `${m.name} ${m.nickname ?? ''} ${memberLabel(m)}`.toLowerCase().includes(q));
  }, [members, porMembro, filtro, query, incluirInativos]);

  const marcar = async (memberId: string, status: MensalidadeStatus, observacao?: string | null) => {
    setBusy(prev => new Set(prev).add(memberId));
    try { await setMensalidade(memberId, competencia, status, observacao); }
    catch { /* o store reverte e explica o erro */ }
    finally { setBusy(prev => { const n = new Set(prev); n.delete(memberId); return n; }); }
  };

  const salvarValor = async (m: Member, cents: number | null) => {
    try {
      await requestBackend('/api/mensalidade/valor', jsonInit('PUT', { member_id: m.id, mensalidade_cents: cents }));
      toast.success(cents ? `Mensalidade de ${m.name}: R$ ${brl(cents)}.` : `${m.name} volta a pagar o valor do clube (R$ ${brl(emVigor)} em ${competenciaLabel(competencia)}).`);
      await reloadMembers();
    } catch (e) { toast.error(message(e)); }
  };

  const exportar = async (modo: 'pdf' | 'share' | 'jpeg' | 'xlsx') => {
    setExportando(modo);
    try {
      const recorte = [
        FILTROS.find(f => f.key === filtro)?.label,
        incluirInativos ? 'inclui inativos' : null,
        query.trim() ? `busca “${query.trim()}”` : null,
      ].filter(Boolean).join(' · ') || null;
      const resumo = { competencia, percentual, emDia, total, contagem, recorte };
      const linhas = lista.map(m => ({ member: m, status: porMembro.get(m.id)?.status ?? 'pendente', observacao: porMembro.get(m.id)?.observacao ?? null }));
      const arquivo = modo === 'jpeg' ? await gerarMensalidadeJpeg(resumo, linhas, emVigor)
        : modo === 'xlsx' ? await gerarMensalidadeXlsx(resumo, linhas, emVigor)
          : await gerarMensalidadePdf(resumo, linhas);
      const { blob, nome } = arquivo;
      if (modo === 'share') {
        const resultado = await compartilharPdf(blob, nome,
          `Mensalidades de ${competenciaLabel(competencia)} — ${percentual}% de adimplência, ${emDia} de ${total} membros em dia.`);
        if (resultado === 'baixado') toast('Este aparelho não compartilha arquivos; baixei o PDF para você anexar.');
      } else {
        baixarBlob(blob, nome);
        toast.success(`${modo === 'pdf' ? 'PDF' : modo === 'jpeg' ? 'Imagem' : 'Planilha'} de ${competenciaLabel(competencia)} baixad${modo === 'pdf' ? 'o' : 'a'}.`);
      }
    } catch (error) {
      if ((error as Error)?.name !== 'AbortError') toast.error('Não foi possível gerar o arquivo das mensalidades.');
    } finally { setExportando(null); }
  };

  return (
    <div className="animate-fade-up">
      <PageHeader title="Mensalidades" subtitle="Quadro por competência. Todos os membros consultam; a edição é do responsável pela mensalidade e da administração."
        actions={
          <>
            <div className="flex items-center gap-1.5">
              <Button variant="outline" size="icon-sm" aria-label="Mês anterior" disabled={competencia <= MENSALIDADE_DESDE} onClick={() => setCompetencia(c => shiftCompetencia(c, -1))}><ChevronLeft className="size-4" /></Button>
              <span className="min-w-[150px] text-center font-display text-lg uppercase tracking-wide text-bone">{competenciaLabel(competencia)}</span>
              <Button variant="outline" size="icon-sm" aria-label="Próximo mês" onClick={() => setCompetencia(c => shiftCompetencia(c, 1))}><ChevronRight className="size-4" /></Button>
              {competencia !== hoje && <Button variant="ghost" size="sm" onClick={() => setCompetencia(hoje)}>Hoje</Button>}
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <Button variant="outline" size="sm" disabled={!lista.length || !!exportando} onClick={() => void exportar('pdf')}>
                <FileDown className="size-4" /> PDF
              </Button>
              <Button variant="outline" size="sm" disabled={!lista.length || !!exportando} onClick={() => void exportar('jpeg')}>
                <Image className="size-4" /> Imagem
              </Button>
              <Button variant="outline" size="sm" disabled={!lista.length || !!exportando} onClick={() => void exportar('xlsx')}>
                <Table className="size-4" /> Planilha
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

      <ValoresDoClube competencia={competencia} historico={historicoValores} padraoCents={padraoCents}
        carregando={!valores} editing={canMensalidade} onAlterado={() => setEnvios(v => v + 1)} />

      <ResumoAnual competencia={competencia} envios={envios} onEnviado={() => setEnvios(v => v + 1)} />

      <div className="my-4 flex flex-wrap items-center gap-2">
        <div className="flex gap-1.5">
          {FILTROS.map(f => (
            <button key={f.key} onClick={() => setFiltro(f.key)}
              className={cn('rounded-full border px-3 py-1 text-xs font-semibold transition-colors', filtro === f.key ? 'border-amber bg-amber/15 text-amber' : 'border-border text-muted-foreground hover:text-bone')}>{f.label}</button>
          ))}
        </div>
        <button onClick={() => setIncluirInativos(v => !v)}
          className={cn('rounded-full border px-3 py-1 text-xs font-semibold transition-colors', incluirInativos ? 'border-amber bg-amber/15 text-amber' : 'border-border text-muted-foreground hover:text-bone')}>Incluir inativos</button>
        {canMensalidade && (
          <button onClick={() => setEditarValores(v => !v)}
            className={cn('rounded-full border px-3 py-1 text-xs font-semibold transition-colors', editarValores ? 'border-amber bg-amber/15 text-amber' : 'border-border text-muted-foreground hover:text-bone')}>Valores</button>
        )}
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
                      <UserAvatar name={m.nickname || m.name} size={40} hue={cargoHue(m.cargo)} photo={photoSrc(`/api/members/${m.id}/photo`, m.photo_version)} />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="truncate font-semibold text-bone">{m.name}</span>
                          {m.nickname && <span className="truncate text-xs text-amber">“{m.nickname}”</span>}
                          {!m.active && <Pill hue="var(--tan)">Inativo</Pill>}
                        </div>
                        <div className="mt-1 truncate text-[11px] font-bold uppercase tracking-wide" style={{ color: cargoHue(m.cargo) }}>{memberLabel(m)}</div>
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

                    {canMensalidade && editarValores && (
                      <Input key={`valor:${m.id}:${m.mensalidade_cents ?? 'padrao'}`} defaultValue={m.mensalidade_cents ? brl(m.mensalidade_cents) : ''} disabled={bloqueado}
                        inputMode="decimal" placeholder={`Valor próprio (padrão do clube: R$ ${brl(emVigor)})`} aria-label={`Valor da mensalidade de ${m.name}`} className="h-8 text-xs"
                        onBlur={e => {
                          const v = parseBRL(e.target.value);
                          const exemplo = exemploValor(emVigor);
                          if (v === undefined) { toast.error(`Digite um valor como ${exemplo} ou ${exemplo},00.`); e.target.value = m.mensalidade_cents ? brl(m.mensalidade_cents) : ''; return; }
                          if (v === (m.mensalidade_cents ?? null)) return;
                          void salvarValor(m, v);
                        }}
                        onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
                    )}
                  </div>
                );
              })}
            </div>}
    </div>
  );
}
