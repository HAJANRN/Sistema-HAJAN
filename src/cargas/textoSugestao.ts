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

export function seloDaCarga(carga: CargaSugerida): string {
  if (carga.fecha) return carga.capacidade === 28000 ? 'Fecha carreta' : 'Fecha caminhão';
  return `Incompleta, faltam ${toneladas(carga.capacidade - carga.kg)}`;
}

/** Texto para colar no WhatsApp ou no e-mail e pedir a alocação. */
export function textoDaCarga(carga: CargaSugerida): string {
  const titulo = `Alocar em ${carga.unidade}: embarque ${diaBr(carga.embarque)}${carga.previsao ? ' (previsão)' : ''}`;
  const resumo = `${carga.regiao}, ${nomeTipo(carga.temperatura)}, ${quilos(carga.kg)}`;
  const itens = carga.itens.map((i) => `- ${i.cliente} (pedido ${i.numero}): ${i.codigo} ${i.descricao}, ${quilos(i.kg)}`);
  return [titulo, resumo, ...itens].join('\n');
}
