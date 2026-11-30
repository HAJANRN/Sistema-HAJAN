/** Funções puras dos filtros da tela de Cargas: pesquisa por texto e agrupamento por mês. */

/** Texto sem acento e em minúsculas, para comparar "Açougue" com "acougue". */
export const normalizar = (texto: string) =>
  texto
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim();

/**
 * O texto combina com a pesquisa quando contém todas as palavras digitadas, em qualquer ordem
 * (ex.: "bomfim filial" acha "CENTRAL COM. DIST. ALIMENTOS BOMFIM FILIAL"). Pesquisa vazia combina
 * com tudo.
 */
export function combina(texto: string, pesquisa: string): boolean {
  const palavras = normalizar(pesquisa).split(/\s+/).filter(Boolean);
  if (!palavras.length) return true;
  const alvo = normalizar(texto);
  return palavras.every((palavra) => alvo.includes(palavra));
}

/** Mês (AAAA-MM) de uma data ISO (AAAA-MM-DD); null quando não há data válida. */
export const mesDe = (iso: string | null | undefined) =>
  iso && /^\d{4}-\d{2}/.test(iso) ? iso.slice(0, 7) : null;

const NOMES_MES = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
];

/** "2026-11" → "Novembro de 2026". */
export function rotuloMes(mes: string): string {
  const [ano, numero] = mes.split('-').map(Number);
  const nome = NOMES_MES[numero - 1];
  return nome ? `${nome} de ${ano}` : mes;
}

/** "2026-11" → "Nov/2026", para o botão do filtro. */
export function rotuloMesCurto(mes: string): string {
  const [ano, numero] = mes.split('-').map(Number);
  const nome = NOMES_MES[numero - 1];
  return nome ? `${nome.slice(0, 3)}/${ano}` : mes;
}

/** Meses que têm pedidos, do mais recente para o mais antigo, com a quantidade de pedidos. */
export function mesesComPedidos(
  pedidos: ReadonlyArray<{ deliveryDate?: string | null }>,
): { mes: string; pedidos: number }[] {
  const contagem = new Map<string, number>();
  for (const pedido of pedidos) {
    const mes = mesDe(pedido.deliveryDate);
    if (mes) contagem.set(mes, (contagem.get(mes) ?? 0) + 1);
  }
  return [...contagem.entries()]
    .map(([mes, total]) => ({ mes, pedidos: total }))
    .sort((a, b) => b.mes.localeCompare(a.mes));
}
