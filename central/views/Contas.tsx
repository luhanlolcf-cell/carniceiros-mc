import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { Beer, CheckCircle2, ChevronLeft, ChevronRight, Clock, Droplets, FileDown, FileText, Home, Info, Link2, Plus, Share2, Sparkles, Trash2, Upload, Wifi, XCircle, Zap } from 'lucide-react';
import { toast } from 'sonner';
import { useClub } from '@/store';
import { backendUrl, fetchBlob } from '@/api';
import { CONTAS_CATEGORIAS, CONTAS_SLUG, CONTAS_STATUS, type Conta, type ContaLeitura, type ContaNota, type ContaStatus } from '@/types';
import { CONTAS_STATUS_META, brl, competenciaLabel, contaHue, currentCompetencia, marcarSaida, parseBRL, shiftCompetencia } from '@/lib/format';
import { baixarBlob, compartilharPdf, gerarContasPdf, montarContas } from '@/lib/contasPdf';
import { PageHeader, Pill } from '@/components/common';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

const ICONE: Record<string, typeof Home> = { Aluguel: Home, 'Água': Droplets, Luz: Zap, Internet: Wifi };
// Vencimento e pagamento chegam como YYYY-MM-DD sem fuso: recortar evita o dia deslocado do Date.
const dia = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;

function useObjectUrl(blob: Blob | null): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!blob) { setUrl(null); return; }
    const next = URL.createObjectURL(blob);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [blob]);
  return url;
}

const LINK_CLASSE = 'inline-flex items-center gap-1 rounded-md border border-steel/40 bg-steel/10 px-2 py-1 text-[11px] font-bold uppercase tracking-wide text-steel transition-colors hover:bg-steel/20';

