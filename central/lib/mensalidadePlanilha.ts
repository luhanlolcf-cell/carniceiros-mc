import { MENSALIDADE_STATUS_META, competenciaLabel, memberLabel } from '@/lib/format';
import { MENSALIDADE_PADRAO_CENTS, type Member, type MensalidadeStatus, type ResumoMensalidade as ResumoAnual } from '@/types';
import type { LinhaMensalidade, ResumoMensalidade } from '@/lib/mensalidadePdf';
import {
  ALTURA_CABECALHO, BRASAO, COR, MESES_CURTOS, brlValor, cabecalhoClube, canvasDoClube,
  carregarBrasaoEFontes, emitidoEm, fimDaArea, inicioDaArea, paraJpeg, pilula, plural, rodapeClube, truncar,
} from '@/lib/imagemComum';

// Exportações em formato de planilha: imagem JPEG desenhada em canvas e XLSX montado à mão
// (ZIP armazenado + XML), ambos com o brasão do clube no cabeçalho. As medidas e a paleta vêm de `imagemComum`.

const STATUS_COR: Record<MensalidadeStatus, string> = { pago: COR.acido, pendente: COR.tan, atrasado: COR.sangue, isento: COR.aco };
const COLUNAS = [
  { titulo: 'Membro', largura: 380 },
  { titulo: 'Cargo / função', largura: 220 },
  { titulo: 'Valor', largura: 110 },
  { titulo: 'Situação', largura: 130 },
  { titulo: 'Observação', largura: 264 },
] as const;

// `baseCents` é o valor do clube em vigor na competência exportada (reajuste não reescreve o passado).
const valorDe = (m: Member, baseCents: number) => (m.mensalidade_cents && m.mensalidade_cents > 0 ? m.mensalidade_cents : baseCents);

const emAbertoDe = (linhas: LinhaMensalidade[]) => linhas.filter(l => l.status === 'pendente' || l.status === 'atrasado');
const recebidoDe = (linhas: LinhaMensalidade[], baseCents: number) => linhas.filter(l => l.status === 'pago').reduce((n, l) => n + valorDe(l.member, baseCents), 0);

// ---- Imagem (JPEG) ----

