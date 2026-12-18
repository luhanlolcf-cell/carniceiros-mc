// O modelo de designer do clube, numa fonte só: paleta, tipos, brasão e as medidas do cabeçalho/rodapé que
// toda imagem enviada ao grupo usa (mensalidades, agenda). É por isso que as telas do WhatsApp têm a mesma
// cara — quem mexe aqui mexe em todas as imagens de uma vez.

export const COR = {
  asfalto: '#14100b', couro: '#221913', filete: '#3b3229', osso: '#f3e9da', tan: '#b49a78',
  apagado: '#9a8d7c', acido: '#93c255', ambar: '#e0a458', sangue: '#e0554a', aco: '#4aa3e0',
  magenta: '#d65db1', violeta: '#9b6dd6', teal: '#3fb8a0',
};
export const MESES_CURTOS = ['JAN', 'FEV', 'MAR', 'ABR', 'MAI', 'JUN', 'JUL', 'AGO', 'SET', 'OUT', 'NOV', 'DEZ'];
export const DIAS_CURTOS = ['DOM', 'SEG', 'TER', 'QUA', 'QUI', 'SEX', 'SÁB'];
export const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;
export const BRASAO = '/emblem-192.png';

export const LARGURA = 1200, MARGEM = 48;
export const inicioDaArea = MARGEM, fimDaArea = LARGURA - MARGEM;

export function truncar(ctx: CanvasRenderingContext2D, texto: string, maximo: number) {
  if (ctx.measureText(texto).width <= maximo) return texto;
  let corte = texto;
  while (corte.length > 1 && ctx.measureText(`${corte}…`).width > maximo) corte = corte.slice(0, -1);
  return `${corte.trimEnd()}…`;
}

export function hexComAlfa(hex: string, alfa: number) {
  return `rgba(${parseInt(hex.slice(1, 3), 16)},${parseInt(hex.slice(3, 5), 16)},${parseInt(hex.slice(5, 7), 16)},${alfa})`;
}

export function brlValor(cents: number) {
  const [int, dec] = (cents / 100).toFixed(2).split('.');
  return `R$ ${int.replace(/\B(?=(\d{3})+(?!\d))/g, '.')},${dec}`;
}