// O anexo é baixado como Blob: um <img> de PDF faz o Android entregar a página ao visualizador de
// documentos e a aba pode ser descartada ao voltar. Aqui o PDF vira botão abrir/baixar.
function Comprovante({ categoria, url, blob, erro }: { categoria: string; url: string; blob: Blob | null; erro: boolean }) {
  const imagem = blob?.type.startsWith('image/') ? blob : null;
  const foto = useObjectUrl(imagem);
  const [quebrada, setQuebrada] = useState(false);
  if (erro) return <a href={url} target="_blank" rel="noreferrer" onClick={marcarSaida} className={LINK_CLASSE}><FileText className="size-3.5" /> Abrir comprovante</a>;
  if (!blob) return <p className="text-xs text-muted-foreground">Carregando o comprovante…</p>;
  if (imagem) {
    if (quebrada || !foto) return <p className="text-xs text-muted-foreground">A foto do comprovante não abriu neste aparelho. <a href={url} target="_blank" rel="noreferrer" onClick={marcarSaida} className="font-semibold text-steel underline underline-offset-2">Abrir em outra aba</a>.</p>;
    return (
      <a href={url} target="_blank" rel="noreferrer" onClick={marcarSaida} title="Abrir comprovante em outra aba" className="group relative block">
        <img src={foto} alt={`Comprovante de ${categoria}`} onError={() => setQuebrada(true)}
          className="h-20 w-full rounded-lg border border-white/10 object-cover object-top transition-transform group-hover:scale-[1.01]" />
      </a>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-2.5 py-2">
      <FileText className="size-4 shrink-0 text-steel" />
      <span className="min-w-0 flex-1 truncate text-xs text-bone">Nota em PDF anexada</span>
      <a href={url} target="_blank" rel="noreferrer" onClick={marcarSaida} className={LINK_CLASSE}>Abrir</a>
      <a href={url} download aria-label={`Baixar o comprovante de ${categoria}`} className={LINK_CLASSE}><FileDown className="size-3.5" /> Baixar</a>
    </div>
  );
}

// Anexar e ler com a IA é o mesmo fluxo do comprovante fixo e da nota avulsa. Compartilhado de propósito:
// a prévia do PDF, o arquivo que já está em mãos e o estado de leitura têm detalhes que não podem divergir.
function usoAnexoIA({ nome, temAnexo, anexourl, onAttach, onLer }: {
  nome: string;
  temAnexo: boolean;
  anexourl: string;
  onAttach: (file: File) => Promise<unknown>;
  onLer: (anexo?: Blob) => Promise<ContaLeitura | null>;
}) {
  const file = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [lendo, setLendo] = useState(false);
  const [leitura, setLeitura] = useState<ContaLeitura | null>(null);
  const [anexo, setAnexo] = useState<Blob | null>(null);
  const [anexoErro, setAnexoErro] = useState(false);

  // A prévia do anexo é lida uma vez por versão: serve para exibir a foto e rasterizar o PDF.
  useEffect(() => {
    setAnexo(null);
    setAnexoErro(false);
    if (!temAnexo || !anexourl) return;
    let ativo = true;
    void fetchBlob(anexourl).then(blob => { if (ativo) setAnexo(blob); }).catch(() => { if (ativo) setAnexoErro(true); });
    return () => { ativo = false; };
  }, [anexourl, temAnexo]);

  const ler = async (fonte?: Blob) => {
    setLendo(true);
    try {
      const resultado = await onLer(fonte ?? anexo ?? undefined);
      setLeitura(resultado);
      if (resultado) toast.success(`IA leu ${nome}.`);
    } catch { /* o store explica a falha */ }
    finally { setLendo(false); }
  };

  const anexar = async (picked: File | undefined) => {
    if (!picked) return;
    setUploading(true);
    try {
      await onAttach(picked);
      // O arquivo recém-escolhido já está em mãos: a prévia do PDF sai dele, sem novo download.
      setUploading(false);
      await ler(picked);
    } catch { /* o store explica a falha */ }
    finally { setUploading(false); if (file.current) file.current.value = ''; }
  };

  return { file, uploading, lendo, leitura, anexo, anexoErro, anexar, ler };
}

function BotoesStatus({ nome, status, disabled, onPick }: { nome: string; status: ContaStatus; disabled: boolean; onPick: (s: ContaStatus) => void }) {
  return (
    <div className="flex flex-wrap gap-1" role="group" aria-label={`Situação de ${nome}`}>
      {CONTAS_STATUS.map(s => {
        const item = CONTAS_STATUS_META[s];
        const ativo = status === s;
        return (
          <button key={s} disabled={disabled} onClick={() => onPick(s)}
            className={cn('rounded-md border px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide transition-colors',
              ativo ? '' : 'border-border text-muted-foreground hover:border-amber/50 hover:text-bone')}
            style={ativo ? { borderColor: item.hue, background: `color-mix(in srgb, ${item.hue} 18%, transparent)`, color: item.hue } : undefined}>
            {item.label}
          </button>
        );
      })}
    </div>
  );
}

function LinhaLeitura({ leitura }: { leitura: ContaLeitura }) {
  return (
    <p className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-steel">
      <Sparkles className="size-3.5 shrink-0" />
      <span className="font-semibold uppercase tracking-wide">IA:</span>
      {leitura.valor_cents !== null && <span>R$ {brl(leitura.valor_cents)}</span>}
      {leitura.vencimento && <span>· venc. {dia(leitura.vencimento)}</span>}
      {leitura.pago && <span>· pago{leitura.pago_em ? ` em ${dia(leitura.pago_em)}` : ''}</span>}
      {leitura.favorecido && <span>· {leitura.favorecido}</span>}
    </p>
  );
}

function ControlesAnexo({ temAnexo, uploading, lendo, ocupado, rotulo, file, onAnexar, onLer, onRemover, onEscolher }: {
  temAnexo: boolean; uploading: boolean; lendo: boolean; ocupado: boolean; rotulo: string;
  file: RefObject<HTMLInputElement | null>;
  onAnexar: () => void; onLer: () => void; onRemover: () => void; onEscolher: (file: File) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <Button variant="outline" size="sm" disabled={ocupado || uploading} onClick={onAnexar}>
        {uploading ? <Clock className="size-4 animate-pulse" /> : <Upload className="size-4" />} {temAnexo ? 'Trocar' : 'Anexar'}
      </Button>
      {temAnexo && (
        <Button variant="outline" size="sm" disabled={ocupado || uploading} onClick={onLer} title="A IA lê o arquivo anexado — a foto direto, ou a primeira página do PDF convertida em imagem neste aparelho — e preenche valor, data e situação sem apagar o que você já digitou">
          <Sparkles className={cn('size-4', lendo && 'animate-pulse')} /> {lendo ? 'Lendo…' : 'Ler com IA'}
        </Button>
      )}
      {temAnexo && <Button variant="ghost" size="sm" disabled={ocupado || uploading} onClick={onRemover}><Trash2 className="size-4" /> Remover</Button>}
      <input ref={file} type="file" accept="image/jpeg,image/png,image/webp,application/pdf" className="hidden" aria-label={`Anexar arquivo de ${rotulo}`}
        onChange={e => { const picked = e.target.files?.[0]; if (picked) onEscolher(picked); }} />
    </div>
  );
}

type ContaCardProps = {
  categoria: string;
  competencia: string;
  row: Conta | undefined;
  saving: boolean;
  onPatch: (patch: Partial<Conta>) => Promise<unknown>;
  onAttach: (file: File) => Promise<unknown>;
  onLer: (anexo?: Blob) => Promise<ContaLeitura | null>;
  onRemove: () => Promise<unknown>;
};

function ContaCard({ categoria, competencia, row, saving, onPatch, onAttach, onLer, onRemove }: ContaCardProps) {
  const Icon = ICONE[categoria] ?? Info;
  const hue = contaHue(categoria);
  const slug = CONTAS_SLUG[categoria];
  const anexourl = slug ? backendUrl(`/api/contas/${slug}/${competencia}/comprovante?v=${row?.comprovante_version ?? 0}`) : '';
  const { file, uploading, lendo, leitura, anexo, anexoErro, anexar, ler } = usoAnexoIA({
    nome: `o comprovante de ${categoria}`, temAnexo: !!row?.has_comprovante && !!slug, anexourl, onAttach, onLer,
  });
  const status = row?.status ?? 'pendente';
  const meta = CONTAS_STATUS_META[status];
  const vencimento = row?.vencimento ?? '';
  const valorTexto = row?.valor_cents === null || row?.valor_cents === undefined ? '' : brl(row.valor_cents);
  const hoje = new Date().toISOString().slice(0, 10);
  const vencido = !!vencimento && vencimento < hoje;
  const ocupado = saving || lendo;

  return (
    <div className={cn('panel flex flex-col gap-3 p-4 transition-opacity', (ocupado || uploading) && 'opacity-70')}>
      <div className="flex items-start gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl border" style={{ borderColor: `color-mix(in srgb, ${hue} 40%, transparent)`, background: `color-mix(in srgb, ${hue} 14%, transparent)`, color: hue }}>
          <Icon className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="font-display text-lg leading-none text-bone">{categoria}</div>
          <div className="mt-1 text-[11px] uppercase tracking-wide text-muted-foreground">
            {vencimento ? `vence dia ${vencimento.slice(8, 10)}` : 'sem vencimento'}{vencido && <span className="ml-1 font-bold" style={{ color: 'var(--blood)' }}>· atrasada</span>}
          </div>
        </div>
        <Pill hue={meta.hue}>{meta.label}</Pill>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <label className="grid gap-1">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Valor</span>
          <Input key={`${categoria}:${competencia}:${row?.valor_cents ?? 'v'}`} defaultValue={valorTexto} disabled={ocupado} inputMode="decimal"
            placeholder="R$ 0,00" aria-label={`Valor de ${categoria}`} className="h-9 text-sm"
            onBlur={e => {
              const cents = parseBRL(e.target.value);
              if (cents === undefined) { toast.error('Valor inválido. Use algo como 1.850,00.'); e.target.value = valorTexto; return; }
              if (cents === (row?.valor_cents ?? null)) return;
              void onPatch({ valor_cents: cents });
            }}
            onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
        </label>
        <label className="grid gap-1">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Vencimento</span>
          <Input type="date" value={vencimento} disabled={ocupado} aria-label={`Vencimento de ${categoria}`} className="h-9 text-sm"
            onChange={e => { if (e.target.value !== vencimento) void onPatch({ vencimento: e.target.value || null }); }} />
        </label>
      </div>

      <BotoesStatus nome={`${categoria} em ${competenciaLabel(competencia)}`} status={status} disabled={ocupado} onPick={s => void onPatch({ status: s })} />

      <Input key={`${categoria}:${competencia}:obs:${row?.observacao ?? ''}`} defaultValue={row?.observacao ?? ''} disabled={ocupado}
        placeholder="Observação (opcional)" aria-label={`Observação de ${categoria}`} className="h-8 text-xs"
        onBlur={e => { const v = e.target.value.trim(); if (v === (row?.observacao ?? '')) return; void onPatch({ observacao: v || null }); }}
        onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} />

      <div className="grid gap-2 border-t border-border/60 pt-3">
        {row?.has_comprovante && slug
          ? <Comprovante key={anexourl} categoria={categoria} url={anexourl} blob={anexo} erro={anexoErro} />
          : <p className="text-xs text-muted-foreground">Sem comprovante anexado neste mês.</p>}
        {leitura && <LinhaLeitura leitura={leitura} />}
        <ControlesAnexo temAnexo={!!row?.has_comprovante} uploading={uploading} lendo={lendo} ocupado={ocupado} file={file}
          onAnexar={() => file.current?.click()} onLer={() => void ler()} onRemover={() => void onRemove()}
          onEscolher={picked => void anexar(picked)} rotulo={categoria} />
        {lendo && <p className="text-[11px] text-muted-foreground">Lendo o comprovante — pode levar até um minuto.</p>}
      </div>
    </div>
  );
}