// `anual` é o resumo do ano (a conta da planilha): com ele a imagem do grupo ganha os valores do ano
// e a lista de quem deve quantos meses, informações que o quadro do mês sozinho não tem.
export async function gerarMensalidadeJpeg(resumo: ResumoMensalidade, linhas: LinhaMensalidade[], baseCents = MENSALIDADE_PADRAO_CENTS, anual: ResumoAnual | null = null): Promise<{ blob: Blob; nome: string }> {
  const brasao = await carregarBrasaoEFontes();

  const inicio = inicioDaArea, fim = fimDaArea, largura = fim - inicio;
  const LINHA = 44, CABECALHO = 36, LINHA_DIVIDA = 40;
  const escala = linhas.length > 50 ? 1.5 : 2;
  const deve = anual?.devem ?? [];
  const blocoAno = anual ? 30 + CABECALHO + Math.max(deve.length, 1) * LINHA_DIVIDA + 26 : 0;
  const alturaTotal = ALTURA_CABECALHO + CABECALHO + linhas.length * LINHA + 44 + blocoAno + 70;

  const { canvas, ctx } = canvasDoClube(alturaTotal, escala);

  const abertos = emAbertoDe(linhas).length;
  const desde = anual?.desdeMes ?? anual?.mes ?? 0;
  const periodo = anual ? (desde === anual.mes ? MESES_CURTOS[anual.mes - 1] : `${MESES_CURTOS[desde - 1]} A ${MESES_CURTOS[anual.mes - 1]}`) : '';
  const sublinha = anual
    ? `${resumo.total} membros ativos · ${resumo.emDia} em dia em ${MESES_CURTOS[anual.mes - 1]} · ${plural(anual.mesesAtrasados, 'mês', 'meses')} em atraso no ano · Emitido em ${emitidoEm()}`
    : `${resumo.emDia} de ${resumo.total} membros em dia · Emitido em ${emitidoEm()}`;
  const kpis = anual
    ? [
      { rotulo: 'ADIMPLÊNCIA', valor: `${resumo.percentual}%`, cor: resumo.percentual >= 80 ? COR.acido : resumo.percentual >= 50 ? COR.ambar : COR.sangue },
      { rotulo: 'ARRECADADO NO ANO', valor: brlValor(anual.arrecadadoAnoCents), cor: COR.acido },
      { rotulo: `EM ABERTO (${periodo})`, valor: brlValor(anual.emAbertoCents), cor: anual.atrasadoCents > 0 ? COR.sangue : anual.emAbertoCents ? COR.ambar : COR.osso },
    ]
    : [
      { rotulo: 'ADIMPLÊNCIA', valor: `${resumo.percentual}%`, cor: resumo.percentual >= 80 ? COR.acido : resumo.percentual >= 50 ? COR.ambar : COR.sangue },
      { rotulo: 'EM DIA', valor: `${resumo.emDia} de ${resumo.total}`, cor: COR.osso },
      { rotulo: 'EM ABERTO', valor: `${abertos} ${abertos === 1 ? 'membro' : 'membros'}`, cor: abertos ? COR.ambar : COR.osso },
    ];
  cabecalhoClube(ctx, {
    brasao, titulo: 'CARNICEIROS MOTO CLUBE',
    linha: `MENSALIDADES · ${competenciaLabel(resumo.competencia).toUpperCase()}`,
    sublinha, kpis,
  });

  const xDe = (k: number) => inicio + COLUNAS.slice(0, k).reduce((n, c) => n + c.largura, 0);

  let y = ALTURA_CABECALHO;
  ctx.fillStyle = COR.couro;
  ctx.fillRect(inicio, y, largura, CABECALHO);
  ctx.font = '700 12px Barlow, sans-serif';
  ctx.fillStyle = COR.tan;
  COLUNAS.forEach((col, k) => {
    const rotulo = col.titulo.toUpperCase();
    const w = ctx.measureText(rotulo).width;
    ctx.fillText(rotulo, k === 2 ? xDe(2) + COLUNAS[2].largura - 16 - w : xDe(k) + 16, y + 23);
  });
  y += CABECALHO;

  linhas.forEach((linha, i) => {
    if (i % 2 === 0) {
      ctx.fillStyle = 'rgba(255,255,255,0.03)';
      ctx.fillRect(inicio, y, largura, LINHA);
    }
    const base = y + LINHA / 2 + 6;
    const nome = linha.member.name + (linha.member.nickname ? `  “${linha.member.nickname}”` : '');
    if (linha.status === 'atrasado') {
      ctx.fillStyle = COR.sangue;
      ctx.fillRect(inicio, y, 3, LINHA);
    }
    ctx.font = '600 17px Barlow, sans-serif';
    ctx.fillStyle = COR.osso;
    const fixo = Number(linha.member.mensalidade_cents) > 0;
    const nomeDesenhado = truncar(ctx, nome, COLUNAS[0].largura - 32 - (linha.member.active ? 0 : 84) - (fixo ? 88 : 0));
    ctx.fillText(nomeDesenhado, xDe(0) + 16, base);
    if (fixo) pilula(ctx, xDe(0) + 26 + ctx.measureText(nomeDesenhado).width, base - 17, 'NÔMADE', COR.tan);
    if (!linha.member.active) {
      ctx.font = '700 10px Barlow, sans-serif';
      ctx.fillStyle = COR.tan;
      const rotulo = 'INATIVO';
      ctx.fillText(rotulo, xDe(1) - 16 - ctx.measureText(rotulo).width, base - 2);
    }
    ctx.font = '400 14px Barlow, sans-serif';
    ctx.fillStyle = COR.tan;
    ctx.fillText(truncar(ctx, memberLabel(linha.member), COLUNAS[1].largura - 32), xDe(1) + 16, base);

    ctx.font = '600 15px Barlow, sans-serif';
    ctx.fillStyle = linha.status === 'isento' ? COR.apagado : COR.osso;
    ctx.textAlign = 'right';
    ctx.fillText(linha.status === 'isento' ? 'isento' : brlValor(valorDe(linha.member, baseCents)), xDe(2) + COLUNAS[2].largura - 16, base);
    ctx.textAlign = 'left';

    const etiqueta = MENSALIDADE_STATUS_META[linha.status].label.toUpperCase();
    pilula(ctx, xDe(3) + 16, base - 18, etiqueta, STATUS_COR[linha.status], 11, 20);

    ctx.font = '400 14px Barlow, sans-serif';
    ctx.fillStyle = COR.apagado;
    ctx.fillText(truncar(ctx, linha.observacao ?? '', COLUNAS[4].largura - 32), xDe(4) + 16, base);

    ctx.fillStyle = COR.filete;
    ctx.fillRect(inicio, y + LINHA - 1, largura, 1);
    y += LINHA;
  });

  const emAberto = emAbertoDe(linhas).reduce((n, l) => n + valorDe(l.member, baseCents), 0);
  ctx.font = '700 14px Barlow, sans-serif';
  ctx.fillStyle = COR.tan;
  ctx.fillText(resumo.recorte ? 'TOTAIS DO RECORTADO' : 'TOTAIS DO MÊS', inicio + 16, y + 27);
  ctx.textAlign = 'right';
  ctx.fillStyle = COR.acido;
  ctx.fillText(`Recebido ${brlValor(recebidoDe(linhas, baseCents))}`, xDe(2) + COLUNAS[2].largura - 16, y + 27);
  ctx.fillStyle = emAberto ? COR.ambar : COR.apagado;
  ctx.fillText(`Em aberto ${brlValor(emAberto)}`, fim - 16, y + 27);
  ctx.textAlign = 'left';
  y += 44;

  // A conta do ano embaixo do quadro do mês: quem deve, desde quando, quantos meses e quanto no total.
  if (anual) {
    y += 30;
    ctx.fillStyle = COR.couro;
    ctx.fillRect(inicio, y, largura, CABECALHO);
    ctx.fillStyle = deve.length ? COR.ambar : COR.acido;
    ctx.fillRect(inicio, y, 3, CABECALHO);
    ctx.font = '700 12px Barlow, sans-serif';
    ctx.fillStyle = COR.tan;
    ctx.fillText(`QUEM DEVE NO ANO (${plural(deve.length, 'membro', 'membros')})`, inicio + 18, y + 23);
    ctx.textAlign = 'right';
    ctx.fillStyle = anual.mesesAtrasados ? COR.sangue : COR.apagado;
    ctx.fillText(`${plural(anual.mesesAtrasados, 'MÊS', 'MESES')} EM ATRASO · ${brlValor(anual.emAbertoCents)} EM ABERTO`, fim - 18, y + 23);
    ctx.textAlign = 'left';
    y += CABECALHO;

    if (!deve.length) {
      ctx.font = '400 15px Barlow, sans-serif';
      ctx.fillStyle = COR.apagado;
      ctx.fillText('Nenhum membro em débito no ano.', inicio + 16, y + 26);
      y += LINHA_DIVIDA;
    }
    deve.forEach((d, i) => {
      if (i % 2 === 0) {
        ctx.fillStyle = 'rgba(255,255,255,0.03)';
        ctx.fillRect(inicio, y, largura, LINHA_DIVIDA);
      }
      const base = y + LINHA_DIVIDA / 2 + 6;
      const cor = d.mesesAtrasados > 0 ? COR.sangue : COR.ambar;
      ctx.fillStyle = cor;
      ctx.fillRect(inicio + 14, base - 13, 8, 8);
      ctx.font = '600 16px Barlow, sans-serif';
      ctx.fillStyle = COR.osso;
      const nome = truncar(ctx, d.name, xDe(1) - inicio - 78);
      ctx.fillText(nome, inicio + 36, base);
      let proximo = inicio + 48 + ctx.measureText(nome).width;
      if (d.fixo) {
        const w = pilula(ctx, proximo, base - 15, 'NÔMADE', COR.tan);
        proximo += w + 12;
      }
      ctx.font = '400 14px Barlow, sans-serif';
      ctx.fillStyle = COR.apagado;
      const meses = `${plural(d.meses, 'mês', 'meses')} em aberto${d.mesesAtrasados ? ` · ${plural(d.mesesAtrasados, 'atrasado', 'atrasados')}` : ''} · ${brlValor(d.aPagarCents)} a pagar`;
      ctx.fillText(truncar(ctx, meses, xDe(3) - proximo - 40), proximo, base);
      ctx.font = '600 14px Barlow, sans-serif';
      ctx.fillStyle = COR.tan;
      ctx.fillText(d.ate > d.de ? `${MESES_CURTOS[d.de - 1]}–${MESES_CURTOS[d.ate - 1]}` : MESES_CURTOS[d.ate - 1], xDe(3) + 16, base);
      ctx.textAlign = 'right';
      ctx.font = '700 17px Barlow, sans-serif';
      ctx.fillStyle = cor;
      ctx.fillText(brlValor(d.totalCents), fim - 16, base);
      ctx.textAlign = 'left';
      ctx.fillStyle = COR.filete;
      ctx.fillRect(inicio, y + LINHA_DIVIDA - 1, largura, 1);
      y += LINHA_DIVIDA;
    });
    y += 26;
  }

  rodapeClube(ctx, y, `Gerado pela Central do Clube em ${emitidoEm()}${resumo.recorte ? ` · Recorte: ${resumo.recorte}` : ''}`, `competência ${resumo.competencia}`);
  return paraJpeg(canvas, `mensalidade-${resumo.competencia}.jpg`);
}

