// Resumo das mensalidades com a lógica da planilha do clube: ano corrente, quem pagou o mês e quem deve quanto.
// Módulo puro (sem banco, sem rede): o mesmo cálculo alimenta a tela, a imagem e o envio ao WhatsApp.

// Valor do clube enquanto não houver reajuste registrado (2026 inteiro foi R$ 90).
export const MENSALIDADE_PADRAO_CENTS = 9000;
// O livro-razão do clube começa em janeiro de 2026. Antes disso não havia lançamento, então
// nenhum mês de 2025 (ou anterior) pode virar atraso inventado na conta do ano.
export const MENSALIDADE_DESDE = '2026-01';
const MESES = ['JANEIRO', 'FEVEREIRO', 'MARÇO', 'ABRIL', 'MAIO', 'JUNHO', 'JULHO', 'AGOSTO', 'SETEMBRO', 'OUTUBRO', 'NOVEMBRO', 'DEZEMBRO'];
const MESES_CURTOS = ['JAN', 'FEV', 'MAR', 'ABR', 'MAI', 'JUN', 'JUL', 'AGO', 'SET', 'OUT', 'NOV', 'DEZ'];
const pad2 = n => String(n).padStart(2, '0');
const COMPETENCIA_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const plural = (n, singular, plural_) => `${n} ${n === 1 ? singular : plural_}`;

// Competência (AAAA-MM) agora no fuso do clube.
export function competenciaHoje() {
  const partes = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit' }).formatToParts(new Date()).map(p => [p.type, p.value]));
  return `${partes.year}-${partes.month}`;
}

export function shiftCompetencia(competencia, delta) {
  const [ano, mes] = competencia.split('-').map(Number);
  const total = ano * 12 + (mes - 1) + delta;
  return `${Math.floor(total / 12)}-${pad2((total % 12) + 1)}`;
}

// O histórico chega do banco sem ordem garantida; o resolutor ordena uma vez e responde por competência.
// Cada reajuste vale da competência dele em diante, então os meses anteriores mantêm o valor da época.
export function valoresEmVigor(valores = []) {
  const ordenados = (Array.isArray(valores) ? valores : [])
    .filter(v => typeof v?.competencia === 'string' && COMPETENCIA_RE.test(v.competencia) && Number.isInteger(v.valor_cents) && v.valor_cents > 0)
    .sort((a, b) => a.competencia.localeCompare(b.competencia));
  return competencia => {
    let valor = MENSALIDADE_PADRAO_CENTS;
    for (const v of ordenados) {
      if (v.competencia > competencia) break;
      valor = v.valor_cents;
    }
    return valor;
  };
}

// Valor devido pelo membro na competência: o valor próprio do cadastro vence o valor do clube.
export function valorDaMensalidade(member, emVigor, competencia) {
  const v = member?.mensalidade_cents;
  if (Number.isInteger(v) && v > 0 && v <= 100_000_000) return v;
  return typeof emVigor === 'function' && competencia ? emVigor(competencia) : MENSALIDADE_PADRAO_CENTS;
}

// Membro com valor próprio no cadastro (os nômades pagam valor fixo): no resumo ele sai da lista do geral.
export function temValorFixo(member) {
  const v = member?.mensalidade_cents;
  return Number.isInteger(v) && v > 0 && v <= 100_000_000;
}

export function brl(cents) {
  const reais = Math.floor(cents / 100), centavos = cents % 100;
  return `R$ ${String(reais).replace(/\B(?=(\d{3})+(?!\d))/g, '.')},${pad2(centavos)}`;
}

// Meses que entram na conta do ano: nunca antes de MENSALIDADE_DESDE e nunca depois do mês pedido
// ou do mês corrente. `meses` vazio significa que aquele ano ainda não tem mensalidade no clube.
export function mesesDoRecorte(ano, mes, hoje = competenciaHoje()) {
  const [anoHoje, mesHoje] = String(hoje).split('-').map(Number);
  const [anoDesde, mesDesde] = MENSALIDADE_DESDE.split('-').map(Number);
  const de = ano < anoDesde ? 0 : ano > anoDesde ? 1 : mesDesde;
  const ate = ano < anoHoje ? mes : ano > anoHoje ? 0 : Math.min(mes, mesHoje);
  if (!de || de > ate) return { de: null, ate: 0, meses: [] };
  return { de, ate, meses: Array.from({ length: ate - de + 1 }, (_, i) => de + i) };
}

