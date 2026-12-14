// Relatório anual das mensalidades: uma linha por membro, uma coluna por mês, somas no fim.
// Módulo puro (sem banco, sem rede): a mesma planilha serve o download e o envio ao WhatsApp.
import { brl, competenciaHoje, mesesDoRecorte, valorDaMensalidade, valoresEmVigor } from './mensalidadeResumo.mjs';

const MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
const MESES_CURTOS = ['JAN', 'FEV', 'MAR', 'ABR', 'MAI', 'JUN', 'JUL', 'AGO', 'SET', 'OUT', 'NOV', 'DEZ'];
const pad2 = n => String(n).padStart(2, '0');
const mesNome = mes => MESES[mes - 1].toLowerCase();

export const STATUS_ROTULO = { pago: 'Pago', pendente: 'A pagar', atrasado: 'Atrasado', isento: 'Isento' };

// `membros` são os ativos; `lancamentos` são as linhas do livro-razão (member_id, competencia, status).
// `valores` é o histórico de reajustes: cada mês soma pelo valor que estava em vigor nele.
// Cobre o ano a partir de janeiro de 2026 (MENSALIDADE_DESDE) até o mês pedido: antes disso não havia
// lançamento, então o relatório fica vazio em vez de criar atraso. Mês passado sem lançamento vira atrasado.
export function calcularRelatorio(membros, lancamentos, { ano, mes, hoje = competenciaHoje(), valores = [] } = {}) {
  const statusDe = new Map(lancamentos.map(l => [`${l.member_id}|${l.competencia}`, l.status]));
  const [anoHoje, mesHoje] = hoje.split('-').map(Number);
  const recorte = mesesDoRecorte(ano, mes, hoje);
  const competenciaDe = n => `${ano}-${pad2(n)}`;
  const emVigor = valoresEmVigor(valores);
  const valorDoClube = recorte.meses.map(n => emVigor(competenciaDe(n)));
  // Intervalos de mesmo valor dentro do período: é o histórico que a planilha precisa mostrar.
  const faixas = [];
  recorte.meses.forEach((mesNumero, i) => {
    const faixa = faixas[faixas.length - 1];
    if (faixa && faixa.valorCents === valorDoClube[i]) faixa.ate = mesNumero;
    else faixas.push({ de: mesNumero, ate: mesNumero, valorCents: valorDoClube[i] });
  });
  const relatorio = {
    ano, mes, competencia: competenciaDe(mes), mesesConsiderados: recorte.meses.length,
    desdeMes: recorte.de, ateMes: recorte.ate, membros: [],
    valorPadraoCents: emVigor(competenciaDe(mes)), faixas,
    total: { arrecadadoCents: 0, atrasadoCents: 0, aPagarCents: 0, emAbertoCents: 0, emDiaMes: 0 },
    porMes: recorte.meses.map((mesNumero, i) => ({ mes: mesNumero, valorCents: valorDoClube[i], arrecadadoCents: 0, emDia: 0, atrasadoCents: 0, aPagarCents: 0, emAbertoCents: 0 })),
  };
  const ativos = membros.filter(m => m.active !== false).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  for (const m of ativos) {
    const linha = {
      id: m.id, name: m.name, cargo: m.cargo ?? null, funcao: m.funcao ?? null,
      valorCents: valorDaMensalidade(m, emVigor, competenciaDe(mes)),
      meses: [], pagos: 0, isentos: 0, atrasados: 0, arrecadadoCents: 0, atrasadoCents: 0, aPagarCents: 0, emAbertoCents: 0,
    };
    for (const n of recorte.meses) {
      const valor = valorDaMensalidade(m, emVigor, competenciaDe(n));
      const gravado = statusDe.get(`${m.id}|${competenciaDe(n)}`);
      const status = gravado === 'pago' || gravado === 'isento' || gravado === 'atrasado'
        ? gravado
        : (ano < anoHoje || n < mesHoje) ? 'atrasado' : 'pendente';
      linha.meses.push(status);
      const noMes = relatorio.porMes[n - recorte.de];
      if (status === 'pago') {
        linha.pagos++; linha.arrecadadoCents += valor; noMes.arrecadadoCents += valor; noMes.emDia++;
      } else if (status === 'isento') {
        linha.isentos++; noMes.emDia++;
      } else if (status === 'atrasado') {
        linha.atrasados++; linha.atrasadoCents += valor; noMes.atrasadoCents += valor; noMes.emAbertoCents += valor;
      } else {
        linha.aPagarCents += valor; noMes.aPagarCents += valor; noMes.emAbertoCents += valor;
      }
      if (n === mes && (status === 'pago' || status === 'isento')) relatorio.total.emDiaMes++;
    }
    linha.emAbertoCents = linha.atrasadoCents + linha.aPagarCents;
    relatorio.membros.push(linha);
    for (const k of ['arrecadadoCents', 'atrasadoCents', 'aPagarCents', 'emAbertoCents']) relatorio.total[k] += linha[k];
  }
  return relatorio;
}

