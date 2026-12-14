import { CONTAS_STATUS_META, brl, competenciaLabel } from '@/lib/format';
import { CONTAS_CATEGORIAS, CONTAS_STATUS, type Conta, type ContaNota, type ContaStatus } from '@/types';
import type { jsPDF as JsPdfDoc } from 'jspdf';

export { baixarBlob, compartilharPdf } from '@/lib/mensalidadePdf';

// O PDF sai em papel branco: as vars CSS de cor não existem aqui, então o tom vem em RGB.
const TINTA = {
  marca: [216, 54, 42] as const,
  titulo: [32, 26, 20] as const,
  corpo: [74, 66, 58] as const,
  suave: [122, 113, 103] as const,
  osso: [243, 233, 218] as const,
  asfalto: [20, 16, 11] as const,
  filete: [228, 220, 209] as const,
  zebra: [250, 248, 245] as const,
};

const STATUS_RGB: Record<ContaStatus, readonly [number, number, number]> = {
  pago: [84, 130, 40],
  pendente: [150, 122, 84],
  atrasado: [196, 47, 35],
  isento: [40, 112, 170],
};

const COLUNAS = { conta: 16, venc: 62, valor: 88, status: 122, doc: 152, obs: 176 } as const;
const L = 14, R = 196;

export type LinhaConta = {
  categoria: string;
  vencimento: string | null;
  valor_cents: number | null;
  status: ContaStatus;
  observacao: string | null;
  comprovado: boolean;
};

export type ResumoContas = {
  competencia: string;
  totalCents: number;
  pagoCents: number;
  abertoCents: number;
  contagem: Record<ContaStatus, number>;
  comprovantes: number;
};

function cor(doc: JsPdfDoc, rgb: readonly number[]) {
  doc.setTextColor(rgb[0], rgb[1], rgb[2]);
}

function truncar(doc: JsPdfDoc, texto: string, slot: number) {
  if (doc.getTextWidth(texto) <= slot) return texto;
  let corte = texto;
  while (corte.length > 1 && doc.getTextWidth(`${corte}…`) > slot) corte = corte.slice(0, -1);
  return `${corte.trimEnd()}…`;
}

function quebrar(doc: JsPdfDoc, texto: string, slot: number, max = 2): string[] {
  if (!texto.trim()) return [];
  const partes = doc.splitTextToSize(texto, slot) as string[];
  if (partes.length <= max) return partes;
  const keep = partes.slice(0, max);
  keep[max - 1] = truncar(doc, keep[max - 1], slot);
  return keep;
}

function diaMes(vencimento: string | null): string {
  if (!vencimento) return '—';
  const [, m, d] = vencimento.split('-');
  return `${d}/${m}`;
}

function cabecalhoTabela(doc: JsPdfDoc, y: number) {
  doc.setFillColor(TINTA.asfalto[0], TINTA.asfalto[1], TINTA.asfalto[2]);
  doc.rect(L, y, R - L, 7, 'F');
  cor(doc, TINTA.osso);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.4);
  for (const [titulo, x] of [['CONTA', COLUNAS.conta], ['VENC.', COLUNAS.venc], ['VALOR', COLUNAS.valor], ['SITUAÇÃO', COLUNAS.status], ['COMPR.', COLUNAS.doc], ['OBSERVAÇÃO', COLUNAS.obs]] as const) {
    doc.text(titulo, x, y + 4.7);
  }
}

// As notas avulsas entram como linhas do mês: o relatório é o gasto total do clube, não só as fixas.
export function montarContas(contas: Conta[], competencia: string, notas: ContaNota[] = []): LinhaConta[] {
  const fixas = CONTAS_CATEGORIAS.map(categoria => {
    const row = contas.find(c => c.categoria === categoria && c.competencia === competencia);
    return {
      categoria,
      vencimento: row?.vencimento ?? null,
      valor_cents: row?.valor_cents ?? null,
      status: row?.status ?? 'pendente',
      observacao: row?.observacao ?? null,
      comprovado: row?.has_comprovante === true,
    };
  });
  const extras = notas
    .filter(n => n.competencia === competencia)
    .map(n => ({
      categoria: n.titulo,
      vencimento: n.data,
      valor_cents: n.valor_cents ?? null,
      status: n.status,
      observacao: n.observacao,
      comprovado: n.has_arquivo === true,
    }));
  return [...fixas, ...extras];
}

export function resumirContas(linhas: LinhaConta[]): Omit<ResumoContas, 'competencia'> {
  const contagem = Object.fromEntries(CONTAS_STATUS.map(s => [s, 0])) as Record<ContaStatus, number>;
  let totalCents = 0, pagoCents = 0, abertoCents = 0, comprovantes = 0;
  for (const linha of linhas) {
    contagem[linha.status] += 1;
    const valor = linha.valor_cents ?? 0;
    totalCents += valor;
    if (linha.status === 'pago') pagoCents += valor;
    else if (linha.status !== 'isento') abertoCents += valor;
    if (linha.comprovado) comprovantes += 1;
  }
  return { totalCents, pagoCents, abertoCents, contagem, comprovantes };
}