// Nota avulsa do mês (bebida do rolê e qualquer outra despesa): nome livre e uma linha por compra.
function NotaCard({ nota }: { nota: ContaNota }) {
  const { patchNota, anexarNota, lerNota, removerAnexoNota, removeNota } = useClub();
  const [salvando, setSalvando] = useState(false);
  const [pedindo, setPedindo] = useState(false);
  const anexourl = nota.has_arquivo ? backendUrl(`/api/contas/notas/${nota.id}/arquivo?v=${nota.arquivo_version ?? 0}`) : '';
  const { file, uploading, lendo, leitura, anexo, anexoErro, anexar, ler } = usoAnexoIA({
    nome: `a nota “${nota.titulo}”`,
    temAnexo: !!nota.has_arquivo,
    anexourl,
    onAttach: picked => anexarNota(nota.id ?? '', picked),
    onLer: fonte => lerNota(nota.id ?? '', fonte),
  });
  const status = nota.status ?? 'pendente';
  const meta = CONTAS_STATUS_META[status];
  const valorTexto = nota.valor_cents === null || nota.valor_cents === undefined ? '' : brl(nota.valor_cents);
  const ocupado = salvando || lendo || uploading;

  const marcar = async (patch: Partial<ContaNota>) => {
    setSalvando(true);
    try { await patchNota(nota.id ?? '', patch); }
    catch { /* o store explica o erro */ }
    finally { setSalvando(false); }
  };

  // Excluir leva o arquivo junto e não tem desfazer: o botão pede o segundo toque.
  const excluir = async () => {
    if (!pedindo) { setPedindo(true); return; }
    setSalvando(true);
    try { await removeNota(nota.id ?? ''); }
    catch { setPedindo(false); }
    finally { setSalvando(false); }
  };

  return (
    <div className={cn('panel flex flex-col gap-3 border-amber/25 p-4 transition-opacity', ocupado && 'opacity-70')}>
      <div className="flex items-start gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl border" style={{ borderColor: 'color-mix(in srgb, var(--amber) 40%, transparent)', background: 'color-mix(in srgb, var(--amber) 14%, transparent)', color: 'var(--amber)' }}>
          <Beer className="size-5" />
        </span>
        <Input key={`titulo:${nota.id}:${nota.titulo}`} defaultValue={nota.titulo} disabled={ocupado} maxLength={80}
          aria-label="Nome da nota" placeholder="Ex.: Cerveja do rolê da sede"
          className="h-8 min-w-0 flex-1 border-transparent bg-transparent px-1 font-display text-base text-bone focus-visible:border-border"
          onBlur={e => {
            const v = e.target.value.trim();
            if (!v) { e.target.value = nota.titulo; toast.error('Dê um nome para a nota.'); return; }
            if (v === nota.titulo) return;
            void marcar({ titulo: v });
          }}
          onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
        <Pill hue={meta.hue}>{meta.label}</Pill>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <label className="grid gap-1">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Valor</span>
          <Input key={`valor:${nota.id}:${nota.valor_cents ?? 'v'}`} defaultValue={valorTexto} disabled={ocupado} inputMode="decimal"
            placeholder="R$ 0,00" aria-label={`Valor da nota ${nota.titulo}`} className="h-9 text-sm"
            onBlur={e => {
              const cents = parseBRL(e.target.value);
              if (cents === undefined) { toast.error('Valor inválido. Use algo como 640,00.'); e.target.value = valorTexto; return; }
              if (cents === (nota.valor_cents ?? null)) return;
              void marcar({ valor_cents: cents });
            }}
            onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
        </label>
        <label className="grid gap-1">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Data da nota</span>
          <Input type="date" value={nota.data ?? ''} disabled={ocupado} aria-label={`Data da nota ${nota.titulo}`} className="h-9 text-sm"
            onChange={e => { if (e.target.value !== (nota.data ?? '')) void marcar({ data: e.target.value || null }); }} />
        </label>
      </div>

      <BotoesStatus nome={`a nota ${nota.titulo}`} status={status} disabled={ocupado} onPick={s => void marcar({ status: s })} />

      <Input key={`obs:${nota.id}:${nota.observacao ?? ''}`} defaultValue={nota.observacao ?? ''} disabled={ocupado}
        placeholder="Observação (opcional)" aria-label={`Observação da nota ${nota.titulo}`} className="h-8 text-xs"
        onBlur={e => { const v = e.target.value.trim(); if (v === (nota.observacao ?? '')) return; void marcar({ observacao: v || null }); }}
        onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} />

      <div className="grid gap-2 border-t border-border/60 pt-3">
        {nota.has_arquivo
          ? <Comprovante key={anexourl} categoria={nota.titulo} url={anexourl} blob={anexo} erro={anexoErro} />
          : <p className="text-xs text-muted-foreground">Sem arquivo anexado — mande a foto do cupom ou o PDF da nota.</p>}
        {leitura && <LinhaLeitura leitura={leitura} />}
        <ControlesAnexo temAnexo={!!nota.has_arquivo} uploading={uploading} lendo={lendo} ocupado={ocupado} file={file} rotulo={nota.titulo}
          onAnexar={() => file.current?.click()} onLer={() => void ler()} onRemover={() => void removerAnexoNota(nota.id ?? '')}
          onEscolher={picked => void anexar(picked)} />
        <div className="flex flex-wrap items-center gap-1.5">
          <Button variant={pedindo ? 'default' : 'ghost'} size="sm" disabled={ocupado} onClick={() => void excluir()}>
            <Trash2 className="size-4" /> {pedindo ? 'Confirmar exclusão' : 'Excluir nota'}
          </Button>
          {lendo && <p className="text-[11px] text-muted-foreground">Lendo a nota — pode levar até um minuto.</p>}
        </div>
      </div>
    </div>
  );
}

