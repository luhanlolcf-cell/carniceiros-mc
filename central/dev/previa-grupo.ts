import { imagemDoGrupo, linhasDoGrupo } from '@/lib/imagemGrupo';
import type { Member, Mensalidade, MensalidadeStatus, ResumoMensalidade } from '@/types';

// Prévia do JPEG que vai ao grupo: mesmo caminho do botão e dos envios automáticos (o módulo compartilhado
// `lib/imagemGrupo`), com dados de mentira. Abre em /dev/previa-grupo.html no navegador local, sem login.

const nomes = [
  ['Arol', 'LOWRIDER', 'DIRETORIA', 'PRESIDENTE'], ['Edson', 'Cobrador', 'DIRETORIA', 'FINANCEIRO'],
  ['Marcelo', 'Locomotiva', 'DIRETORIA', 'SECRETARIO'], ['Ricardo', 'Piolho', 'CONSELHO', 'CHAMADA'],
  ['Anderson', 'Tartaruga', 'GERAL', null], ['Bruno', 'Geladeira', 'GERAL', null],
  ['Carlos', 'Kaostrão', 'GERAL', null], ['Diego', 'Pit Bull', 'GERAL', null],
  ['Eduardo', 'Caramelo', 'GERAL', null], ['Fábio', 'Gordo', 'GERAL', null],
  ['Gustavo', 'Bode', 'GERAL', null], ['Heitor', 'Chiclete', 'GERAL', null],
  ['Igor', 'Torradeira', 'GERAL', null], ['Jonas', 'Sarnento', 'GERAL', null],
  ['Kleber', 'Barata', 'GERAL', null], ['Lucas', 'Carneiro', 'GERAL', null],
  ['Marcos', 'Jacaré', 'GERAL', null], ['Nelson', 'Coruja', 'GERAL', null],
  ['Otávio', 'Rinoceronte', 'GERAL', null], ['Paulo', 'Formiga', 'GERAL', null],
] as const;

const membros: Member[] = nomes.map(([name, nickname, cargo, funcao], i) => ({
  id: `m${i + 1}`, name, nickname, cargo, funcao: funcao as Member['funcao'], patch: 'FULL PATCH',
  phone: null, email: null, active: true, mensalidade_cents: i === 3 || i === 11 ? 4500 : null,
}));

const valor = (m: Member) => Number(m.mensalidade_cents ?? 9000);
const statusDe = (i: number): MensalidadeStatus => (i < 12 ? 'pago' : i === 13 ? 'isento' : 'pendente');
const observacaoDe = (i: number) => (i === 14 ? 'Avisou que paga dia 20' : i === 16 ? 'Sem Pix' : i === 18 ? 'Ausente na reunião' : null);

// O servidor manda quem pagou e quem é isento; as observações vêm do livro-razão.
const lancamentos: Mensalidade[] = membros.map((m, i) => ({
  id: `l${i}`, member_id: m.id, competencia: '2026-12', status: statusDe(i), observacao: observacaoDe(i),
}));

const devem = [
  { id: 'm18', name: 'Nelson', de: 9, ate: 12, meses: 4, mesesAtrasados: 3, atrasadoCents: 27000, aPagarCents: 9000, totalCents: 36000, valorCents: 9000, fixo: false },
  { id: 'm5', name: 'Anderson', de: 11, ate: 12, meses: 2, mesesAtrasados: 1, atrasadoCents: 9000, aPagarCents: 9000, totalCents: 18000, valorCents: 9000, fixo: false },
  { id: 'm4', name: 'Ricardo', de: 12, ate: 12, meses: 1, mesesAtrasados: 0, atrasadoCents: 0, aPagarCents: 4500, totalCents: 4500, valorCents: 4500, fixo: true },
  { id: 'm7', name: 'Carlos', de: 12, ate: 12, meses: 1, mesesAtrasados: 0, atrasadoCents: 0, aPagarCents: 9000, totalCents: 9000, valorCents: 9000, fixo: false },
];

const anual: ResumoMensalidade = {
  ano: 2026, mes: 12, competencia: '2026-12', valorPadraoCents: 9000, membros: membros.length, emDiaMes: 13,
  pagaram: membros.filter((_, i) => statusDe(i) === 'pago').map(m => ({ id: m.id, name: m.name, valorCents: valor(m), fixo: Number(m.mensalidade_cents) > 0 })),
  isentos: [membros[13]].map(m => ({ id: m.id, name: m.name, valorCents: valor(m), fixo: false })),
  devem,
  arrecadadoAnoCents: 1984500, arrecadadoMesCents: 112500, atrasadoCents: 36000 + 9000, aPagarCents: 4500 + 9000 + 27000 + 9000,
  emAbertoCents: 67500, mesesAtrasados: 4, mesesConsiderados: 12, desdeMes: 1, ateMes: 12, enviado: null, mesFechado: false,
};

const saida = document.getElementById('saida') as HTMLPreElement;
const alvo = document.getElementById('alvo') as HTMLDivElement;

void (async () => {
  try {
    const arquivo = await imagemDoGrupo(anual, linhasDoGrupo(anual, membros, lancamentos));
    const url = URL.createObjectURL(arquivo.blob);
    (window as unknown as { __previa: unknown }).__previa = { nome: arquivo.nome, bytes: arquivo.blob.size, type: arquivo.blob.type, url };
    alvo.replaceChildren(Object.assign(document.createElement('img'), { src: url, style: 'width:1200px;display:block' }));
    const bitmap = await createImageBitmap(arquivo.blob);
    saida.textContent = JSON.stringify({ nome: arquivo.nome, bytes: arquivo.blob.size, tipo: arquivo.blob.type, largura: bitmap.width, altura: bitmap.height }, null, 2);
  } catch (e) {
    saida.textContent = `ERRO: ${String(e)}`;
    (window as unknown as { __previa: unknown }).__previa = { erro: String(e) };
  }
})();
