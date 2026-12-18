import { gerarAgendaJpeg, type JanelaAgenda } from '@/lib/agendaPlanilha';
import { toDateStr } from '@/lib/format';

// Prévia da imagem que vai ao grupo AGENDA 2027: os mesmos dados que GET /api/whatsapp/agenda devolve,
// com datas relativas a hoje para o bloco "faltam" continuar fazendo sentido em qualquer dia. Abre em
// /dev/previa-agenda.html no navegador local, sem login.

const emDias = (n: number) => toDateStr(new Date(Date.now() + n * 86_400_000));

const janela: JanelaAgenda = {
  desde: emDias(0), ate: emDias(21),
  eventos: [
    { id: 'e1', title: 'Churrasco de fim de ano', kind: 'Festa', location: 'Sede do Clube — Galpão principal', meetup_location: 'Posto da BR-116', meetup_time: '18:30', event_date: emDias(0), start_time: '19:00', end_time: '23:30', fixado: true },
    { id: 'e2', title: 'Reunião Ordinária', kind: 'Reunião', location: 'Sede do Clube', meetup_location: null, meetup_time: null, event_date: emDias(3), start_time: '20:00', end_time: '22:10', fixado: true },
    { id: 'e3', title: 'Rolê da serra com pernoite e moto no caminhão de apoio', kind: 'Passeio', location: 'Praia de Santa Catarina', meetup_location: 'Posto da Avenida', meetup_time: '07:30', event_date: emDias(9), start_time: '08:00', end_time: '18:00', fixado: false },
    { id: 'e4', title: 'Open House de janeiro', kind: 'Open House', location: null, meetup_location: null, meetup_time: null, event_date: emDias(21), start_time: null, end_time: null, fixado: false },
  ],
  confirmados: {
    e1: ['Arol', 'Edson', 'Marcelo', 'Ricardo', 'Anderson', 'Bruno', 'Carlos', 'Diego'],
    e2: Array.from({ length: 12 }, (_, i) => `membro ${i + 1}`),
    e3: ['Fábio', 'Gustavo', 'Heitor'],
    e4: [],
  },
};

const saida = document.getElementById('saida') as HTMLPreElement;
const alvo = document.getElementById('alvo') as HTMLDivElement;

void (async () => {
  try {
    const arquivo = await gerarAgendaJpeg(janela);
    const url = URL.createObjectURL(arquivo.blob);
    (window as unknown as { __previa: unknown }).__previa = { nome: arquivo.nome, bytes: arquivo.blob.size, type: arquivo.blob.type, url };
    alvo.replaceChildren(Object.assign(document.createElement('img'), { src: url, style: 'width:1200px;display:block' }));
    const bitmap = await createImageBitmap(arquivo.blob);
    saida.textContent = JSON.stringify({ nome: arquivo.nome, bytes: arquivo.blob.size, tipo: arquivo.blob.type, largura: bitmap.width, altura: bitmap.height });
  } catch (e) {
    saida.textContent = `ERRO: ${String(e)}`;
    (window as unknown as { __previa: unknown }).__previa = { erro: String(e) };
  }
})();
