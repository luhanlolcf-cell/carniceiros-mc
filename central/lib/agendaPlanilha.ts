import { parseDateStr, toDateStr } from '@/lib/format';
import {
  ALTURA_CABECALHO, COR, DIAS_CURTOS, MESES_CURTOS, cabecalhoClube, canvasDoClube,
  carregarBrasaoEFontes, emitidoEm, fimDaArea, inicioDaArea, paraJpeg, pilula, plural, rodapeClube, truncar,
} from '@/lib/imagemComum';

// A janela de compromissos que o grupo AGENDA 2027 recebe: os próximos eventos do clube desenhados no
// mesmo modelo da planilha de mensalidades (cabecalhoClube + linhas zebradas + rodapé do clube).

export type ItemAgenda = {
  id: string; title: string; kind: string; location: string | null;
  meetup_location: string | null; meetup_time: string | null;
  event_date: string; start_time: string | null; end_time: string | null; fixado?: boolean | null;
};
export type JanelaAgenda = { eventos: ItemAgenda[]; confirmados: Record<string, string[]>; desde: string | null; ate: string | null };

// Espelho em hexadecimal do KIND_HUE da tela: a faixa da linha e a pílula usam a mesma cor do tipo de evento.
const KIND_COR: Record<string, string> = {
  Festa: COR.magenta, Passeio: COR.acido, 'Reunião': COR.aco, 'Evento externo': COR.ambar, 'Open House': COR.sangue, Outro: COR.teal,
};
const corDoTipo = (kind: string) => KIND_COR[kind] ?? COR.tan;

const hora = (v: string | null) => (v ? String(v).slice(0, 5) : '');
const diasAte = (data: string) => Math.round((parseDateStr(data).getTime() - parseDateStr(toDateStr(new Date())).getTime()) / 86_400_000);
const esperaDe = (d: number) => (d <= 0 ? 'HOJE' : d === 1 ? 'amanhã' : `${d} dias`);
const dataLonga = (data: string) => {
  const d = parseDateStr(data);
  return `${DIAS_CURTOS[d.getDay()]} ${String(d.getDate()).padStart(2, '0')}/${MESES_CURTOS[d.getMonth()].toLowerCase()}`;
};
const horaCurta = (data: string) => {
  const d = parseDateStr(data);
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;
};

export async function gerarAgendaJpeg(janela: JanelaAgenda): Promise<{ blob: Blob; nome: string }> {
  const brasao = await carregarBrasaoEFontes();
  const inicio = inicioDaArea, fim = fimDaArea, largura = fim - inicio;
  const eventos = janela.eventos;
  const LINHA = eventos.length > 6 ? 84 : 92;
  const alturaTotal = ALTURA_CABECALHO + eventos.length * LINHA + 64;
  const { canvas, ctx } = canvasDoClube(alturaTotal);

  const fixados = eventos.filter(e => e.fixado === true).length;
  const sublinha = `${dataLonga(eventos[0].event_date)} a ${dataLonga(eventos[eventos.length - 1].event_date)}`
    + `${fixados ? ` · ${plural(fixados, 'data', 'datas')} fixada${fixados > 1 ? 's' : ''}` : ''}`
    + ` · Emitido em ${emitidoEm()}`;
  const primeiro = eventos[0];
  const espera = diasAte(primeiro.event_date);
  const kpis = [
    { rotulo: 'PRÓXIMO', valor: horaCurta(primeiro.event_date), cor: espera <= 0 ? COR.acido : COR.osso },
    { rotulo: 'FALTAM', valor: esperaDe(espera), cor: espera <= 0 ? COR.sangue : espera === 1 ? COR.ambar : COR.tan },
    { rotulo: 'CONFIRMAM', valor: String((janela.confirmados[primeiro.id] ?? []).length), cor: COR.acido },
  ];
  cabecalhoClube(ctx, {
    brasao, titulo: 'CARNICEIROS MOTO CLUBE',
    linha: `AGENDA · PRÓXIMOS ${eventos.length} COMPROMISSOS`,
    sublinha, kpis,
  });

  const textoX = inicio + 150, colDir = fim - 150;
  let y = ALTURA_CABECALHO;
  eventos.forEach((e, i) => {
    const cor = corDoTipo(e.kind);
    if (i % 2 === 0) {
      ctx.fillStyle = 'rgba(255,255,255,0.03)';
      ctx.fillRect(inicio, y, largura, LINHA);
    }
    ctx.fillStyle = cor;
    ctx.fillRect(inicio, y, 3, LINHA);

    const d = parseDateStr(e.event_date);
    ctx.textAlign = 'center';
    ctx.font = '400 38px "Bebas Neue", sans-serif';
    ctx.fillStyle = COR.osso;
    ctx.fillText(String(d.getDate()).padStart(2, '0'), inicio + 62, y + 44);
    ctx.font = '700 11px Barlow, sans-serif';
    ctx.fillStyle = COR.tan;
    ctx.fillText(`${DIAS_CURTOS[d.getDay()]} · ${MESES_CURTOS[d.getMonth()]}`, inicio + 62, y + 64);
    ctx.textAlign = 'left';

    ctx.font = '600 19px Barlow, sans-serif';
    ctx.fillStyle = COR.osso;
    const titulo = truncar(ctx, e.title, colDir - textoX - 24 - (e.fixado === true ? 78 : 0));
    ctx.fillText(titulo, textoX, y + 38);
    let proximo = textoX + ctx.measureText(titulo).width + 10;
    if (e.fixado === true) proximo += pilula(ctx, proximo, y + 22, 'FIXADOS', COR.ambar) + 6;
    pilula(ctx, proximo, y + 22, e.kind.toUpperCase(), cor);

    ctx.font = '400 13px Barlow, sans-serif';
    ctx.fillStyle = COR.tan;
    const when = [hora(e.start_time) ? `${hora(e.start_time)}${e.end_time ? ` às ${hora(e.end_time)}` : ''}` : '', e.location]
      .filter(Boolean).join('  ·  ');
    ctx.fillText(truncar(ctx, when || 'sem horário informado', colDir - textoX - 16), textoX, y + 58);
    const encontro = [hora(e.meetup_time), e.meetup_location].filter(Boolean).join(' · ');
    if (encontro) {
      ctx.font = '700 12px Barlow, sans-serif';
      ctx.fillStyle = COR.ambar;
      ctx.fillText(truncar(ctx, `ENCONTRO ${encontro}`, colDir - textoX - 16), textoX, y + 76);
    }

    const confirmados = (janela.confirmados[e.id] ?? []).length;
    ctx.textAlign = 'right';
    ctx.font = '700 10px Barlow, sans-serif';
    ctx.fillStyle = COR.tan;
    ctx.fillText('CONFIRMADOS', fim - 16, y + 34);
    ctx.font = '400 30px "Bebas Neue", sans-serif';
    ctx.fillStyle = confirmados ? COR.acido : COR.apagado;
    ctx.fillText(String(confirmados), fim - 16, y + 66);
    ctx.textAlign = 'left';

    ctx.fillStyle = COR.filete;
    ctx.fillRect(inicio, y + LINHA - 1, largura, 1);
    y += LINHA;
  });

  rodapeClube(ctx, y + 24, 'Atualiza sozinha quando um compromisso passa.', 'grupo AGENDA 2027 · central do clube');
  return paraJpeg(canvas, `agenda-${janela.desde}.jpg`);
}
