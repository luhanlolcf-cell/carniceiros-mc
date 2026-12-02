import type { jsPDF as JsPdfDoc } from 'jspdf';
import type { EstoqueItem } from '@/types';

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
  zero: [196, 47, 35] as const,
  cheio: [84, 130, 40] as const,
};

const COLUNAS = { produto: 16, qtd: 130, atualizado: 156 } as const;
const L = 14, R = 196;

function cor(doc: JsPdfDoc, rgb: readonly number[]) {
  doc.setTextColor(rgb[0], rgb[1], rgb[2]);
}

function truncar(doc: JsPdfDoc, texto: string, slot: number) {
  if (doc.getTextWidth(texto) <= slot) return texto;
  let corte = texto;
  while (corte.length > 1 && doc.getTextWidth(`${corte}…`) > slot) corte = corte.slice(0, -1);
  return `${corte.trimEnd()}…`;
}

function dataCurta(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()}`;
}

function cabecalhoTabela(doc: JsPdfDoc, y: number) {
  doc.setFillColor(TINTA.asfalto[0], TINTA.asfalto[1], TINTA.asfalto[2]);
  doc.rect(L, y, R - L, 7, 'F');
  cor(doc, TINTA.osso);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.4);
  doc.text('PRODUTO', COLUNAS.produto, y + 4.7);
  doc.text('QUANTIDADE', COLUNAS.qtd, y + 4.7);
  doc.text('ATUALIZADO EM', COLUNAS.atualizado, y + 4.7);
}

export async function gerarEstoquePdf(itens: EstoqueItem[]): Promise<{ blob: Blob; nome: string }> {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const agora = new Date();
  const emitido = agora.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  const unidades = itens.reduce((soma, item) => soma + item.quantidade, 0);
  const zerados = itens.filter(i => i.quantidade === 0).length;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  cor(doc, TINTA.marca);
  doc.text('CARNICEIROS MOTO CLUBE', L, 20);

  doc.setFontSize(10.5);
  cor(doc, TINTA.titulo);
  doc.text('Estoque da sede', L, 26.5);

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
  doc.setFontSize(17);
  cor(doc, zerados ? TINTA.zero : TINTA.cheio);
  doc.text(String(itens.length), L + 5, 45);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  cor(doc, TINTA.suave);
  doc.text(zerados ? 'itens · faltam reposições' : 'itens · tudo abastecido', L + 5, 49.5);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  cor(doc, TINTA.titulo);
  doc.text(`${unidades} unidade${unidades === 1 ? '' : 's'} em estoque`, L + 42, 40.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.3);
  cor(doc, zerados ? TINTA.zero : TINTA.suave);
  doc.text(zerados ? `${zerados} item${zerados === 1 ? '' : 's'} sem estoque` : 'nenhum item zerado', L + 42, 46);

  if (!itens.length) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    cor(doc, TINTA.suave);
    doc.text('Nenhum produto cadastrado até a emissão deste relatório.', L, 60);
  }

  let y = 58;
  if (itens.length) {
    cabecalhoTabela(doc, y);
    y += 7;
  }

  itens.forEach((item, i) => {
    const altura = 8.2;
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
    const base = y + 5.4;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.6);
    cor(doc, TINTA.titulo);
    doc.text(truncar(doc, item.produto, COLUNAS.qtd - COLUNAS.produto - 3), COLUNAS.produto, base);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    cor(doc, item.quantidade === 0 ? TINTA.zero : TINTA.cheio);
    doc.text(String(item.quantidade), COLUNAS.qtd, base);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.4);
    cor(doc, TINTA.suave);
    doc.text('un.', COLUNAS.qtd + doc.getTextWidth(String(item.quantidade)) + 1.6, base);

    doc.setFontSize(7.8);
    cor(doc, TINTA.corpo);
    doc.text(dataCurta(item.updated_at), COLUNAS.atualizado, base);

    doc.setDrawColor(TINTA.filete[0], TINTA.filete[1], TINTA.filete[2]);
    doc.setLineWidth(0.2);
    doc.line(L, y + altura, R, y + altura);
    y += altura;
  });

  if (itens.length) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.4);
    cor(doc, TINTA.titulo);
    doc.text('Total de unidades', L + 2, y + 5.5);
    cor(doc, TINTA.marca);
    doc.text(String(unidades), COLUNAS.qtd, y + 5.5);
  }

  const paginas = doc.getNumberOfPages();
  for (let p = 1; p <= paginas; p++) {
    doc.setPage(p);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.4);
    cor(doc, TINTA.suave);
    doc.text(`Central do Carniceiros MC · estoque em ${dataCurta(agora.toISOString())}`, L, 289);
    doc.text(`Página ${p} de ${paginas}`, R, 289, { align: 'right' });
  }

  const competencia = `${agora.getFullYear()}-${String(agora.getMonth() + 1).padStart(2, '0')}-${String(agora.getDate()).padStart(2, '0')}`;
  return { blob: doc.output('blob'), nome: `estoque-${competencia}.pdf` };
}