// `membros` são os ativos; `lancamentos` são as linhas do livro-razão (member_id, competencia, status).
// `valores` é o histórico de reajustes do clube; cada mês é contado com o valor que estava em vigor nele.
// O resumo cobre janeiro até o mês pedido, sem contar meses que ainda não chegaram.
// Mês em aberto que já passou = atraso; mês corrente em aberto = a pagar; isento conta como em dia, sem valor.
export function calcularResumo(membros, lancamentos, { ano, mes, hoje = competenciaHoje(), valores = [] } = {}) {
  const statusDe = new Map(lancamentos.map(l => [`${l.member_id}|${l.competencia}`, l.status]));
  const [anoHoje, mesHoje] = hoje.split('-').map(Number);
  const recorte = mesesDoRecorte(ano, mes, hoje);
  const competenciaDe = n => `${ano}-${pad2(n)}`;
  const emVigor = valoresEmVigor(valores);
  const resumo = {
    ano, mes, competencia: competenciaDe(mes), valorPadraoCents: emVigor(competenciaDe(mes)),
    desdeMes: recorte.de, ateMes: recorte.ate,
    membros: 0, emDiaMes: 0, pagaram: [], isentos: [], devem: [],
    arrecadadoAnoCents: 0, arrecadadoMesCents: 0, atrasadoCents: 0, aPagarCents: 0, emAbertoCents: 0,
    mesesAtrasados: 0, mesesConsiderados: recorte.meses.length,
    // O mês pedido já fechou: em aberto nele é atraso, e a imagem do grupo precisa mostrar o mesmo que a legenda conta.
    mesFechado: ano < anoHoje || mes < mesHoje,
  };
  for (const m of membros) {
    if (m.active === false) continue;
    resumo.membros++;
    const fixo = temValorFixo(m);
    const valorDoMes = valorDaMensalidade(m, emVigor, competenciaDe(mes));
    let arrecadado = 0, atrasado = 0, atrasados = 0, aPagar = 0, abertos = 0, primeiro = null, ultimo = null;
    for (const n of recorte.meses) {
      const competencia = competenciaDe(n);
      const valor = valorDaMensalidade(m, emVigor, competencia);
      const status = statusDe.get(`${m.id}|${competencia}`) ?? 'pendente';
      if (status === 'pago') {
        arrecadado += valor;
        if (n === mes) { resumo.emDiaMes++; resumo.arrecadadoMesCents += valor; resumo.pagaram.push({ id: m.id, name: m.name, valorCents: valor, fixo }); }
        continue;
      }
      if (status === 'isento') {
        if (n === mes) { resumo.emDiaMes++; resumo.isentos.push({ id: m.id, name: m.name, valorCents: valorDoMes, fixo }); }
        continue;
      }
      abertos++; primeiro ??= n; ultimo = n;
      if (ano < anoHoje || n < mesHoje) { atrasados++; atrasado += valor; }
      else aPagar += valor;
    }
    resumo.arrecadadoAnoCents += arrecadado;
    if (!abertos) continue;
    resumo.atrasadoCents += atrasado;
    resumo.aPagarCents += aPagar;
    resumo.mesesAtrasados += atrasados;
    resumo.devem.push({ id: m.id, name: m.name, de: primeiro, ate: ultimo, meses: abertos, mesesAtrasados: atrasados, atrasadoCents: atrasado, aPagarCents: aPagar, totalCents: atrasado + aPagar, valorCents: valorDoMes, fixo });
  }
  resumo.emAbertoCents = resumo.atrasadoCents + resumo.aPagarCents;
  resumo.devem.sort((a, b) => b.totalCents - a.totalCents || b.meses - a.meses || a.name.localeCompare(b.name, 'pt-BR'));
  resumo.pagaram.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  return resumo;
}