export function emitidoEm(): string {
  const fuso = { timeZone: 'America/Sao_Paulo' as const };
  const agora = new Date();
  const dia = new Intl.DateTimeFormat('pt-BR', { ...fuso, day: '2-digit', month: '2-digit', year: 'numeric' }).format(agora);
  const hora = new Intl.DateTimeFormat('en-GB', { ...fuso, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(agora);
  return `${dia} às ${hora}`;
}

// O canvas só fica certo depois das fontes do clube estarem de pé; o brasão entra junto para o chamador desenhar.
export async function carregarBrasaoEFontes(): Promise<HTMLImageElement> {
  const [brasao] = await Promise.all([
    (async () => { const img = new Image(); img.src = BRASAO; await img.decode(); return img; })(),
    document.fonts.load('400 16px Barlow'), document.fonts.load('600 16px Barlow'),
    document.fonts.load('700 16px Barlow'), document.fonts.load('400 48px "Bebas Neue"'),
  ]);
  return brasao;
}

export type KpiCabecalho = { rotulo: string; valor: string; cor: string };

export const KPI_LARGURA = 190, KPI_ALTURA = 72;
export const ALTURA_CABECALHO = 196;

// Brasão + título + linha âmbar + sublinha + três KPIs + filete em degradê. `linha` e `sublinha` são o que
// muda de uma imagem para a outra; nada aqui precisa ser reimplementado por quem cria uma imagem nova.
export function cabecalhoClube(
  ctx: CanvasRenderingContext2D,
  opts: { brasao: HTMLImageElement; titulo: string; linha: string; sublinha: string; kpis: KpiCabecalho[] },
) {
  const inicio = inicioDaArea, fim = fimDaArea;
  const brasaoTam = 96;
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(inicio, 40, brasaoTam, brasaoTam, 10);
  ctx.clip();
  ctx.drawImage(opts.brasao, inicio, 40, brasaoTam, brasaoTam);
  ctx.restore();
  const textoX = inicio + brasaoTam + 24;
  const kpiInicio = fim - 3 * (KPI_LARGURA + 12);
  let tituloTam = 52;
  ctx.font = `400 ${tituloTam}px "Bebas Neue", "Barlow Condensed", Barlow, sans-serif`;
  while (tituloTam > 30 && textoX + ctx.measureText(opts.titulo).width > kpiInicio - 24) {
    tituloTam -= 2;
    ctx.font = `400 ${tituloTam}px "Bebas Neue", "Barlow Condensed", Barlow, sans-serif`;
  }
  ctx.fillStyle = COR.osso;
  ctx.fillText(opts.titulo, textoX, 92);
  ctx.fillStyle = COR.ambar;
  ctx.font = '700 20px Barlow, sans-serif';
  ctx.fillText(opts.linha, textoX, 124);
  ctx.font = '400 14px Barlow, sans-serif';
  ctx.fillStyle = COR.apagado;
  ctx.fillText(truncar(ctx, opts.sublinha, fim - textoX - 8), textoX, 148);

  opts.kpis.forEach((k, i) => {
    const x = kpiInicio + i * (KPI_LARGURA + 12);
    ctx.fillStyle = COR.couro;
    ctx.fillRect(x, 52, KPI_LARGURA, KPI_ALTURA);
    ctx.fillStyle = k.cor;
    ctx.fillRect(x, 52, 3, KPI_ALTURA);
    ctx.font = '700 11px Barlow, sans-serif';
    ctx.fillStyle = COR.tan;
    ctx.fillText(truncar(ctx, k.rotulo, KPI_LARGURA - 32), x + 16, 74);
    let valorTam = 34;
    ctx.font = `400 ${valorTam}px "Bebas Neue", sans-serif`;
    while (valorTam > 18 && ctx.measureText(k.valor).width > KPI_LARGURA - 32) {
      valorTam -= 2;
      ctx.font = `400 ${valorTam}px "Bebas Neue", sans-serif`;
    }
    ctx.fillStyle = k.cor;
    ctx.fillText(k.valor, x + 16, 100 + valorTam / 3);
  });

  const faixa = ctx.createLinearGradient(inicio, 0, fim, 0);
  faixa.addColorStop(0, COR.sangue);
  faixa.addColorStop(1, COR.ambar);
  ctx.fillStyle = faixa;
  ctx.fillRect(inicio, 160, fim - inicio, 3);
}

// Linha separadora + o par de notas miúdas embaixo: a mesma assinatura de rodapé em todas as imagens.
export function rodapeClube(ctx: CanvasRenderingContext2D, y: number, esq: string, dir: string): number {
  const inicio = inicioDaArea, fim = fimDaArea;
  ctx.fillStyle = COR.filete;
  ctx.fillRect(inicio, y, fim - inicio, 1);
  const base = y + 28;
  ctx.font = '400 12px Barlow, sans-serif';
  ctx.fillStyle = COR.apagado;
  ctx.textAlign = 'left';
  ctx.fillText(esq, inicio, base);
  ctx.textAlign = 'right';
  ctx.fillText(dir, fim, base);
  ctx.textAlign = 'left';
  return base;
}

// Pílula de rótulo (NÔMADE, FIXADOS, tipo de evento, situação): fundo na cor diluída, texto na cor cheia.
// `folga` é a sobra horizontal total; a legenda fica centralizada com metade dela de cada lado.
export function pilula(ctx: CanvasRenderingContext2D, x: number, topo: number, rotulo: string, cor: string, tamFonte = 10, folga = 16) {
  ctx.font = `700 ${tamFonte}px Barlow, sans-serif`;
  const largura = ctx.measureText(rotulo).width + folga;
  ctx.fillStyle = hexComAlfa(cor, 0.16);
  ctx.beginPath();
  ctx.roundRect(x, topo, largura, 22, 6);
  ctx.fill();
  ctx.fillStyle = cor;
  ctx.fillText(rotulo, x + folga / 2, topo + 15);
  return largura;
}

export function canvasDoClube(alturaTotal: number, escala = 2) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(LARGURA * escala);
  canvas.height = Math.round(alturaTotal * escala);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('canvas');
  ctx.scale(escala, escala);
  ctx.fillStyle = COR.asfalto;
  ctx.fillRect(0, 0, LARGURA, alturaTotal);
  return { canvas, ctx };
}

export async function paraJpeg(canvas: HTMLCanvasElement, nome: string) {
  const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(b => (b ? resolve(b) : reject(new Error('jpeg'))), 'image/jpeg', 0.92));
  return { blob, nome };
}
