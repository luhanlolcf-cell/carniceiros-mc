import { MENSALIDADE_STATUS_META, competenciaLabel, memberLabel } from '@/lib/format';
import type { jsPDF as JsPdfDoc } from 'jspdf';
import type { Member, MensalidadeStatus } from '@/types';

// O PDF é impresso em papel branco: as cores da tela entram aqui como RGB equivalente às vars CSS.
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

const STATUS_RGB: Record<MensalidadeStatus, readonly [number, number, number]> = {
  pago: [84, 130, 40],
  pendente: [150, 122, 84],
  atrasado: [196, 47, 35],
  isento: [40, 112, 170],
};
const AMBER_RGB: readonly [number, number, number] = [196, 145, 60];

const COLUNAS = { nome: 16, cargo: 68, status: 110, obs: 134 } as const;
const L = 14, R = 196;

export type LinhaMensalidade = { member: Member; status: MensalidadeStatus; observacao: string | null };

export type ResumoMensalidade = {
  competencia: string;
  percentual: number;
  emDia: number;
  total: number;
  contagem: Record<MensalidadeStatus, number>;
  recorte?: string | null;
};

function cor(doc: JsPdfDoc, rgb: readonly number[]) {
  doc.setTextColor(rgb[0], rgb[1], rgb[2]);
}

function truncar(doc: JsPdfDoc, texto: string, slot: number, sempre = false) {
  if (!sempre && doc.getTextWidth(texto) <= slot) return texto;
  let corte = texto;
  while (corte.length > 1 && doc.getTextWidth(`${corte}…`) > slot) corte = corte.slice(0, -1);
  return `${corte.trimEnd()}…`;
}

function quebrar(doc: JsPdfDoc, texto: string, slot: number, max = 2): string[] {
  if (!texto.trim()) return [];
  const partes = doc.splitTextToSize(texto, slot) as string[];
  if (partes.length <= max) return partes;
  const keep = partes.slice(0, max);
  keep[max - 1] = truncar(doc, keep[max - 1], slot, true);
  return keep;
}

function cabecalhoTabela(doc: JsPdfDoc, y: number) {
  doc.setFillColor(TINTA.asfalto[0], TINTA.asfalto[1], TINTA.asfalto[2]);
  doc.rect(L, y, R - L, 7, 'F');
  cor(doc, TINTA.osso);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.8);
  for (const [titulo, x] of [['MEMBRO', COLUNAS.nome], ['CARGO', COLUNAS.cargo], ['SITUAÇÃO', COLUNAS.status], ['OBSERVAÇÃO', COLUNAS.obs]] as const) {
    doc.text(titulo, x, y + 4.7);
  }
}

export async function gerarMensalidadePdf(resumo: ResumoMensalidade, linhas: LinhaMensalidade[]): Promise<{ blob: Blob; nome: string }> {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const emitido = new Date().toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  cor(doc, TINTA.marca);
  doc.text('CARNICEIROS MOTO CLUBE', L, 20);

  doc.setFontSize(10.5);
  cor(doc, TINTA.titulo);
  doc.text(`Mensalidades · ${competenciaLabel(resumo.competencia)}`, L, 26.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  cor(doc, TINTA.suave);
  doc.text(`Emitido em ${emitido}`, R, 20, { align: 'right' });
  doc.setDrawColor(TINTA.marca[0], TINTA.marca[1], TINTA.marca[2]);
  doc.setLineWidth(0.7);
  doc.line(L, 29.5, R, 29.5);

  doc.setFillColor(246, 243, 238);
  doc.rect(L, 34, R - L, 19, 'F');
  const tom: readonly [number, number, number] = resumo.percentual >= 80 ? STATUS_RGB.pago : resumo.percentual >= 50 ? AMBER_RGB : STATUS_RGB.atrasado;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(17);
  cor(doc, tom);
  doc.text(`${resumo.percentual}%`, L + 5, 45);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  cor(doc, TINTA.suave);
  doc.text('adimplência', L + 5, 49.5);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  cor(doc, TINTA.titulo);
  doc.text(`${resumo.emDia} de ${resumo.total} membros em dia`, L + 38, 40.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.3);
  cor(doc, TINTA.corpo);
  const contagem = (Object.keys(resumo.contagem) as MensalidadeStatus[])
    .map(s => `${MENSALIDADE_STATUS_META[s].label} ${resumo.contagem[s]}`)
    .join('   ·   ');
  doc.text(contagem, L + 38, 45.5);
  if (resumo.recorte) {
    doc.setFontSize(7.6);
    cor(doc, TINTA.suave);
    doc.text(`Recorte: ${resumo.recorte}`, L + 38, 49.8);
  }

  let y = 58;
  cabecalhoTabela(doc, y);
  y += 7;

  linhas.forEach((linha, i) => {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.4);
    const nomeLinhas = quebrar(doc, `${linha.member.name}${linha.member.nickname ? ` (“${linha.member.nickname}”)` : ''}`, COLUNAS.cargo - COLUNAS.nome - 3);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.4);
    const obsLinhas = quebrar(doc, linha.observacao ?? '', R - COLUNAS.obs - 4);
    const alturaLinha = 3.7;
    const n = Math.max(nomeLinhas.length, obsLinhas.length, linha.member.active ? 1 : 2);
    const altura = 4.2 + n * alturaLinha;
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
    const base = y + 5.2;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.4);
    cor(doc, TINTA.titulo);
    nomeLinhas.forEach((texto, k) => doc.text(texto, COLUNAS.nome, base + k * alturaLinha));

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.4);
    cor(doc, TINTA.suave);
    doc.text(truncar(doc, memberLabel(linha.member), COLUNAS.status - COLUNAS.cargo - 3), COLUNAS.cargo, base);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.6);
    cor(doc, STATUS_RGB[linha.status]);
    doc.text(MENSALIDADE_STATUS_META[linha.status].label.toUpperCase(), COLUNAS.status, base);
    if (!linha.member.active) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.8);
      cor(doc, STATUS_RGB.pendente);
      doc.text('inativo', COLUNAS.status, base + alturaLinha);
    }

    if (obsLinhas.length) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.4);
      cor(doc, TINTA.corpo);
      obsLinhas.forEach((texto, k) => doc.text(texto, COLUNAS.obs, base + k * alturaLinha));
    }

    doc.setDrawColor(TINTA.filete[0], TINTA.filete[1], TINTA.filete[2]);
    doc.setLineWidth(0.2);
    doc.line(L, y + altura, R, y + altura);
    y += altura;
  });

  const paginas = doc.getNumberOfPages();
  for (let p = 1; p <= paginas; p++) {
    doc.setPage(p);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.4);
    cor(doc, TINTA.suave);
    doc.text(`Central do Carniceiros MC · competência ${resumo.competencia}`, L, 289);
    doc.text(`Página ${p} de ${paginas}`, R, 289, { align: 'right' });
  }

  return { blob: doc.output('blob'), nome: `mensalidade-${resumo.competencia}.pdf` };
}

export function baixarBlob(blob: Blob, nome: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = nome;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export async function compartilharPdf(blob: Blob, nome: string, texto: string): Promise<'compartilhado' | 'baixado'> {
  const arquivo = new File([blob], nome, { type: 'application/pdf' });
  if (typeof navigator.canShare === 'function' && navigator.canShare({ files: [arquivo] })) {
    await navigator.share({ files: [arquivo], title: 'Mensalidades do clube', text: texto });
    return 'compartilhado';
  }
  baixarBlob(blob, nome);
  return 'baixado';
}
