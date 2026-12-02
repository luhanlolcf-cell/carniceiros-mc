// A pré-visualização da nota (JPEG renderizado do PDF pelo app) chega por Storage assinado, onde o
// content-type vem do navegador. O Function só envia esse bytes para a IA se o cabeçalho real do arquivo
// confinar com o tipo declarado: o objeto continua sendo do próprio clube, mas a validação é barata.

const SIGNATURES = [
  { type: 'image/jpeg', test: b => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { type: 'image/png', test: b => b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a },
  { type: 'image/webp', test: b => b.length > 12 && str(b, 0, 4) === 'RIFF' && str(b, 8, 12) === 'WEBP' },
];

const str = (b, from, to) => String.fromCharCode(...b.subarray(from, to));

export function sniffImageType(bytes) {
  return SIGNATURES.find(entry => entry.test(bytes))?.type ?? null;
}
