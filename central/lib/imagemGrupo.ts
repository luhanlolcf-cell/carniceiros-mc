import { backendUrl, fetchBlob, RequestError, requestBackend } from '@/api';
import { gerarMensalidadeJpeg } from '@/lib/mensalidadePlanilha';
import type { LinhaMensalidade, ResumoMensalidade as QuadroGrupo } from '@/lib/mensalidadePdf';
import type { Member, Mensalidade, MensalidadeStatus, ResumoMensalidade as ResumoAnual } from '@/types';

// A imagem do grupo é desenhada no navegador (brasão, Bebas/Barlow, valores do ano): o servidor só tem a
// fonte bitmap de 5×7. As situações vêm do resumo do servidor para a tabela bater com a legenda escrita em cima.
export function linhasDoGrupo(dados: ResumoAnual, members: Member[], mensalidades: Mensalidade[]): LinhaMensalidade[] {
  const pagos = new Set(dados.pagaram.map(p => p.id));
  const isentos = new Set(dados.isentos.map(i => i.id));
  const observacoes = new Map(mensalidades.filter(r => r.competencia === dados.competencia).map(r => [r.member_id, r.observacao ?? null]));
  return members.filter(m => m.active)
    .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
    .map(m => ({
      member: m,
      status: pagos.has(m.id) ? 'pago' : isentos.has(m.id) ? 'isento' : dados.mesFechado && dados.mesesConsiderados ? 'atrasado' : 'pendente',
      observacao: observacoes.get(m.id) ?? null,
    }));
}

export function quadroDoGrupo(dados: ResumoAnual, linhas: LinhaMensalidade[]): QuadroGrupo {
  const contagem = { pago: 0, pendente: 0, atrasado: 0, isento: 0 } as Record<MensalidadeStatus, number>;
  for (const l of linhas) contagem[l.status]++;
  const emDia = dados.pagaram.length + dados.isentos.length;
  return {
    competencia: dados.competencia, total: linhas.length, emDia,
    percentual: linhas.length ? Math.round((emDia / linhas.length) * 100) : 0, contagem, recorte: null,
  };
}

// Sem canvas (ou sem as fontes), volta ao PNG que o próprio servidor desenha: o mês não fura por causa de visual.
export async function imagemDoGrupo(dados: ResumoAnual, linhas: LinhaMensalidade[]): Promise<{ blob: Blob; nome: string }> {
  const [ano, mes] = dados.competencia.split('-');
  try {
    const arquivo = await gerarMensalidadeJpeg(quadroDoGrupo(dados, linhas), linhas, dados.valorPadraoCents, dados);
    return { blob: arquivo.blob, nome: arquivo.nome };
  } catch {
    const blob = await fetchBlob(backendUrl(`/api/mensalidade/resumo.png?ano=${ano}&mes=${mes}`));
    return { blob, nome: `mensalidades-${dados.competencia}.png` };
  }
}

export type MotivoEnvioGrupo = 'auto' | 'reuniao';
export type ResultadoEnvioGrupo = 'enviado' | 'ja_enviado' | 'em_curso' | 'falhou';

// Envio automático (o resumo do dia 1 e o retrato do fim da Ordinária): a mesma imagem do botão manual,
// subida crua no corpo. Quem não assume a tarefa em 10 minutos deixa o PNG do servidor cobrir o mês.
export async function enviarImagemGrupo(
  competencia: string, motivo: MotivoEnvioGrupo, members: Member[], mensalidades: Mensalidade[],
): Promise<ResultadoEnvioGrupo> {
  try {
    const [ano, mes] = competencia.split('-');
    const dados: ResumoAnual = await requestBackend(`/api/mensalidade/resumo?ano=${ano}&mes=${mes}`);
    const arquivo = await imagemDoGrupo(dados, linhasDoGrupo(dados, members, mensalidades));
    await requestBackend(`/api/mensalidade/resumo/enviar?${new URLSearchParams({ competencia, motivo })}`, {
      method: 'POST', headers: { 'content-type': arquivo.blob.type || 'image/jpeg' }, body: arquivo.blob,
      signal: AbortSignal.timeout(60_000),
    });
    return 'enviado';
  } catch (e) {
    if (e instanceof RequestError && e.code === 'resumo_ja_enviado') return 'ja_enviado';
    if (e instanceof RequestError && e.code === 'resumo_enviando') return 'em_curso';
    return 'falhou';
  }
}
