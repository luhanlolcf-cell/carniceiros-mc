import { requestBackend, RequestError } from '@/api';
import { gerarAgendaJpeg, type JanelaAgenda } from '@/lib/agendaPlanilha';

// A janela de compromissos do grupo AGENDA 2027: o servidor diz quais são os próximos, o app desenha no
// modelo do clube e sobe o JPEG cru. `botao` é o reenvio manual, `auto` só existe quando o tick marcou tarefa.
export type MotivoEnvioAgenda = 'botao' | 'auto';
export type ResultadoEnvioAgenda = 'enviado' | 'sem_eventos' | 'sem_tarefa' | 'em_curso' | 'falhou';

export async function enviarImagemAgenda(motivo: MotivoEnvioAgenda): Promise<ResultadoEnvioAgenda> {
  try {
    const janela: JanelaAgenda = await requestBackend('/api/whatsapp/agenda');
    if (!janela.eventos.length) return 'sem_eventos';
    const arquivo = await gerarAgendaJpeg(janela);
    await requestBackend(`/api/whatsapp/agenda/imagem?${new URLSearchParams({ motivo })}`, {
      method: 'POST', headers: { 'content-type': arquivo.blob.type || 'image/jpeg' }, body: arquivo.blob,
      signal: AbortSignal.timeout(60_000),
    });
    return 'enviado';
  } catch (e) {
    if (e instanceof RequestError && e.code === 'agenda_sem_tarefa') return 'sem_tarefa';
    if (e instanceof RequestError && e.code === 'agenda_enviando') return 'em_curso';
    return 'falhou';
  }
}