export async function gerarContasPdf(competencia: string, linhas: LinhaConta[]): Promise<{ blob: Blob; nome: string }> {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const resumo = resumirContas(linhas);
  const emitido = new Date().toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  cor(doc, TINTA.marca);
  doc.text('CARNICEIROS MOTO CLUBE', L, 20);

  doc.setFontSize(10.5);
  cor(doc, TINTA.titulo);
  doc.text(`Contas do clube · ${competenciaLabel(competencia)}`, L, 26.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  cor(doc, TINTA.suave);
  doc.text(`Emitido em ${emitido}`, R, 20, { align: 'right' });
  doc.setDrawColor(TINTA.marca[0], TINTA.marca[1], TINTA.marca[2]);
  doc.setLineWidth(0.7);
  doc.line(L, 29.5, R, 29.5);

  doc.setFillColor(246, 243, 238);
  doc.rect(L, 34, R - L, 19, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  cor(doc, resumo.abertoCents > 0 ? STATUS_RGB.atrasado : STATUS_RGB.pago);
  doc.text(`R$ ${brl(resumo.abertoCents)}`, L + 5, 43);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  cor(doc, TINTA.suave);
  doc.text('em aberto', L + 5, 47.5);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  cor(doc, TINTA.titulo);
  doc.text(`Total do mês: R$ ${brl(resumo.totalCents)}`, L + 60, 40.5);
  doc.text(`Pago: R$ ${brl(resumo.pagoCents)}`, L + 60, 46);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.3);
  cor(doc, TINTA.corpo);
  const pagas = linhas.filter(l => l.status === 'pago').length;
  doc.text(`${pagas} de ${linhas.length} contas quitadas`, L + 118, 40.5);
  doc.setFontSize(7.6);
  cor(doc, TINTA.suave);
  doc.text(`${resumo.comprovantes} comprovante${resumo.comprovantes === 1 ? '' : 's'} anexado${resumo.comprovantes === 1 ? '' : 's'}`, L + 60, 50.5);

  let y = 58;
  cabecalhoTabela(doc, y);
  y += 7;

  linhas.forEach((linha, i) => {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.4);
    const obsLinhas = quebrar(doc, linha.observacao ?? '', R - COLUNAS.obs - 4);
    const altura = 4.6 + Math.max(obsLinhas.length, 1) * 3.9;
    if (y + altura > 274) {
      doc.addPage();
      y = 20;
      cabecalhoTabela(doc, y);
      y += 7;
    }
    if (i % 2 === 0) {
      doc.setFillColor(TINTA.zebra[0], TINTA.zebra[1], TINTA.zebra[2]);
      doc.rect(L, y, R - L, altura, 'F');
    }
    const base = y + 5.6;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.6);
    cor(doc, TINTA.titulo);
    doc.text(truncar(doc, linha.categoria, COLUNAS.venc - COLUNAS.conta - 3), COLUNAS.conta, base);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    cor(doc, TINTA.corpo);
    doc.text(diaMes(linha.vencimento), COLUNAS.venc, base);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.2);
    cor(doc, linha.valor_cents === null ? TINTA.suave : TINTA.titulo);
    doc.text(linha.valor_cents === null ? '—' : `R$ ${brl(linha.valor_cents)}`, COLUNAS.valor, base);

    doc.setFontSize(7.6);
    cor(doc, STATUS_RGB[linha.status]);
    doc.text(truncar(doc, CONTAS_STATUS_META[linha.status].label, COLUNAS.doc - COLUNAS.status - 3), COLUNAS.status, base);

    cor(doc, linha.comprovado ? STATUS_RGB.pago : TINTA.suave);
    doc.text(linha.comprovado ? 'sim' : '—', COLUNAS.doc, base);

    if (obsLinhas.length) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.4);
      cor(doc, TINTA.corpo);
      obsLinhas.forEach((texto, k) => doc.text(texto, COLUNAS.obs, base + k * 3.9));
    }

    doc.setDrawColor(TINTA.filete[0], TINTA.filete[1], TINTA.filete[2]);
    doc.setLineWidth(0.2);
    doc.line(L, y + altura, R, y + altura);
    y += altura;
  });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.4);
  cor(doc, TINTA.titulo);
  doc.text('Total do mês', L + 2, y + 5);
  cor(doc, TINTA.marca);
  doc.text(`R$ ${brl(resumo.totalCents)}`, COLUNAS.valor, y + 5);

  const paginas = doc.getNumberOfPages();
  for (let p = 1; p <= paginas; p++) {
    doc.setPage(p);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.4);
    cor(doc, TINTA.suave);
    doc.text(`Central do Carniceiros MC · competência ${competencia}`, L, 289);
    doc.text(`Página ${p} de ${paginas}`, R, 289, { align: 'right' });
  }

  return { blob: doc.output('blob'), nome: `contas-${competencia}.pdf` };
}