// ---- Planilha (XLSX) ----

const CRC32 = (() => {
  const tabela = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; tabela[n] = c >>> 0; }
  return tabela;
})();
function crc32(dados: Uint8Array) {
  let crc = 0xFFFFFFFF;
  for (let i = 0; i < dados.length; i++) crc = CRC32[(crc ^ dados[i]) & 255] ^ (crc >>> 8);
  return (crc ^ 0xFFFFFFFF) >>> 0;
}
const u16 = (n: number) => Uint8Array.from([n & 255, (n >>> 8) & 255]);
const u32 = (n: number) => Uint8Array.from([n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255]);
function juntar(...partes: Uint8Array[]) {
  const saida = new Uint8Array(partes.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of partes) { saida.set(p, at); at += p.length; }
  return saida;
}
const utf8 = (texto: string) => new TextEncoder().encode(texto);
const xmlEsc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c] as string));

// ZIP com os arquivos armazenados sem compressão: qualquer leitor de planilha abre.
function zip(arquivos: { nome: string; dados: Uint8Array }[]): Uint8Array {
  const agora = new Date();
  const hora = (agora.getHours() << 11) | (agora.getMinutes() << 5) | (agora.getSeconds() >> 1);
  const data = ((agora.getFullYear() - 1980) << 9) | ((agora.getMonth() + 1) << 5) | agora.getDate();
  const locais: Uint8Array[] = [], centrais: Uint8Array[] = [];
  let offset = 0;
  for (const { nome, dados } of arquivos) {
    const nomeBytes = utf8(nome), crc = crc32(dados);
    locais.push(juntar(
      u32(0x04034b50), u16(20), u16(0x0800), u16(0), u16(hora), u16(data), u32(crc), u32(dados.length), u32(dados.length), u16(nomeBytes.length), u16(0), nomeBytes, dados,
    ));
    centrais.push(juntar(
      u32(0x02014b50), u16(20), u16(20), u16(0x0800), u16(0), u16(hora), u16(data), u32(crc), u32(dados.length), u32(dados.length), u16(nomeBytes.length), u16(0), u16(0), u16(0), u16(0), u32(0), u32(offset), nomeBytes,
    ));
    offset += 30 + nomeBytes.length + dados.length;
  }
  const diretorio = juntar(...centrais);
  return juntar(...locais, diretorio, u32(0x06054b50), u16(0), u16(0), u16(arquivos.length), u16(arquivos.length), u32(diretorio.length), u32(offset), u16(0));
}