export function nomeRelatorio(relatorio) {
  return `mensalidades-${relatorio.ano}-ate-${mesNome(relatorio.mes)}.xlsx`;
}

// Legenda que acompanha o arquivo no grupo.
export function legendaRelatorio(relatorio) {
  const t = relatorio.total;
  return [
    '*Carniceiros MC · mensalidades*',
    `Relatório de ${relatorio.ano} atualizado até ${mesNome(relatorio.mes)}: ${relatorio.membros.length} membros ativos.`,
    `Arrecadado no ano: ${brl(t.arrecadadoCents)} · Em atraso: ${brl(t.atrasadoCents)} · A pagar: ${brl(t.aPagarCents)} · Em aberto: ${brl(t.emAbertoCents)}`,
  ].join('\n');
}

// ---- XLSX montado à mão (ZIP com entradas armazenadas), sem dependência de biblioteca ----

const esc = s => String(s).replace(/[<>&"']/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[c]);
const coluna = n => { let s = ''; for (let x = n; x > 0; x = Math.floor((x - 1) / 26)) s = String.fromCharCode(65 + (x - 1) % 26) + s; return s; };
const utf8 = s => new TextEncoder().encode(s);

const CRC32 = (() => {
  const tabela = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; tabela[n] = c >>> 0; }
  return tabela;
})();
const crc32 = dados => { let c = 0xFFFFFFFF; for (const b of dados) c = CRC32[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
const u16 = n => Uint8Array.from([n & 255, n >>> 8 & 255]);
const u32 = n => Uint8Array.from([n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255]);
const juntar = (...partes) => {
  const saida = new Uint8Array(partes.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of partes) { saida.set(p, at); at += p.length; }
  return saida;
};
function zip(arquivos) {
  const locais = [], centrais = [];
  let offset = 0;
  for (const { nome, dados } of arquivos) {
    const nomeBytes = utf8(nome), crc = crc32(dados);
    locais.push(juntar(u32(0x04034b50), u16(20), u16(0x0800), u16(0), u16(0), u16(0x21), u32(crc), u32(dados.length), u32(dados.length), u16(nomeBytes.length), u16(0), nomeBytes, dados));
    centrais.push(juntar(u32(0x02014b50), u16(20), u16(20), u16(0x0800), u16(0), u16(0), u16(0x21), u32(crc), u32(dados.length), u32(dados.length), u16(nomeBytes.length), u16(0), u16(0), u16(0), u16(0), u32(0), u32(offset), nomeBytes));
    offset += 30 + nomeBytes.length + dados.length;
  }
  const diretorio = juntar(...centrais);
  return juntar(...locais, diretorio, u32(0x06054b50), u16(0), u16(0), u16(arquivos.length), u16(arquivos.length), u32(diretorio.length), u32(offset), u16(0));
}

export function renderRelatorioXlsx(relatorio, { geradoEm = new Date() } = {}) {
  const U = relatorio.mesesConsiderados;
  const totalCols = 3 + U + 5;
  const ultima = coluna(totalCols);
  const cTexto = (ref, xf, valor) => `<c r="${ref}" s="${xf}" t="inlineStr"><is><t xml:space="preserve">${esc(valor)}</t></is></c>`;
  const cNumero = (ref, xf, valor) => `<c r="${ref}" s="${xf}"><v>${valor}</v></c>`;
  const cMoeda = (ref, xf, cents) => cNumero(ref, xf, (cents / 100).toFixed(2));
  const STATUS_XF = { pago: 9, pendente: 10, atrasado: 11, isento: 12 };

  const linhas = [];
  let r = 0;
  const add = (altura, celulas) => linhas.push(`<row r="${++r}" ht="${altura}" customHeight="1">${celulas}</row>`);
  const vazio = altura => add(altura, '');

  const fuso = { timeZone: 'America/Sao_Paulo' };
  const dia = new Intl.DateTimeFormat('pt-BR', { ...fuso, day: '2-digit', month: '2-digit', year: 'numeric' }).format(geradoEm);
  const hora = new Intl.DateTimeFormat('en-GB', { ...fuso, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(geradoEm);
  const t = relatorio.total;
  const n = relatorio.membros.length;
  // Intervalos de valor do clube no período: o reajuste não apaga o que foi cobrado antes dele.
  const faixaTexto = (relatorio.faixas ?? []).map(f => {
    const periodo = f.de === f.ate ? MESES_CURTOS[f.de - 1] : `${MESES_CURTOS[f.de - 1]}–${MESES_CURTOS[f.ate - 1]}`;
    return `${periodo} ${brl(f.valorCents)}`;
  }).join(' · ');
  // O período coberto começa em janeiro de 2026 (ou no primeiro mês com valor registrado), não em janeiro de qualquer ano.
  const periodo = U ? `de ${mesNome(relatorio.desdeMes ?? 1)} a ${mesNome(relatorio.ateMes ?? relatorio.mes)} de ${relatorio.ano}` : `sem mensalidades em ${relatorio.ano}`;

  add(30, cTexto('A1', 1, `CARNICEIROS MOTO CLUBE · MENSALIDADES ${relatorio.ano}`));
  add(22, cTexto('A2', 2, `Controle por membro e mês · ${periodo}${U ? ` · ${t.emDiaMes} de ${n} membros em dia em ${mesNome(relatorio.mes)}` : ''}${faixaTexto ? ` · Valor do clube: ${faixaTexto}` : ''}`));
  add(22, cTexto('A3', 3, `Arrecadado no ano: ${brl(t.arrecadadoCents)} · Em atraso: ${brl(t.atrasadoCents)} · A pagar: ${brl(t.aPagarCents)} · Em aberto: ${brl(t.emAbertoCents)}`));
  vazio(8);

  const cabecalho = ['Membro', 'Cargo / função', 'Valor mensal', ...relatorio.porMes.map(p => MESES_CURTOS[p.mes - 1]), 'Meses pagos', 'Arrecadado', 'Em atraso', 'A pagar', 'Em aberto'];
  add(22, cabecalho.map((titulo, k) => cTexto(`${coluna(k + 1)}${r + 1}`, 4, titulo)).join(''));

  relatorio.membros.forEach((m, i) => {
    const zebra = i % 2 === 0;
    const textoXf = zebra ? 5 : 6, moedaXf = zebra ? 7 : 8, intXf = zebra ? 16 : 17;
    const ref = k => `${coluna(k)}${r + 1}`;
    add(18, [
      cTexto(ref(1), textoXf, m.name),
      cTexto(ref(2), textoXf, [m.cargo, m.funcao].filter(Boolean).join(' · ') || '—'),
      cMoeda(ref(3), moedaXf, m.valorCents),
      ...m.meses.map((status, k) => cTexto(ref(4 + k), STATUS_XF[status], STATUS_ROTULO[status])),
      cNumero(ref(4 + U), intXf, m.pagos),
      cMoeda(ref(5 + U), moedaXf, m.arrecadadoCents),
      cMoeda(ref(6 + U), moedaXf, m.atrasadoCents),
      cMoeda(ref(7 + U), moedaXf, m.aPagarCents),
      cMoeda(ref(8 + U), moedaXf, m.emAbertoCents),
    ].join(''));
  });

  const refTotal = k => `${coluna(k)}${r + 1}`;
  const pagosTotal = relatorio.membros.reduce((soma, m) => soma + m.pagos, 0);
  add(22, [
    cTexto(refTotal(1), 13, `TOTAIS · ${n} ${n === 1 ? 'MEMBRO' : 'MEMBROS'}`),
    cTexto(refTotal(2), 13, ''), cTexto(refTotal(3), 13, ''),
    ...Array.from({ length: U }, (_, k) => cTexto(refTotal(4 + k), 13, '')),
    cNumero(refTotal(4 + U), 18, pagosTotal),
    cMoeda(refTotal(5 + U), 14, t.arrecadadoCents),
    cMoeda(refTotal(6 + U), 14, t.atrasadoCents),
    cMoeda(refTotal(7 + U), 14, t.aPagarCents),
    cMoeda(refTotal(8 + U), 14, t.emAbertoCents),
  ].join(''));
  vazio(8);

  add(22, cTexto(refTotal(1), 15, 'RESUMO POR MÊS'));
  add(22, ['Mês', 'Valor do clube', 'Arrecadado', 'Em dia', 'Em atraso', 'A pagar', 'Em aberto'].map((titulo, k) => cTexto(refTotal(k + 1), 4, titulo)).join(''));
  relatorio.porMes.forEach((p, i) => {
    const zebra = i % 2 === 0;
    const ref = k => `${coluna(k)}${r + 1}`;
    add(18, [
      cTexto(ref(1), zebra ? 5 : 6, MESES[p.mes - 1].charAt(0) + MESES[p.mes - 1].slice(1).toLowerCase()),
      cMoeda(ref(2), zebra ? 7 : 8, p.valorCents ?? relatorio.valorPadraoCents ?? 0),
      cMoeda(ref(3), zebra ? 7 : 8, p.arrecadadoCents),
      cNumero(ref(4), zebra ? 16 : 17, p.emDia),
      cMoeda(ref(5), zebra ? 7 : 8, p.atrasadoCents),
      cMoeda(ref(6), zebra ? 7 : 8, p.aPagarCents),
      cMoeda(ref(7), zebra ? 7 : 8, p.emAbertoCents),
    ].join(''));
  });
  vazio(8);
  add(18, cTexto(`${coluna(1)}${r + 1}`, 2, 'Pago · Isento (não conta valor) · Atrasado (mês passado sem pagamento) · A pagar (mês atual em aberto)'));
  add(18, cTexto(`${coluna(1)}${r + 1}`, 2, `Gerado pela Central do Clube em ${dia} às ${hora}`));

  const folha = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>
<dimension ref="A1:${ultima}${r}"/>
<sheetViews><sheetView workbookViewId="0" tabSelected="1"><pane ySplit="5" topLeftCell="A6" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>
<sheetFormatPr defaultRowHeight="15"/>
<cols><col min="1" max="1" width="34" customWidth="1"/><col min="2" max="2" width="24" customWidth="1"/><col min="3" max="3" width="13" customWidth="1"/>${U ? `<col min="4" max="${3 + U}" width="14" customWidth="1"/>` : ''}<col min="${4 + U}" max="${4 + U}" width="12" customWidth="1"/><col min="${5 + U}" max="${totalCols}" width="14" customWidth="1"/></cols>
<sheetData>${linhas.join('')}</sheetData>
<mergeCells count="3"><mergeCell ref="A1:${ultima}1"/><mergeCell ref="A2:${ultima}2"/><mergeCell ref="A3:${ultima}3"/></mergeCells>
<pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.3" footer="0.3"/>
<pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/>
</worksheet>`;

  const fonte = (tamanho, cor, negrito = false, italico = false) => `<font><sz val="${tamanho}"/>${negrito ? '<b/>' : ''}${italico ? '<i/>' : ''}<color rgb="${cor}"/><name val="Calibri"/><family val="2"/></font>`;
  const FONTES = [
    fonte(11, 'FF1F1A14'), fonte(20, 'FFD8362A', true), fonte(11, 'FF7A7167', false, true), fonte(11, 'FF201A14', true),
    fonte(11, 'FFF3E9DA', true), fonte(11, 'FFC42F23', true), fonte(11, 'FF14100B', true),
  ];
  const preench = rgb => `<fill><patternFill patternType="solid"><fgColor rgb="${rgb}"/><bgColor indexed="64"/></patternFill></fill>`;
  const PREENCH = [
    '<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>',
    preench('FF14100B'), preench('FFFAF8F5'), preench('FFE4F0D2'), preench('FFFBEFD9'), preench('FFF8D7D3'), preench('FFF3E9DA'), preench('FFE3E9F3'),
  ];
  const xf = (fontId, fillId, extra = '') => `<xf numFmtId="0" fontId="${fontId}" fillId="${fillId}" borderId="0" xfId="0" applyFont="1" applyFill="1"${extra || '/>'}`;
  const xfMoeda = (fontId, fillId) => `<xf numFmtId="164" fontId="${fontId}" fillId="${fillId}" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1"/>`;
  const CENTRO = ' applyAlignment="1"><alignment horizontal="center"/></xf>';
  const XFS = [
    '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>',
    xf(1, 0), xf(2, 0), xf(3, 0),
    xf(4, 2, CENTRO),
    xf(0, 3), xf(0, 0),
    xfMoeda(0, 3), xfMoeda(0, 0),
    xf(0, 4, CENTRO), xf(0, 5, CENTRO), xf(5, 6, CENTRO), xf(0, 7, CENTRO),
    xf(6, 7), xfMoeda(6, 7),
    xf(1, 0),
    `<xf numFmtId="0" fontId="0" fillId="3" borderId="0" xfId="0" applyFill="1" applyAlignment="1"><alignment horizontal="center"/></xf>`,
    `<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment horizontal="center"/></xf>`,
    xf(6, 7, CENTRO),
  ];

  const xml = corpo => utf8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n${corpo}`);
  const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const rels = itens => xml(`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${itens.map(([id, tipo, alvo]) => `<Relationship Id="${id}" Type="${REL}/${tipo}" Target="${alvo}"/>`).join('')}</Relationships>`);
  const arquivos = [
    { nome: '[Content_Types].xml', dados: xml(`<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
</Types>`) },
    { nome: '_rels/.rels', dados: rels([['rId1', 'officeDocument', 'xl/workbook.xml']]) },
    { nome: 'xl/workbook.xml', dados: xml(`<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${REL}"><sheets><sheet name="Mensalidades ${relatorio.ano}" sheetId="1" r:id="rId1"/></sheets></workbook>`) },
    { nome: 'xl/_rels/workbook.xml.rels', dados: rels([['rId1', 'worksheet', 'worksheets/sheet1.xml'], ['rId2', 'styles', 'styles.xml']]) },
    { nome: 'xl/worksheets/sheet1.xml', dados: utf8(folha) },
    { nome: 'xl/styles.xml', dados: xml(`<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="1"><numFmt numFmtId="164" formatCode="&quot;R$ &quot;#,##0.00"/></numFmts>
<fonts count="${FONTES.length}">${FONTES.join('')}</fonts>
<fills count="${PREENCH.length}">${PREENCH.join('')}</fills>
<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="${XFS.length}">${XFS.join('')}</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
<dxfs count="0"/>
</styleSheet>`) },
  ];
  return zip(arquivos);
}