// Legenda que acompanha a imagem no grupo. `parcial` é o retrato do mês batido antes dele fechar.
export function legendaResumo(resumo, { parcial = false } = {}) {
  const mes = MESES[resumo.mes - 1];
  const nome = mes.charAt(0) + mes.slice(1).toLowerCase();
  const hoje = parcial ? new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date()) : null;
  return [
    '*Carniceiros MC · mensalidades*',
    `Resumo de ${nome} de ${resumo.ano}${hoje ? ` (parcial, batido em ${hoje})` : ''}: ${resumo.emDiaMes} de ${resumo.membros} membros em dia.`,
    `Arrecadado no ano: ${brl(resumo.arrecadadoAnoCents)} · Em aberto: ${brl(resumo.emAbertoCents)}`,
  ].join('\n');
}

// ---- Imagem (PNG gerado à mão: fonte 5x7 própria, sem dependência de canvas) ----
// O traço é engrossado por sangria de pixel (peso): em grade 5x7 não existe pincel mais grosso,
// então cada traço cresce à direita e para baixo, como o Arial Black faz com as hastes.

const GLIFO_BASE = {
  A: ['.###.', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
  B: ['####.', '#...#', '#...#', '####.', '#...#', '#...#', '####.'],
  C: ['.###.', '#...#', '#....', '#....', '#....', '#...#', '.###.'],
  D: ['####.', '#...#', '#...#', '#...#', '#...#', '#...#', '####.'],
  E: ['#####', '#....', '#....', '####.', '#....', '#....', '#####'],
  F: ['#####', '#....', '#....', '####.', '#....', '#....', '#....'],
  G: ['.###.', '#...#', '#....', '#..##', '#...#', '#...#', '.###.'],
  H: ['#...#', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
  I: ['#####', '..#..', '..#..', '..#..', '..#..', '..#..', '#####'],
  J: ['..###', '...#.', '...#.', '...#.', '...#.', '#..#.', '.##..'],
  K: ['#...#', '#..#.', '#.#..', '##...', '#.#..', '#..#.', '#...#'],
  L: ['#....', '#....', '#....', '#....', '#....', '#....', '#####'],
  M: ['#...#', '##.##', '#.#.#', '#.#.#', '#...#', '#...#', '#...#'],
  N: ['#...#', '##..#', '#.#.#', '#..##', '#...#', '#...#', '#...#'],
  O: ['.###.', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
  P: ['####.', '#...#', '#...#', '####.', '#....', '#....', '#....'],
  Q: ['.###.', '#...#', '#...#', '#...#', '#.#.#', '#..#.', '.##.#'],
  R: ['####.', '#...#', '#...#', '####.', '#.#..', '#..#.', '#...#'],
  S: ['.####', '#....', '#....', '.###.', '....#', '....#', '####.'],
  T: ['#####', '..#..', '..#..', '..#..', '..#..', '..#..', '..#..'],
  U: ['#...#', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
  V: ['#...#', '#...#', '#...#', '#...#', '#...#', '.#.#.', '..#..'],
  W: ['#...#', '#...#', '#...#', '#.#.#', '#.#.#', '##.##', '#...#'],
  X: ['#...#', '#...#', '.#.#.', '..#..', '.#.#.', '#...#', '#...#'],
  Y: ['#...#', '#...#', '.#.#.', '..#..', '..#..', '..#..', '..#..'],
  Z: ['#####', '....#', '...#.', '..#..', '.#...', '#....', '#####'],
  0: ['.###.', '#...#', '#..##', '#.#.#', '##..#', '#...#', '.###.'],
  1: ['..#..', '.##..', '..#..', '..#..', '..#..', '..#..', '#####'],
  2: ['.###.', '#...#', '....#', '...#.', '..#..', '.#...', '#####'],
  3: ['#####', '....#', '....#', '.###.', '....#', '....#', '#####'],
  4: ['...#.', '..##.', '.#.#.', '#..#.', '#####', '...#.', '...#.'],
  5: ['#####', '#....', '####.', '....#', '....#', '#...#', '.###.'],
  6: ['..##.', '.#...', '#....', '####.', '#...#', '#...#', '.###.'],
  7: ['#####', '....#', '...#.', '..#..', '.#...', '.#...', '.#...'],
  8: ['.###.', '#...#', '#...#', '.###.', '#...#', '#...#', '.###.'],
  9: ['.###.', '#...#', '#...#', '.####', '....#', '...#.', '.##..'],
  '.': ['.....', '.....', '.....', '.....', '.....', '.##..', '.##..'],
  ',': ['.....', '.....', '.....', '.....', '.##..', '.##..', '.#...'],
  ':': ['.....', '.##..', '.##..', '.....', '.##..', '.##..', '.....'],
  '-': ['.....', '.....', '.....', '#####', '.....', '.....', '.....'],
  '·': ['.....', '.....', '.##..', '.##..', '.....', '.....', '.....'],
  '(': ['..#..', '.#...', '#....', '#....', '#....', '.#...', '..#..'],
  ')': ['..#..', '...#.', '....#', '....#', '....#', '...#.', '..#..'],
  '/': ['....#', '....#', '...#.', '..#..', '.#...', '#....', '#....'],
  '$': ['..#..', '.####', '#.#..', '.###.', '..#.#', '####.', '..#..'],  '%': ['##..#', '##..#', '...#.', '..#..', '.#...', '#..##', '#..##'],
  '×': ['.....', '.....', '#...#', '.#.#.', '..#..', '.#.#.', '#...#'],
  '?': ['.###.', '#...#', '....#', '...#.', '..#..', '.....', '..#..'],
};
// Acentos ficam em duas linhas acima da letra; a cedilha, uma abaixo.
const ACENTOS = {
  agudo: ['..##.', '.##..'], grave: ['.##..', '..##.'], circunflexo: ['..#..', '.###.'], tilde: ['..##.', '#..##'],
};
const ACENTO_DA = {
  'Á': 'agudo', 'É': 'agudo', 'Í': 'agudo', 'Ó': 'agudo', 'Ú': 'agudo',
  'À': 'grave', 'Â': 'circunflexo', 'Ê': 'circunflexo', 'Ô': 'circunflexo', 'Ã': 'tilde', 'Õ': 'tilde',
};
const BASE_DE = { 'Á': 'A', 'É': 'E', 'Í': 'I', 'Ó': 'O', 'Ú': 'U', 'À': 'A', 'Â': 'A', 'Ê': 'E', 'Ô': 'O', 'Ã': 'A', 'Õ': 'O', 'Ç': 'C', '–': '-', '—': '-' };

function montarGlifos() {
  const glifos = {};
  for (const [ch, linhas] of Object.entries(GLIFO_BASE)) {
    const colunas = linhas.join('').length ? Math.max(...linhas.map(l => l.lastIndexOf('#') + 1)) : 0;
    glifos[ch] = { linhas, colunas: Math.max(colunas, 1) };
  }
  for (const ch of Object.keys(ACENTO_DA)) {
    const base = glifos[BASE_DE[ch]];
    glifos[ch] = { linhas: [...ACENTOS[ACENTO_DA[ch]], ...base.linhas], colunas: base.colunas };
  }
  glifos['Ç'] = { linhas: [...glifos.C.linhas, '..##.'], colunas: glifos.C.colunas };
  return glifos;
}
const GLIFOS = montarGlifos();

const corRgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
// Grossura extra do traço (em pixels) na escala dada: o que dá o aspecto "Black" à fonte do PNG.
const peso = escala => Math.max(1, Math.round(escala * 0.5));
function tela(width) {
  const linhas = [];
  const pintar = (x, y, w, h, cor) => {
    const [r, g, b] = corRgb(cor);
    for (let yy = Math.max(0, y); yy < y + h; yy++) {
      while (linhas.length <= yy) linhas.push(new Uint8Array(width * 3));
      const linha = linhas[yy];
      for (let xx = Math.max(0, x); xx < Math.min(width, x + w); xx++) { const i = xx * 3; linha[i] = r; linha[i + 1] = g; linha[i + 2] = b; }
    }
  };
  const normalizar = texto => String(texto).toUpperCase().split('').map(ch => ch === ' ' ? ' ' : (GLIFOS[ch] || GLIFOS[BASE_DE[ch]] ? ch : '?')).join('');
  const glifoDe = ch => GLIFOS[ch] ?? GLIFOS[BASE_DE[ch]];
  return {
    retangulo: pintar,
    // Largura em pixels do texto na escala dada.
    largura(texto, escala) {
      const p = peso(escala);
      let x = 0;
      for (const ch of normalizar(texto)) x += ch === ' ' ? 3 * escala + p : (glifoDe(ch).colunas + 1) * escala + p;
      return Math.max(x - escala, 0);
    },
    altura(texto, escala) {
      return Math.max(1, ...normalizar(texto).split('').map(ch => ch === ' ' ? 7 : glifoDe(ch).linhas.length)) * escala;
    },
    texto(x, y, texto, escala, cor) {
      const p = peso(escala);
      let cx = x;
      for (const ch of normalizar(texto)) {
        if (ch === ' ') { cx += 3 * escala + p; continue; }
        const g = glifoDe(ch);
        g.linhas.forEach((linha, r) => {
          for (let c = 0; c < g.colunas; c++) {
            if (linha[c] !== '#') continue;
            let fim = c + 1;
            while (fim < g.colunas && linha[fim] === '#') fim++;
            // Só a largura do traço cresce: engrossar a altura fecharia os vãos das letras.
            pintar(cx + c * escala, y + r * escala, (fim - c) * escala + p, escala, cor);
            c = fim - 1;
          }
        });
        cx += (g.colunas + 1) * escala + p;
      }
    },
    // Recorta o texto com reticências para caber em `maximo` pixels.
    cortar(texto, maximo, escala) {
      let saida = '';
      for (const ch of String(texto)) {
        if (this.largura(saida + ch + '...', escala) > maximo) return saida.trimEnd() + '...';
        saida += ch;
      }
      return saida;
    },
    bytes() {
      const saida = new Uint8Array(linhas.length * width * 3);
      linhas.forEach((linha, i) => saida.set(linha, i * width * 3));
      return saida;
    },
    alturaAtual: () => linhas.length,
  };
}

function quebrar(texto, maximo, mede) {
  const linhas = [];
  for (const palavra of texto.split(' ')) {
    const ultima = linhas[linhas.length - 1];
    if (ultima !== undefined && mede(`${ultima} ${palavra}`) <= maximo) linhas[linhas.length - 1] = `${ultima} ${palavra}`;
    else linhas.push(palavra);
  }
  return linhas;
}

const LARGURA = 1080, MARGEM = 60;
const COR = { fundo: '#16120d', caixa: '#241e17', contorno: '#3b3229', osso: '#f3e9da', acido: '#93c255', ambar: '#e0a458', sangue: '#e0554a', tan: '#b49a78', apagado: '#9a8d7c' };

// Renderiza o resumo em PNG (1080 px de largura). `geradoEm` só aparece no rodapé.
export async function renderResumoPng(resumo, { geradoEm = new Date() } = {}) {
  const t = tela(LARGURA);
  const inicio = MARGEM, fim = LARGURA - MARGEM, largura = fim - inicio;
  const mes = MESES[resumo.mes - 1], mesCurto = MESES_CURTOS[resumo.mes - 1];
  t.retangulo(0, 0, LARGURA, 8, COR.acido);
  const escrever = (x, y, texto, escala, cor) => { t.texto(x, y, texto, escala, cor); return t.altura(texto, escala); };
  const direita = (x, y, texto, escala, cor) => t.texto(x - t.largura(texto, escala), y, texto, escala, cor);
  const secao = (y, titulo, cor) => {
    const h = escrever(inicio, y, titulo, 3, cor);
    t.retangulo(inicio, y + h + 10, Math.min(t.largura(titulo, 3), largura), 3, cor);
    return h + 37;
  };

  let y = 66;
  y += escrever(inicio, y, 'CARNICEIROS MC', 6, COR.osso) + 16;
  y += escrever(inicio, y, `MENSALIDADES · RESUMO DE ${mes} DE ${resumo.ano}`, 3, COR.acido) + 40;

  const caixaAltura = 150, meia = Math.floor((largura - 24) / 2);
  const caixa = (x, rotulo, valor, cor) => {
    t.retangulo(x, y, meia, caixaAltura, COR.caixa);
    t.retangulo(x, y, 4, caixaAltura, cor);
    escrever(x + 28, y + 26, rotulo, 2, COR.apagado);
    escrever(x + 28, y + 64, valor, 5, cor);
  };
  const aberto = resumo.emAbertoCents === 0 ? COR.osso : resumo.atrasadoCents > 0 ? COR.sangue : COR.ambar;
  caixa(inicio, 'ARRECADADO NO ANO', brl(resumo.arrecadadoAnoCents), COR.acido);
  caixa(inicio + meia + 24, `EM ABERTO (${MESES_CURTOS[(resumo.desdeMes ?? resumo.mes) - 1]} A ${mesCurto})`, brl(resumo.emAbertoCents), aberto);
  y += caixaAltura + 26;
  y += escrever(inicio, y, `${resumo.membros} MEMBROS ATIVOS · ${plural(resumo.emDiaMes, 'EM DIA', 'EM DIA')} EM ${mes} · ${plural(resumo.mesesAtrasados, 'MÊS', 'MESES')} EM ATRASO`, 2, COR.tan) + 44;

  // Nômades (valor fixo no cadastro) ganham bloco próprio: não se misturam com a lista do geral.
  const emDia = [...resumo.pagaram, ...resumo.isentos.map(i => ({ ...i, name: `${i.name} (ISENTO)` }))];
  const diaGeral = emDia.filter(x => !x.fixo), diaFixo = emDia.filter(x => x.fixo);
  const deveGeral = resumo.devem.filter(d => !d.fixo), deveFixo = resumo.devem.filter(d => d.fixo);
  const rotuloFixo = lista => {
    const valores = [...new Set(lista.map(x => x.valorCents))];
    return valores.length === 1 ? ` · ${brl(valores[0])}` : '';
  };
  const blocoNomes = (y, titulo, lista, cor) => {
    y += secao(y, titulo, cor);
    if (!lista.length) return y + escrever(inicio, y, 'NINGUÉM ATÉ AGORA.', 3, COR.apagado) + 12;
    for (const linha of quebrar(lista.map(x => x.name).join(' · '), largura, s => t.largura(s, 3))) y += escrever(inicio, y, linha, 3, COR.osso) + 12;
    return y;
  };
  const blocoDividas = (y, titulo, lista, cor) => {
    y += secao(y, titulo, cor);
    if (!lista.length) return y + escrever(inicio, y, 'NENHUM MEMBRO EM DÉBITO.', 3, COR.apagado) + 12;
    for (const d of lista) {
      const periodo = d.ate > d.de ? `${MESES_CURTOS[d.de - 1]}-${MESES_CURTOS[d.ate - 1]}` : MESES_CURTOS[d.ate - 1];
      const divida = `${periodo} · ${plural(d.meses, 'MÊS', 'MESES')} · ${brl(d.totalCents)}`;
      const corLinha = d.mesesAtrasados > 0 ? COR.sangue : COR.ambar;
      const larguraDivida = t.largura(divida, 3);
      t.retangulo(inicio, y + 8, 8, 8, corLinha);
      escrever(inicio + 24, y, t.cortar(d.name, largura - 24 - larguraDivida - 24, 3), 3, COR.osso);
      direita(fim, y, divida, 3, corLinha);
      y += 21 + 14;
    }
    return y;
  };

  y = blocoNomes(y, `PAGARAM EM ${mes} (${diaGeral.length})`, diaGeral, COR.acido);
  y += diaFixo.length ? 22 : 34;
  if (diaFixo.length) {
    y = blocoNomes(y, `NÔMADES EM DIA (${diaFixo.length})${rotuloFixo(diaFixo)}`, diaFixo, COR.tan);
    y += 34;
  }
  y = blocoDividas(y, `QUEM DEVE (${deveGeral.length})`, deveGeral, COR.ambar);
  y += 22;
  if (deveFixo.length) {
    y = blocoDividas(y, `NÔMADES EM ABERTO (${deveFixo.length})${rotuloFixo(deveFixo)}`, deveFixo, COR.tan);
    y += 22;
  }
  t.retangulo(inicio, y, largura, 2, COR.contorno);
  y += 22;
  const fuso = { timeZone: 'America/Sao_Paulo' };
  const dia = new Intl.DateTimeFormat('pt-BR', { ...fuso, day: '2-digit', month: '2-digit', year: 'numeric' }).format(geradoEm);
  const hora = new Intl.DateTimeFormat('en-GB', { ...fuso, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(geradoEm);
  y += escrever(inicio, y, `GERADO PELA CENTRAL DO CLUBE EM ${dia} ÀS ${hora}`, 2, COR.apagado);
  const altura = Math.max(y + MARGEM, t.alturaAtual() + MARGEM);
  // O fundo entra por baixo: pinta o papel inteiro e sobrepõe só os pixels realmente desenhados.
  const [fr, fg, fb] = corRgb(COR.fundo);
  const pixels = t.bytes();
  const bruto = new Uint8Array(altura * (LARGURA * 3 + 1));
  for (let r = 0; r < altura; r++) {
    const base = r * (LARGURA * 3 + 1) + 1;
    for (let x = 0; x < LARGURA; x++) { const i = base + x * 3; bruto[i] = fr; bruto[i + 1] = fg; bruto[i + 2] = fb; }
    if (r < t.alturaAtual()) for (let x = 0; x < LARGURA; x++) { const i = base + x * 3, o = r * LARGURA * 3 + x * 3; if (pixels[o] || pixels[o + 1] || pixels[o + 2]) { bruto[i] = pixels[o]; bruto[i + 1] = pixels[o + 1]; bruto[i + 2] = pixels[o + 2]; } }
  }
  return png(LARGURA, altura, bruto);
}

const CRC32 = (() => {
  const tabela = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; tabela[n] = c >>> 0; }
  return tabela;
})();
const u32 = n => Uint8Array.from([n >>> 24 & 255, n >>> 16 & 255, n >>> 8 & 255, n & 255]);
function juntar(...partes) {
  const saida = new Uint8Array(partes.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of partes) { saida.set(p, at); at += p.length; }
  return saida;
}
function trecho(tipo, dados) {
  const tipoBytes = Uint8Array.from([...tipo].map(c => c.charCodeAt(0)));
  let crc = 0xFFFFFFFF;
  for (const b of juntar(tipoBytes, dados)) crc = CRC32[(crc ^ b) & 255] ^ (crc >>> 8);
  return juntar(u32(dados.length), tipoBytes, dados, u32((crc ^ 0xFFFFFFFF) >>> 0));
}

// Linhas com filtro 0 + deflate cru (zlib com cabeçalho e Adler-32 próprios: igual em qualquer runtime).
async function png(width, height, bruto) {
  const fluxo = new Blob([bruto]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  let adlerA = 1, adlerB = 0;
  for (let i = 0; i < bruto.length; i++) { adlerA = (adlerA + bruto[i]) % 65521; adlerB = (adlerB + adlerA) % 65521; }
  const dados = await new Response(fluxo).arrayBuffer();
  return juntar(
    Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10]),
    trecho('IHDR', juntar(u32(width), u32(height), Uint8Array.from([8, 2, 0, 0, 0]))),
    trecho('IDAT', juntar(Uint8Array.from([0x78, 0x9c]), new Uint8Array(dados), u32(((adlerB << 16) | adlerA) >>> 0))),
    trecho('IEND', new Uint8Array(0)),
  );
}