const STATUS_FILL: Record<MensalidadeStatus, number> = { pago: 4, pendente: 5, atrasado: 6, isento: 7 };
const STATUS_XF: Record<MensalidadeStatus, number> = { pago: 11, pendente: 12, atrasado: 13, isento: 14 };

export async function gerarMensalidadeXlsx(resumo: ResumoMensalidade, linhas: LinhaMensalidade[], baseCents = MENSALIDADE_PADRAO_CENTS): Promise<{ blob: Blob; nome: string }> {
  const brasao = new Uint8Array(await (await fetch(BRASAO)).arrayBuffer());
  const competencia = competenciaLabel(resumo.competencia);
  const emAberto = emAbertoDe(linhas).reduce((n, l) => n + valorDe(l.member, baseCents), 0);
  const brlTexto = (cents: number) => `R$ ${(cents / 100).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.')}`;

  const fonte = (tamanho: number, cor: string, negrito = false) => `<font><sz val="${tamanho}"/>${negrito ? '<b/>' : ''}<color rgb="${cor}"/><name val="Calibri"/><family val="2"/></font>`;
  const FONTES = [
    fonte(11, 'FF1F1A14'), fonte(20, 'FFD8362A', true), fonte(12, 'FF201A14', true), fonte(11, 'FF7A7167'), fonte(11, 'FFF3E9DA', true),
    fonte(11, 'FF1F1A14'), fonte(11, 'FF1F1A14', true), fonte(11, 'FFFFFFFF', true), fonte(12, 'FF201A14', true), fonte(12, 'FFC42F23', true),
  ];
  const preench = (rgb: string) => `<fill><patternFill patternType="solid"><fgColor rgb="${rgb}"/><bgColor indexed="64"/></patternFill></fill>`;
  const PREENCH = [
    '<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>',
    preench('FF14100B'), preench('FFFAF8F5'), preench('FF548228'), preench('FF967A54'), preench('FFC42F23'), preench('FF2870AA'), preench('FFF3E9DA'),
  ];
  const BORDAS = [
    '<border><left/><right/><top/><bottom/><diagonal/></border>',
    '<border><left/><right/><top/><bottom style="thin"><color rgb="FFD8362A"/></bottom><diagonal/></border>',
  ];
  const xf = (fontId: number, fillId: number) => `<xf numFmtId="0" fontId="${fontId}" fillId="${fillId}" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>`;
  const xfMoeda = (fontId: number, fillId: number) => `<xf numFmtId="164" fontId="${fontId}" fillId="${fillId}" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"/>`;
  const XFS = [
    '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>',
    '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>',
    '<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/>',
    '<xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1"/>',
    xf(4, 2),
    xf(5, 3), xf(5, 0),
    xf(6, 3), xf(6, 0),
    xfMoeda(5, 3), xfMoeda(5, 0),
    xf(7, STATUS_FILL.pago), xf(7, STATUS_FILL.pendente), xf(7, STATUS_FILL.atrasado), xf(7, STATUS_FILL.isento),
    xf(8, 8),
    xfMoeda(9, 8),
  ];

  const LETRA = ['A', 'B', 'C', 'D', 'E'];
  const cel = (ref: string, estilo: number, valor?: string) => valor === undefined
    ? `<c r="${ref}" s="${estilo}"/>`
    : `<c r="${ref}" s="${estilo}" t="inlineStr"><is><t xml:space="preserve">${xmlEsc(valor)}</t></is></c>`;
  const celMoeda = (ref: string, estilo: number, cents: number) => `<c r="${ref}" s="${estilo}"><v>${(cents / 100).toFixed(2)}</v></c>`;
  const linhaXml = (r: number, altura: number, celulas: string) => `<row r="${r}" ht="${altura}" customHeight="1">${celulas}</row>`;

  const linhasXml = [
    linhaXml(1, 30, cel('B1', 1, 'CARNICEIROS MOTO CLUBE')),
    linhaXml(2, 22, cel('B2', 2, `Mensalidades · ${competencia}`)),
    linhaXml(3, 22, cel('B3', 3, `Adimplência ${resumo.percentual}% · ${resumo.emDia} de ${resumo.total} membros em dia · Em aberto ${brlTexto(emAberto)}`)),
    linhaXml(4, 8, ''),
    linhaXml(5, 22, ['Membro', 'Cargo / função', 'Valor (R$)', 'Situação', 'Observação'].map((t, k) => cel(`${LETRA[k]}5`, 4, t)).join('')),
  ];
  linhas.forEach((linha, i) => {
    const r = 6 + i, zebra = i % 2 === 0;
    const nome = `${linha.member.name}${linha.member.nickname ? ` (${linha.member.nickname})` : ''}${linha.member.active ? '' : ' — inativo'}`;
    const valor = linha.status === 'isento' ? cel(`C${r}`, zebra ? 5 : 6, 'Isento') : celMoeda(`C${r}`, zebra ? 9 : 10, valorDe(linha.member, baseCents));
    linhasXml.push(linhaXml(r, 18, [
      cel(`A${r}`, zebra ? 7 : 8, nome),
      cel(`B${r}`, zebra ? 5 : 6, memberLabel(linha.member)),
      valor,
      cel(`D${r}`, STATUS_XF[linha.status], MENSALIDADE_STATUS_META[linha.status].label),
      cel(`E${r}`, zebra ? 5 : 6, linha.observacao ?? undefined),
    ].join('')));
  });

  const rEspaco = 6 + linhas.length;
  const rTotal = rEspaco + 1;
  const rNota = rTotal + 1;
  linhasXml.push(linhaXml(rEspaco, 8, ''));
  linhasXml.push(linhaXml(rTotal, 22, [
    cel(`A${rTotal}`, 15, `TOTAIS DO RECORTADO · ${linhas.length} ${linhas.length === 1 ? 'membro' : 'membros'}`),
    cel(`B${rTotal}`, 15),
    celMoeda(`C${rTotal}`, 16, recebidoDe(linhas, baseCents)),
    cel(`D${rTotal}`, 15),
    cel(`E${rTotal}`, 15, `Em aberto ${brlTexto(emAberto)}`),
  ].join('')));
  linhasXml.push(linhaXml(rNota, 18, cel(`A${rNota}`, 3, `Gerado pela Central do Clube em ${emitidoEm()}${resumo.recorte ? ` · Recorte: ${resumo.recorte}` : ''}`)));

  const folha = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>
<dimension ref="A1:E${rNota}"/>
<sheetViews><sheetView workbookViewId="0"><pane ySplit="5" topLeftCell="A6" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>
<sheetFormatPr defaultRowHeight="15"/>
<cols><col min="1" max="1" width="34" customWidth="1"/><col min="2" max="2" width="26" customWidth="1"/><col min="3" max="3" width="12" customWidth="1"/><col min="4" max="4" width="13" customWidth="1"/><col min="5" max="5" width="36" customWidth="1"/></cols>
<sheetData>${linhasXml.join('')}</sheetData>
<pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.3" footer="0.3"/>
<pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/>
<drawing r:id="rId1"/>
</worksheet>`;

  const estilos = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="1"><numFmt numFmtId="164" formatCode="&quot;R$ &quot;#,##0.00"/></numFmts>
<fonts count="${FONTES.length}">${FONTES.join('')}</fonts>
<fills count="${PREENCH.length}">${PREENCH.join('')}</fills>
<borders count="2">${BORDAS.join('')}</borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="${XFS.length}">${XFS.join('')}</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
<dxfs count="0"/>
</styleSheet>`;

  const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const xml = (corpo: string) => utf8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n${corpo}`);
  const rels = (itens: [string, string, string][]) => xml(`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${itens.map(([id, tipo, alvo]) => `<Relationship Id="${id}" Type="${REL}/${tipo}" Target="${alvo}"/>`).join('')}</Relationships>`);
  const arquivos = [
    { nome: '[Content_Types].xml', dados: xml(`<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Default Extension="png" ContentType="image/png"/>
<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
<Override PartName="/xl/drawings/drawing1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>
</Types>`) },
    { nome: '_rels/.rels', dados: rels([['rId1', 'officeDocument', 'xl/workbook.xml']]) },
    { nome: 'xl/workbook.xml', dados: xml(`<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${REL}">
<sheets><sheet name="Mensalidades" sheetId="1" r:id="rId1"/></sheets>
</workbook>`) },
    { nome: 'xl/_rels/workbook.xml.rels', dados: rels([['rId1', 'worksheet', 'worksheets/sheet1.xml'], ['rId2', 'styles', 'styles.xml']]) },
    { nome: 'xl/worksheets/sheet1.xml', dados: utf8(folha) },
    { nome: 'xl/worksheets/_rels/sheet1.xml.rels', dados: rels([['rId1', 'drawing', '../drawings/drawing1.xml']]) },
    { nome: 'xl/styles.xml', dados: utf8(estilos) },
    { nome: 'xl/drawings/drawing1.xml', dados: xml(`<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="${REL}">
<xdr:oneCellAnchor>
<xdr:from><xdr:col>0</xdr:col><xdr:colOff>57150</xdr:colOff><xdr:row>0</xdr:row><xdr:rowOff>38100</xdr:rowOff></xdr:from>
<xdr:ext cx="914400" cy="914400"/>
<xdr:pic>
<xdr:nvPicPr><xdr:cNvPr id="2" name="Brasao"/><xdr:cNvPicPr/></xdr:nvPicPr>
<xdr:blipFill><a:blip r:embed="rId1"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill>
<xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="914400" cy="914400"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr>
</xdr:pic>
<xdr:clientData/>
</xdr:oneCellAnchor>
</xdr:wsDr>`) },
    { nome: 'xl/drawings/_rels/drawing1.xml.rels', dados: rels([['rId1', 'image', '../media/image1.png']]) },
    { nome: 'xl/media/image1.png', dados: brasao },
  ];

  return { blob: new Blob([zip(arquivos) as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), nome: `mensalidade-${resumo.competencia}.xlsx` };
}
