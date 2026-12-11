/** Tipos e textos das cargas sugeridas (Vendas → Sugestões de carga). */
export interface ItemSugerido {
  numero: string;
  cliente: string;
  codigo: string;
  descricao: string;
  kg: number;
}

export interface CargaSugerida {
  embarque: string;
  regiao: string;
  unidade: string;
  temperatura: 'CONGELADO' | 'RESFRIADO';
  capacidade: number;
  kg: number;
  fecha: boolean;
  previsao: boolean;
  outraUnidade: boolean;
  itens: ItemSugerido[];
}

export interface FaltaSugerida extends ItemSugerido {
  embarque: string;
}

export interface PedidoFora {
  numero: string;
  cliente: string;
  kg: number;
  conferir: string | null;
}

export interface Sugestoes {
  pedidos: { impressoEm: string; recebidoEm: string } | null;
  estoque: { planilha: string; recebidoEm: string } | null;
  cargas: CargaSugerida[];
  faltas: FaltaSugerida[];
  semFilial: PedidoFora[];
  conferir: PedidoFora[];
}

export const diaBr = (iso: string) => iso.slice(0, 10).split('-').reverse().join('/');
export const quilos = (kg: number) => `${kg.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} kg`;
export const toneladas = (kg: number) =>
  `${(kg / 1000).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} t`;
export const nomeTipo = (t: CargaSugerida['temperatura']) => (t === 'RESFRIADO' ? 'Resfriado' : 'Congelado');

export const nomeVeiculo = (capacidade: number) => (capacidade === 28000 ? 'carreta' : 'caminhão');

export const numVeiculo = (capacidade: number) => (capacidade === 28000 ? 'numa carreta' : 'num caminhão');

/**
 * Um veículo leva pedidos nossos (HAJAN) e de outros representantes. Quando os nossos não enchem,
 * a carga não está com problema: só é dividida.
 */
export function seloDaCarga(carga: CargaSugerida): string {
  if (!carga.fecha) return 'Carga dividida com outros representantes';
  return `Nossos pedidos enchem ${carga.capacidade === 28000 ? 'a carreta' : 'o caminhão'}`;
}

/** Quanto do veículo é nosso (em %) e quantos quilos sobram para os outros. */
export function parteDaCarga({ kg, capacidade }: CargaSugerida): { percentual: number; resto: number } {
  return { percentual: Math.min(100, Math.round((kg / capacidade) * 100)), resto: Math.max(0, capacidade - kg) };
}

export interface ClienteNaCarga {
  cliente: string;
  kg: number;
  itens: ItemSugerido[];
}

export function itensPorCliente(itens: ItemSugerido[]): ClienteNaCarga[] {
  const clientes = [...new Set(itens.map((i) => i.cliente))];
  return clientes.map((cliente) => {
    const dele = itens.filter((i) => i.cliente === cliente);
    return { cliente, kg: dele.reduce((total, i) => total + i.kg, 0), itens: dele };
  });
}

export function resumoDoDia(cargas: CargaSugerida[], faltas: FaltaSugerida[]) {
  const somar = (lista: { kg: number }[]) => lista.reduce((total, x) => total + x.kg, 0);
  return { cargas: cargas.length, kg: somar(cargas), falta: somar(faltas) };
}

/** Texto para colar no WhatsApp ou no e-mail e pedir a alocação. */
export function textoDaCarga(carga: CargaSugerida): string {
  const titulo = `Alocar em ${carga.unidade}: embarque ${diaBr(carga.embarque)}${carga.previsao ? ' (previsão)' : ''}`;
  const resumo = `${carga.regiao}, ${nomeTipo(carga.temperatura)}, ${quilos(carga.kg)}`;
  const { resto } = parteDaCarga(carga);
  const veiculo = `${nomeVeiculo(carga.capacidade)} de ${toneladas(carga.capacidade)}`;
  const divisao = resto
    ? `Nossa parte ${carga.capacidade === 28000 ? 'da' : 'do'} ${veiculo}. As outras ${toneladas(resto)} ficam para outros representantes.`
    : `Só com os nossos pedidos: ${veiculo}.`;
  const itens = carga.itens.map((i) => `- ${i.cliente} (pedido ${i.numero}): ${i.codigo} ${i.descricao}, ${quilos(i.kg)}`);
  return [titulo, resumo, divisao, ...itens].join('\n');
}

export type OrdemCargas = 'sugerida' | 'crescente' | 'decrescente';

export function ordenarCargas(cargas: CargaSugerida[], ordem: OrdemCargas): CargaSugerida[] {
  if (ordem === 'sugerida') return cargas;
  const sentido = ordem === 'crescente' ? 1 : -1;
  return [...cargas].sort((a, b) => sentido * (a.kg - b.kg));
}