export function Contas() {
  const { contas, notas, canContas, setConta, addNota, attachComprovante, lerComprovante, removeComprovante, reloadContas } = useClub();
  const hoje = currentCompetencia();
  const [competencia, setCompetencia] = useState(hoje);
  const [busy, setBusy] = useState<Set<string>>(new Set());
  const [criando, setCriando] = useState(false);
  const [exportando, setExportando] = useState<'pdf' | 'share' | null>(null);

  useEffect(() => { void reloadContas(); }, [reloadContas]);

  const notasDoMes = useMemo(() => notas.filter(n => n.competencia === competencia), [notas, competencia]);
  const linhas = useMemo(() => montarContas(contas, competencia, notasDoMes), [contas, notasDoMes, competencia]);
  const porCategoria = useMemo(() => new Map(contas.filter(c => c.competencia === competencia).map(c => [c.categoria, c])), [contas, competencia]);

  const total = linhas.reduce((acc, l) => acc + (l.valor_cents ?? 0), 0);
  const pago = linhas.reduce((acc, l) => acc + (l.status === 'pago' ? (l.valor_cents ?? 0) : 0), 0);
  const aberto = linhas.reduce((acc, l) => acc + (l.status === 'pendente' || l.status === 'atrasado' ? (l.valor_cents ?? 0) : 0), 0);
  const percentual = total ? Math.round((pago / total) * 100) : 0;
  const contagem = useMemo(() => {
    const base = { pago: 0, pendente: 0, atrasado: 0, isento: 0 } as Record<ContaStatus, number>;
    for (const l of linhas) base[l.status]++;
    return base;
  }, [linhas]);
  const comprovantes = linhas.filter(l => l.comprovado).length;
  const totalNotas = notasDoMes.reduce((acc, n) => acc + (n.valor_cents ?? 0), 0);

  // A nota já entra com nome numerado e pode ser renomeada no próprio card: menos diálogo no celular.
  const novaNota = async () => {
    setCriando(true);
    try { await addNota({ competencia, titulo: `Bebida ${notasDoMes.length + 1}` }); }
    catch { /* o store explica o erro */ }
    finally { setCriando(false); }
  };

  const marcar = async (categoria: string, patch: Partial<Conta>) => {
    const atual = porCategoria.get(categoria);
    const input = {
      categoria, competencia,
      status: (patch.status ?? atual?.status ?? 'pendente') as ContaStatus,
      valor_cents: patch.valor_cents !== undefined ? patch.valor_cents : atual?.valor_cents ?? null,
      vencimento: patch.vencimento !== undefined ? patch.vencimento : atual?.vencimento ?? null,
      observacao: patch.observacao !== undefined ? patch.observacao : atual?.observacao ?? null,
    };
    setBusy(prev => new Set(prev).add(categoria));
    try { await setConta(input); }
    catch { /* o store reverte e explica o erro */ }
    finally { setBusy(prev => { const n = new Set(prev); n.delete(categoria); return n; }); }
  };

  const exportar = async (modo: 'pdf' | 'share') => {
    setExportando(modo);
    try {
      const { blob, nome } = await gerarContasPdf(competencia, linhas);
      const texto = `Contas do clube de ${competenciaLabel(competencia)} — total R$ ${brl(total)}, em aberto R$ ${brl(aberto)}, ${comprovantes} comprovante${comprovantes === 1 ? '' : 's'}.`;
      if (modo === 'pdf') { baixarBlob(blob, nome); toast.success(`PDF de ${competenciaLabel(competencia)} baixado.`); }
      else {
        const resultado = await compartilharPdf(blob, nome, texto);
        if (resultado === 'baixado') toast('Este aparelho não compartilha arquivos; baixei o PDF para você anexar no WhatsApp.');
      }
    } catch (error) {
      if ((error as Error)?.name !== 'AbortError') toast.error('Não foi possível gerar o PDF das contas.');
    } finally { setExportando(null); }
  };

  if (!canContas) {
    return (
      <div className="panel ember-border flex flex-wrap items-center gap-3 p-5">
        <Info className="size-5 shrink-0 text-amber" />
        <div className="min-w-0 flex-1 text-sm text-bone">O controle das contas do clube é da diretoria e da administração. Fale com o financeiro para ver o fechamento do mês.</div>
      </div>
    );
  }

  return (
    <div className="animate-fade-up">
      <PageHeader title="Contas do clube" subtitle="Aluguel, água, luz e internet mês a mês, mais as notas de bebida que o mês pedir, com comprovante e relatório em PDF para o WhatsApp."
        actions={
          <>
            <div className="flex items-center gap-1.5">
              <Button variant="outline" size="icon-sm" aria-label="Mês anterior" onClick={() => setCompetencia(c => shiftCompetencia(c, -1))}><ChevronLeft className="size-4" /></Button>
              <span className="min-w-[150px] text-center font-display text-lg uppercase tracking-wide text-bone">{competenciaLabel(competencia)}</span>
              <Button variant="outline" size="icon-sm" aria-label="Próximo mês" onClick={() => setCompetencia(c => shiftCompetencia(c, 1))}><ChevronRight className="size-4" /></Button>
              {competencia !== hoje && <Button variant="ghost" size="sm" onClick={() => setCompetencia(hoje)}>Hoje</Button>}
            </div>
            <div className="flex items-center gap-1.5">
              <Button variant="outline" size="sm" disabled={!!exportando} onClick={() => void exportar('pdf')}><FileDown className="size-4" /> PDF</Button>
              <Button variant="outline" size="sm" disabled={!!exportando} onClick={() => void exportar('share')}><Share2 className="size-4" /> Compartilhar</Button>
            </div>
          </>
        } />

      <div className="mb-4 flex items-start gap-2 rounded-lg border border-acid/40 bg-acid/10 px-3 py-2 text-xs text-bone">
        <Info className="mt-0.5 size-4 shrink-0 text-acid" />
        <span>As quatro contas fixas seguem o mês e as <strong>notas de bebida</strong> entram quantas você precisar — cada uma com nome, valor, data e arquivo próprios. Marcar <strong>Pago</strong> sem valor mantém a despesa fora do total; o comprovante pode ser foto do recibo ou PDF. A IA lê o arquivo anexado — no PDF, a primeira página vira imagem no seu aparelho — e preenche valor, data e situação sem apagar o que você já digitou.</span>
      </div>

      <div className="panel ember-border relative overflow-hidden p-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Gasto de {competenciaLabel(competencia)}</div>
            <div className="mt-1 font-display text-4xl leading-none text-bone">R$ {brl(total)}</div>
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs">
              <span className="inline-flex items-center gap-1 font-semibold" style={{ color: 'var(--acid)' }}><CheckCircle2 className="size-3.5" /> R$ {brl(pago)} pago</span>
              <span className="text-muted-foreground">·</span>
              <span className="inline-flex items-center gap-1 font-semibold" style={{ color: 'var(--blood)' }}><XCircle className="size-3.5" /> R$ {brl(aberto)} em aberto</span>
              <span className="text-muted-foreground">·</span>
              <span className="inline-flex items-center gap-1 font-semibold text-steel"><Link2 className="size-3.5" /> {comprovantes} comprovante{comprovantes === 1 ? '' : 's'}</span>
              {notasDoMes.length > 0 && (
                <span className="inline-flex items-center gap-1 font-semibold" style={{ color: 'var(--amber)' }}>
                  <Beer className="size-3.5" /> R$ {brl(totalNotas)} em {notasDoMes.length} nota{notasDoMes.length === 1 ? '' : 's'} de bebida
                </span>
              )}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {CONTAS_STATUS.map(s => {
              const item = CONTAS_STATUS_META[s];
              const Icon = s === 'pago' ? CheckCircle2 : s === 'pendente' ? Clock : s === 'atrasado' ? XCircle : Info;
              return (
                <span key={s} className="inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs font-semibold"
                  style={{ borderColor: `color-mix(in srgb, ${item.hue} 40%, transparent)`, background: `color-mix(in srgb, ${item.hue} 12%, transparent)`, color: item.hue }}>
                  <Icon className="size-3.5" /> {contagem[s]} {item.label.toLowerCase()}
                </span>
              );
            })}
          </div>
        </div>
        <div className="mt-3 h-2 overflow-hidden rounded-full bg-white/10">
          <div className="h-full rounded-full transition-all duration-500" style={{ width: `${percentual}%`, background: 'linear-gradient(90deg, var(--amber), var(--acid))' }} />
        </div>
        <div className="mt-2 text-xs text-muted-foreground">{percentual}% do gasto do mês já quitado.</div>
      </div>

      <div className="mt-4 grid gap-2.5 lg:grid-cols-2">
        {CONTAS_CATEGORIAS.map(categoria => (
          <ContaCard key={`${categoria}:${competencia}`} categoria={categoria} competencia={competencia} row={porCategoria.get(categoria)}
            saving={busy.has(categoria)}
            onPatch={patch => marcar(categoria, patch)}
            onAttach={file => attachComprovante(categoria, competencia, file)}
            onLer={anexo => lerComprovante(categoria, competencia, anexo)}
            onRemove={() => removeComprovante(categoria, competencia)} />
        ))}
      </div>

      <section className="mt-6 grid gap-3">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            <h2 className="font-display text-xl text-bone">Notas de bebida</h2>
            <p className="mt-0.5 text-xs text-muted-foreground">Cerveja, refrigerante, gelo: o que o mês consumiu, com nome próprio e quantas linhas a diretoria registrar. Tudo entra no total e no PDF.</p>
          </div>
          <Button variant="outline" size="sm" disabled={criando} onClick={() => void novaNota()}><Plus className="size-4" /> Adicionar nota</Button>
        </div>
        {notasDoMes.length === 0
          ? (
            <div className="panel flex flex-wrap items-center gap-3 border-dashed p-4 text-sm text-muted-foreground">
              <Beer className="size-4 shrink-0 text-amber" />
              <span>Nenhuma nota em {competenciaLabel(competencia)}. Toque em <strong className="text-bone">Adicionar nota</strong> para lançar a primeira — depois é só renomear e anexar o cupom.</span>
            </div>
          )
          : <div className="grid gap-2.5 lg:grid-cols-2">{notasDoMes.map(nota => <NotaCard key={`${nota.id}:${competencia}`} nota={nota} />)}</div>}
      </section>
    </div>
  );
}
