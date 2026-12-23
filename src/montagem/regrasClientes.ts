/**
 * Restrições de clientes da carne com osso, cadastradas na tela. Cada regra tem um nome: vale para a
 * loja ou o cliente cujo nome traz as mesmas palavras, na mesma ordem (abreviadas também).
 */
export interface RegraCliente {
  id: number;
  nome: string;
  semFralda: boolean;
  qtdFixa: boolean;
  /** Dianteiro e traseiro são faturados num lugar e a ponta de agulha em outro. */
  separaAgulha: boolean;
  /** Clientes de faturamento do cadastro; vazio = a própria loja. */
  fatQuartos: string;
  fatAgulha: string;
  atualizadoPor: string | null;
  atualizadoEm: string;
}

/** Sem acento nem pontuação, com as iniciais soltas juntas ("I.L." vira "IL"). */
function palavras(nome: string): string[] {
  return nome
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, ' ')
    .replace(/\b([A-Z]) (?=[A-Z]\b)/g, '$1')
    .trim()
    .split(' ')
    .filter(Boolean);
}

/** Palavras curtas precisam ser iguais; as outras aceitam o começo ("DIST" em "DISTRIBUIDORA"). */
const mesmaPalavra = (termo: string, palavra: string) => (termo.length > 2 ? palavra.startsWith(termo) : palavra === termo);

export function casaRegra(regra: string, nome: string): boolean {
  const termos = palavras(regra);
  if (!termos.length) return false;
  const doNome = palavras(nome);
  // "REDE MAIS" também vale para "REDEMAIS"
  if (termos.length > 1 && doNome.includes(termos.join(''))) return true;
  let achados = 0;
  for (const palavra of doNome) if (achados < termos.length && mesmaPalavra(termos[achados], palavra)) achados += 1;
  return achados === termos.length;
}

type Nomes = (string | null | undefined)[];

const algumaVale = (regras: RegraCliente[], nomes: Nomes) =>
  regras.some((regra) => nomes.some((nome) => nome && casaRegra(regra.nome, nome)));

/** Só aceita ponta de agulha sem fralda. Basta o nome da loja ou o do cliente no pedido. */
export const exigeSemFralda = (regras: RegraCliente[], ...nomes: Nomes) =>
  algumaVale(regras.filter((r) => r.semFralda), nomes);

/** A quantidade não pode ser ajustada no "Completar 16.000 kg". */
export const quantidadeFixa = (regras: RegraCliente[], ...nomes: Nomes) =>
  algumaVale(regras.filter((r) => r.qtdFixa), nomes);

/** A regra de faturar a ponta de agulha separada que vale para a loja, se houver. */
export const regraDeSeparacao = (regras: RegraCliente[], ...nomes: Nomes) =>
  regras.find((r) => r.separaAgulha && algumaVale([r], nomes));

/** Lojas e clientes em que a regra vale, para conferir antes de salvar. */
export const lojasDaRegra = (regra: string, nomes: Nomes): string[] =>
  [...new Set(nomes.filter((nome): nome is string => !!nome && casaRegra(regra, nome)))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
