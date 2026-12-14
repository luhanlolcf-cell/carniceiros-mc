import { useMemo, useState } from 'react';
import { Boxes, FileDown, ImageOff, Info, Minus, Package, PackageX, Plus, Share2, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { useClub } from '@/store';
import type { EstoqueItem } from '@/types';
import { baixarBlob, compartilharPdf, gerarEstoquePdf } from '@/lib/estoquePdf';
import { GRUPO_HUE, GRUPO_ORDEM, fichaDo } from '@/lib/estoqueCatalogo';
import { ConfirmDialog, PageHeader, Spinner } from '@/components/common';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

const MAX_QTD = 1_000_000;
// Uma só escrita para o nome do item, com ou sem permissão de edição.
const NOME = 'text-[15px] font-semibold leading-snug text-bone break-words';

function lerQuantidade(raw: string): number | null {
  const t = raw.trim().replace(',', '.');
  if (!t) return null;
  const q = Number(t);
  if (!Number.isInteger(q) || q < 0 || q > MAX_QTD) return null;
  return q;
}

function Foto({ src, nome, zerado }: { src: string | null; nome: string; zerado: boolean }) {
  const [quebrada, setQuebrada] = useState(false);
  return (
    <span className="relative grid size-[68px] shrink-0 place-items-center overflow-hidden rounded-lg border border-border bg-gradient-to-b from-[#f7efe2] to-[#e6d8c3]">
      {src && !quebrada
        ? <img src={src} alt={nome} width={68} height={68} loading="lazy" decoding="async" onError={() => setQuebrada(true)} className="size-full object-contain p-1" />
        : <ImageOff className="size-6 text-[#8a6f52]" aria-label="Sem foto" />}
      {zerado && <span className="absolute inset-0 bg-asphalt/70" />}
    </span>
  );
}

export function Estoque() {
  const { estoque, canEstoque, saveEstoqueItem, deleteEstoqueItem, reloadEstoque } = useClub();
  const [produto, setProduto] = useState('');
  const [qtdTexto, setQtdTexto] = useState('1');
  const [criando, setCriando] = useState(false);
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [removendo, setRemovendo] = useState<EstoqueItem | null>(null);
  const [exportando, setExportando] = useState<'pdf' | 'share' | null>(null);

  const unidades = estoque.reduce((soma, i) => soma + i.quantidade, 0);
  const zerados = useMemo(() => estoque.filter(i => i.quantidade === 0), [estoque]);
  const fichas = useMemo(() => new Map(estoque.map(i => [i.id ?? '', fichaDo(i.produto)])), [estoque]);
  const grupos = useMemo(() => {
    const ordem = new Map(GRUPO_ORDEM.map((g, k) => [g, k]));
    const ordenar = new Intl.Collator('pt-BR', { sensitivity: 'base', numeric: true });
    return GRUPO_ORDEM.map(grupo => ({
      grupo,
      itens: estoque.filter(i => fichas.get(i.id ?? '')?.grupo === grupo)
        .sort((a, b) => ordenar.compare(fichas.get(a.id ?? '')?.nome ?? '', fichas.get(b.id ?? '')?.nome ?? '')),
    })).filter(g => g.itens.length);
  }, [estoque, fichas]);

  const ajustar = async (item: EstoqueItem, patch: Partial<EstoqueItem>) => {
    const id = item.id;
    if (!id) return;
    const next = { produto: patch.produto ?? item.produto, quantidade: patch.quantidade ?? item.quantidade };
    if (next.produto.trim() === item.produto.trim() && next.quantidade === item.quantidade) return;
    setOcupado(id);
    try { await saveEstoqueItem({ ...item, ...next }); }
    catch { /* o store reverte e explica o erro */ }
    finally { setOcupado(null); }
  };

  const criar = async () => {
    const nome = produto.trim();
    const quantidade = lerQuantidade(qtdTexto);
    if (!nome) { toast.error('Informe o nome do produto.'); return; }
    if (quantidade === null) { toast.error('A quantidade precisa ser um número inteiro de 0 a 1.000.000.'); return; }
    if (estoque.some(i => i.produto.trim().toLowerCase() === nome.toLowerCase())) {
      toast('Este produto já está no estoque. Ajuste a quantidade no item existente.');
      return;
    }
    setCriando(true);
    try {
      const row = await saveEstoqueItem({ produto: nome, quantidade });
      if (row) { setProduto(''); setQtdTexto('1'); }
    } catch { /* o store explica a falha */ }
    finally { setCriando(false); }
  };

  const exportar = async (modo: 'pdf' | 'share') => {
    setExportando(modo);
    try {
      const { blob, nome } = await gerarEstoquePdf(estoque);
      const texto = `Estoque do clube: ${estoque.length} itens, ${unidades} unidade${unidades === 1 ? '' : 's'}${zerados.length ? `, ${zerados.length} sem estoque` : ''}.`;
      if (modo === 'pdf') { baixarBlob(blob, nome); toast.success('Relatório de estoque gerado.'); }
      else {
        const resultado = await compartilharPdf(blob, nome, texto);
        if (resultado === 'baixado') toast('Este aparelho não compartilha arquivos; baixei o PDF para você anexar no WhatsApp.');
      }
    } catch (error) {
      if ((error as Error)?.name !== 'AbortError') toast.error('Não foi possível gerar o PDF do estoque.');
    } finally { setExportando(null); }
  };

  const contadores = [
    { rotulo: 'Itens cadastrados', valor: estoque.length, detalhe: grupos.length ? `${grupos.length} grupo${grupos.length === 1 ? '' : 's'}` : 'sem itens' },
    { rotulo: 'Unidades na sede', valor: unidades, detalhe: 'soma de todos os itens' },
    { rotulo: 'Sem estoque', valor: zerados.length, detalhe: zerados.length ? 'precisa reposição' : 'nada zerado', alerta: zerados.length > 0 },
  ];

  return (
    <div className="animate-fade-up">
      <PageHeader title="Estoque do clube" subtitle="O que há na sede, item por item, com relatório em PDF para a diretoria."
        actions={
          <div className="flex items-center gap-1.5">
            <Button variant="outline" size="sm" disabled={!!exportando || !estoque.length} onClick={() => void exportar('pdf')}><FileDown className="size-4" /> PDF</Button>
            <Button variant="outline" size="sm" disabled={!!exportando || !estoque.length} onClick={() => void exportar('share')}><Share2 className="size-4" /> Compartilhar</Button>
            <Button variant="ghost" size="sm" disabled={!!exportando} onClick={() => void reloadEstoque()}>Atualizar</Button>
          </div>
        } />

      {!canEstoque && (
        <div className="mb-4 flex items-start gap-2 rounded-lg border border-steel/40 bg-steel/10 px-3 py-2 text-xs text-bone">
          <Info className="mt-0.5 size-4 shrink-0 text-steel" />
          <span>Todos os membros consultam o estoque. Cadastrar, ajustar e excluir itens é da diretoria e do conselho.</span>
        </div>
      )}

      <section className="panel ember-border relative overflow-hidden" aria-label="Resumo do estoque">
        <div className="marca-passo absolute inset-x-0 top-0 h-2" />
        <div className="grid grid-cols-3 divide-x divide-border">
          {contadores.map(c => (
            <div key={c.rotulo} className="flex min-w-0 flex-col gap-1 px-3 py-4 sm:px-5">
              <div className={cn('font-display text-3xl leading-none sm:text-4xl', c.alerta ? 'text-blood-bright' : 'text-bone')}>{c.valor}</div>
              <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{c.rotulo}</div>
              <div className="hidden text-xs text-muted-foreground/80 sm:block">{c.detalhe}</div>
            </div>
          ))}
        </div>
      </section>

      {canEstoque && (
        <div className="panel mt-4 p-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-bone"><Boxes className="size-4 text-amber" /> Cadastrar produto</div>
          <div className="mt-3 grid grid-cols-[minmax(0,1fr)_88px] items-end gap-2 sm:flex sm:flex-nowrap">
            <label className="grid min-w-0 gap-1 sm:flex-1">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Produto</span>
              <Input value={produto} maxLength={120} disabled={criando} placeholder="Ex.: Fanta – lata" aria-label="Nome do produto" className="h-11 text-base"
                onChange={e => setProduto(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') void criar(); }} />
            </label>
            <label className="grid min-w-0 gap-1 sm:w-[88px]">
              <Input value={qtdTexto} inputMode="numeric" disabled={criando} placeholder="1" aria-label="Quantidade" className="h-11 text-center text-base"
                onChange={e => setQtdTexto(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') void criar(); }} />
            </label>
            <Button className="col-span-2 h-11 sm:w-auto" disabled={criando} onClick={() => void criar()}>{criando ? <Spinner /> : <Plus className="size-4" />} Adicionar</Button>
          </div>
          <p className="mt-2.5 text-xs text-muted-foreground/80">Escreva no padrão “Marca – apresentação”. Produtos conhecidos ganham foto e grupo; os outros aparecem com a marca de sem foto.</p>
        </div>
      )}

      {!estoque.length
        ? <div className="panel mt-4 flex flex-wrap items-center gap-3 p-5 text-sm text-muted-foreground"><Package className="size-5 shrink-0 text-amber" /> Nenhum produto cadastrado ainda{canEstoque ? ' — use o formulário acima para começar o inventário.' : ' — assim que a diretoria cadastrar, aparece aqui.'}</div>
        : grupos.map(({ grupo, itens }) => (
          <section key={grupo} className="mt-5" aria-label={grupo}>
            <div className="mb-2 flex items-baseline gap-2 px-1">
              <span className="size-1.5 shrink-0 rounded-full" style={{ background: GRUPO_HUE[grupo] }} />
              <h2 className="text-xs font-bold uppercase tracking-[0.18em] text-bone">{grupo}</h2>
              <span className="text-xs text-muted-foreground">{itens.length} item{itens.length === 1 ? '' : 's'}</span>
            </div>
            <div className="grid gap-2 md:grid-cols-2">
              {itens.map(item => {
                const id = item.id ?? '';
                const ficha = fichas.get(id) ?? fichaDo(item.produto);
                const ocupadoAqui = ocupado === id;
                const zerado = item.quantidade === 0;
                return (
                  <div key={id} className={cn('panel flex items-center gap-3 p-2.5 transition-opacity sm:p-3', ocupadoAqui && 'opacity-60', zerado && 'border-blood/50 bg-blood/5')}>
                    <Foto src={ficha.foto} nome={ficha.nome} zerado={zerado} />
                    <div className="flex min-w-0 flex-1 flex-col gap-2">
                      <div className="flex items-start gap-2">
                      {canEstoque ? (
                        <Input key={`${id}:nome:${item.produto}`} defaultValue={ficha.nome} disabled={ocupadoAqui} maxLength={120} aria-label={`Nome de ${ficha.nome}`}
                          className={cn(NOME, '-mx-1 h-auto min-w-0 flex-1 rounded-md border-0 bg-transparent px-1 py-0.5 text-left shadow-none hover:bg-accent/70 focus-visible:ring-2 focus-visible:ring-ring/40 dark:bg-transparent')}
                          onBlur={e => void ajustar(item, { produto: e.target.value })}
                          onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
                      ) : <span className={cn(NOME, 'min-w-0 flex-1')}>{ficha.nome}</span>}

                      {zerado && <span className="shrink-0 rounded-full border border-blood/45 bg-blood/15 px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide text-blood-bright">Sem estoque</span>}
                      </div>

                      {canEstoque ? (
                        <div className="flex shrink-0 items-center gap-1.5">
                          <Button variant="outline" aria-label={`Retirar uma unidade de ${ficha.nome}`} className="size-11" disabled={ocupadoAqui || zerado}
                            onClick={() => void ajustar(item, { quantidade: item.quantidade - 1 })}><Minus className="size-4" /></Button>
                          <Input key={`${id}:qtd:${item.quantidade}`} defaultValue={String(item.quantidade)} disabled={ocupadoAqui} inputMode="numeric" aria-label={`Quantidade de ${ficha.nome}`}
                            className="h-11 w-14 px-0 text-center text-base font-bold tabular-nums"
                            onBlur={e => {
                              const q = lerQuantidade(e.target.value);
                              if (q === null) { toast.error('Quantidade inválida: use um número inteiro.'); e.target.value = String(item.quantidade); return; }
                              void ajustar(item, { quantidade: q });
                            }}
                            onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
                          <Button variant="outline" aria-label={`Acrescentar uma unidade de ${ficha.nome}`} className="size-11" disabled={ocupadoAqui}
                            onClick={() => void ajustar(item, { quantidade: Math.min(MAX_QTD, item.quantidade + 1) })}><Plus className="size-4" /></Button>
                          <Button variant="ghost" className="ml-1 size-11 text-muted-foreground hover:text-blood-bright" disabled={ocupadoAqui} aria-label={`Remover ${ficha.nome} do estoque`}
                            onClick={() => setRemovendo(item)}><Trash2 className="size-4" /></Button>
                        </div>
                      ) : (
                        <div className="flex shrink-0 items-baseline gap-1">
                          <span className={cn('font-display text-3xl leading-none tabular-nums', zerado ? 'text-blood-bright' : 'text-bone')}>{item.quantidade}</span>
                          <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">un.</span>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        ))}

      <ConfirmDialog open={!!removendo} onOpenChange={v => { if (!v) setRemovendo(null); }} destructive title="Remover do estoque"
        description={`“${removendo ? fichaDo(removendo.produto).nome : ''}” sai da lista de produtos do clube. Ainda dá para desfazer logo depois de confirmar.`}
        confirmLabel="Remover" onConfirm={() => {
          const alvo = removendo;
          setRemovendo(null);
          if (alvo?.id) void deleteEstoqueItem(alvo.id).catch(() => { /* o store explica a falha */ });
        }} />
    </div>
  );
}
