// Catálogo do estoque: photo em public/estoque/<slug>.webp, escrita padrão do nome e grupo de cada produto.
// O produto é reconhecido pelos termos (sem acento, minúsculos) que o nome cadastrado precisa conter todos.
export type GrupoEstoque = 'Cervejas' | 'Destilados' | 'Vinhos e aperitivos' | 'Bebidas sem álcool' | 'Consumo e limpeza' | 'Gêneros' | 'Outros';

type Ficha = { slug: string; nome: string; grupo: GrupoEstoque; termos: string[] };

const FICHAS: Ficha[] = [
  { slug: 'heineken-zero-long-neck', nome: 'Heineken 0.0 – Long neck', grupo: 'Cervejas', termos: ['heineken', 'zero'] },
  { slug: 'heineken-long-neck', nome: 'Heineken – Long neck', grupo: 'Cervejas', termos: ['heineken'] },
  { slug: 'stella-sem-gluten', nome: 'Stella Artois – Sem glúten', grupo: 'Cervejas', termos: ['stella'] },
  { slug: 'brahma-300ml', nome: 'Brahma – 300 ml', grupo: 'Cervejas', termos: ['brahma'] },
  { slug: 'black-white-whisky', nome: 'Black & White – Whisky', grupo: 'Destilados', termos: ['whisky'] },
  { slug: 'jack-daniels', nome: "Jack Daniel's", grupo: 'Destilados', termos: ['jack'] },
  { slug: 'presidente-conhaque', nome: 'Presidente – Conhaque', grupo: 'Destilados', termos: ['presidente'] },
  { slug: 'natasha-vodka', nome: 'Natasha – Vodka', grupo: 'Destilados', termos: ['vodka'] },
  { slug: 'tequila', nome: 'Tequila', grupo: 'Destilados', termos: ['tequila'] },
  { slug: 'montilla-carta-ouro', nome: 'Montilla – Carta Ouro', grupo: 'Destilados', termos: ['montilla'] },
  { slug: 'brasilberg', nome: 'Brasilberg', grupo: 'Vinhos e aperitivos', termos: ['brasilberg'] },
  { slug: 'jurupinga', nome: 'Jurupinga', grupo: 'Vinhos e aperitivos', termos: ['jurupinga'] },
  { slug: 'campari', nome: 'Campari', grupo: 'Vinhos e aperitivos', termos: ['campari'] },
  { slug: 'vinho', nome: 'Vinho', grupo: 'Vinhos e aperitivos', termos: ['vinho'] },
  { slug: 'coca-cola-lata', nome: 'Coca-Cola – lata', grupo: 'Bebidas sem álcool', termos: ['coca', 'lata'] },
  { slug: 'coca-cola-1l', nome: 'Coca-Cola – 1 L', grupo: 'Bebidas sem álcool', termos: ['coca'] },
  { slug: 'fanta-lata', nome: 'Fanta – lata', grupo: 'Bebidas sem álcool', termos: ['fanta'] },
  { slug: 'guarana-lata', nome: 'Guaraná – lata', grupo: 'Bebidas sem álcool', termos: ['guarana'] },
  { slug: 'energetico-lata', nome: 'Energético – lata', grupo: 'Bebidas sem álcool', termos: ['energetico'] },
  { slug: 'agua-tonica-lata', nome: 'Água tônica – lata', grupo: 'Bebidas sem álcool', termos: ['agua', 'tonica'] },
  { slug: 'agua-sem-gas-500', nome: 'Água mineral – 500 ml sem gás', grupo: 'Bebidas sem álcool', termos: ['agua', 'sem'] },
  { slug: 'agua-com-gas-500', nome: 'Água mineral – 500 ml com gás', grupo: 'Bebidas sem álcool', termos: ['agua', 'com'] },
  { slug: 'papel-higienico', nome: 'Papel higiênico', grupo: 'Consumo e limpeza', termos: ['higienico'] },
  { slug: 'papel-toalha', nome: 'Papel-toalha', grupo: 'Consumo e limpeza', termos: ['toalha'] },
  { slug: 'canudo-plastico', nome: 'Canudo – plástico', grupo: 'Consumo e limpeza', termos: ['canudo'] },
  { slug: 'acucar', nome: 'Açúcar', grupo: 'Gêneros', termos: ['acucar'] },
  { slug: 'limao', nome: 'Limão', grupo: 'Gêneros', termos: ['limao'] },
  { slug: 'gelo', nome: 'Gelo', grupo: 'Gêneros', termos: ['gelo'] },
];

export const GRUPO_ORDEM: GrupoEstoque[] = ['Cervejas', 'Destilados', 'Vinhos e aperitivos', 'Bebidas sem álcool', 'Gêneros', 'Consumo e limpeza', 'Outros'];

export const GRUPO_HUE: Record<GrupoEstoque, string> = {
  'Cervejas': 'var(--amber)',
  'Destilados': 'var(--amber-bright)',
  'Vinhos e aperitivos': 'var(--blood-bright)',
  'Bebidas sem álcool': 'var(--steel)',
  'Gêneros': 'var(--acid)',
  'Consumo e limpeza': 'var(--tan)',
  'Outros': 'var(--tan)',
};

export type FichaEstoque = { nome: string; grupo: GrupoEstoque; foto: string | null };

export const CHAVE_PRODUTO = (produto: string) =>
  produto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

export function fichaDo(produto: string): FichaEstoque {
  const chave = CHAVE_PRODUTO(produto);
  const ficha = FICHAS.find(f => f.termos.every(t => chave.includes(t)));
  return ficha ? { nome: ficha.nome, grupo: ficha.grupo, foto: `/estoque/${ficha.slug}.webp` } : { nome: produto, grupo: 'Outros', foto: null };
}
