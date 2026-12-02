import { useMemo, useState } from 'react';
import { Boxes, FileDown, Info, Minus, Package, PackageX, Plus, Share2, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { useClub } from '@/store';
import type { EstoqueItem } from '@/types';
import { baixarBlob, compartilharPdf, gerarEstoquePdf } from '@/lib/estoquePdf';
import { ConfirmDialog, PageHeader, Pill, Spinner } from '@/components/common';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

const MAX_QTD = 1_000_000;

function lerQuantidade(raw: string): number | null {
  const t = raw.trim().replace(',', '.');
  if (!t) return null;
  const q = Number(t);
  if (!Number.isInteger(q) || q < 0 || q > MAX_QTD) return null;
  return q;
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
      toast('Este produto já está no estoque. Ajuste a quantidade na linha existente.');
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

      <div className="panel ember-border relative overflow-hidden p-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Itens cadastrados</div>
            <div className="mt-1 font-display text-4xl leading-none text-bone">{estoque.length}</div>
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs">
              <span className="inline-flex items-center gap-1 font-semibold" style={{ color: 'var(--acid)' }}><Package className="size-3.5" /> {unidades} unidade{unidades === 1 ? '' : 's'}</span>
              <span className="text-muted-foreground">·</span>
              <span className="inline-flex items-center gap-1 font-semibold" style={{ color: zerados.length ? 'var(--blood)' : 'var(--muted-foreground)' }}>
                <PackageX className="size-3.5" /> {zerados.length ? `${zerados.length} sem estoque` : 'nada zerado'}
              </span>
            </div>
          </div>
          {zerados.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              {zerados.map(i => <Pill key={i.id} hue="var(--blood)">reposição: {i.produto}</Pill>)}
            </div>
          )}
        </div>
      </div>

      {canEstoque && (
        <div className="panel mt-4 p-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-bone"><Boxes className="size-4 text-amber" /> Cadastrar produto</div>
          <div className="mt-3 flex flex-wrap items-end gap-2">
            <label className="grid min-w-[220px] flex-1 gap-1">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Produto</span>
              <Input value={produto} maxLength={120} disabled={criando} placeholder="Ex.: Copo descartável 300ml (cento)" aria-label="Nome do produto" className="h-9 text-sm"
                onChange={e => setProduto(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') void criar(); }} />
            </label>
            <label className="grid w-[110px] gap-1">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Quantidade</span>
              <Input value={qtdTexto} inputMode="numeric" disabled={criando} placeholder="1" aria-label="Quantidade" className="h-9 text-sm"
                onChange={e => setQtdTexto(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') void criar(); }} />
            </label>
            <Button size="sm" disabled={criando} onClick={() => void criar()}>{criando ? <Spinner /> : <Plus className="size-4" />} Adicionar</Button>
          </div>
        </div>
      )}

      {!estoque.length
        ? <div className="panel mt-4 flex flex-wrap items-center gap-3 p-5 text-sm text-muted-foreground"><Package className="size-5 shrink-0 text-amber" /> Nenhum produto cadastrado ainda{canEstoque ? ' — use o formulário acima para começar o inventário.' : ' — assim que a diretoria cadastrar, aparece aqui.'}</div>
        : (
          <div className="mt-4 grid gap-2">
            {estoque.map(item => {
              const id = item.id ?? '';
              const ocupadoAqui = ocupado === id;
              const zerado = item.quantidade === 0;
              return (
                <div key={id} className={cn('panel flex flex-wrap items-center gap-2 p-3 transition-opacity', ocupadoAqui && 'opacity-60', zerado && 'border-blood/40 bg-blood/5')}>
                  <span className={cn('grid size-9 shrink-0 place-items-center rounded-lg border', zerado ? 'border-blood/40 bg-blood/10 text-blood-bright' : 'border-acid/40 bg-acid/10 text-acid')}>
                    {zerado ? <PackageX className="size-4" /> : <Package className="size-4" />}
                  </span>
                  {canEstoque ? (
                    <Input key={`${id}:nome:${item.produto}`} defaultValue={item.produto} disabled={ocupadoAqui} maxLength={120} aria-label={`Nome de ${item.produto}`}
                      className="h-9 min-w-[180px] flex-1 text-sm font-semibold"
                      onBlur={e => void ajustar(item, { produto: e.target.value })}
                      onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
                  ) : <span className="min-w-0 flex-1 truncate text-sm font-semibold text-bone" title={item.produto}>{item.produto}</span>}
                  <div className="flex items-center gap-1.5">
                    {canEstoque && <Button variant="outline" size="icon-sm" aria-label={`Retirar uma unidade de ${item.produto}`} disabled={ocupadoAqui || item.quantidade === 0}
                      onClick={() => void ajustar(item, { quantidade: Math.max(0, item.quantidade - 1) })}><Minus className="size-4" /></Button>}
                    {canEstoque ? (
                      <Input key={`${id}:qtd:${item.quantidade}`} defaultValue={String(item.quantidade)} disabled={ocupadoAqui} inputMode="numeric" aria-label={`Quantidade de ${item.produto}`}
                        className="h-9 w-16 text-center text-sm font-bold"
                        onBlur={e => {
                          const q = lerQuantidade(e.target.value);
                          if (q === null) { toast.error('Quantidade inválida: use um número inteiro.'); e.target.value = String(item.quantidade); return; }
                          void ajustar(item, { quantidade: q });
                        }}
                        onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
                    ) : <Pill hue={zerado ? 'var(--blood)' : 'var(--acid)'}>{item.quantidade} un.</Pill>}
                    {canEstoque && <Button variant="outline" size="icon-sm" aria-label={`Acrescentar uma unidade de ${item.produto}`} disabled={ocupadoAqui}
                      onClick={() => void ajustar(item, { quantidade: Math.min(MAX_QTD, item.quantidade + 1) })}><Plus className="size-4" /></Button>}
                  </div>
                  {canEstoque && <Button variant="ghost" size="sm" disabled={ocupadoAqui} aria-label={`Remover ${item.produto} do estoque`}
                    onClick={() => setRemovendo(item)}>
                    <Trash2 className="size-4" />
                  </Button>}
                </div>
              );
            })}
          </div>
        )}

      <ConfirmDialog open={!!removendo} onOpenChange={v => { if (!v) setRemovendo(null); }} destructive title="Remover do estoque"
        description={`“${removendo?.produto ?? ''}” sai da lista de produtos do clube. Ainda dá para desfazer logo depois de confirmar.`}
        confirmLabel="Remover" onConfirm={() => {
          const alvo = removendo;
          setRemovendo(null);
          if (alvo?.id) void deleteEstoqueItem(alvo.id).catch(() => { /* o store explica a falha */ });
        }} />
    </div>
  );
}
