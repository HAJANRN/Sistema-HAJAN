import type { AnomaliaEnvio } from '../api';
import { converterNumero } from '../emissor/formato.ts';
import type { Anomalia, TipoAnomalia } from './regras';

/** Estado da ficha: tudo texto, como digitado. */
export interface FichaForm {
  nf: string;
  chave_nf: string;
  cliente: string;
  tipo: TipoAnomalia;
  peso_faturado: string;
  peso_faltante: string;
  valor_faturado: string;
  valor_pedido: string;
  valor_aprovado: string;
  ce: string;
  ra: string;
  ap: string;
  vencimento_titulo: string;
  planta: string;
  placa: string;
  motorista: string;
  rota: string;
  observacoes: string;
}

export const CAMPOS_NUMERICOS = ['peso_faturado', 'peso_faltante', 'valor_faturado', 'valor_pedido', 'valor_aprovado'] as const;
type CampoNumerico = (typeof CAMPOS_NUMERICOS)[number];

const ROTULO_NUMERO: Record<CampoNumerico, string> = {
  peso_faturado: 'Peso faturado',
  peso_faltante: 'Peso faltante',
  valor_faturado: 'Valor faturado',
  valor_pedido: 'Valor pedido',
  valor_aprovado: 'Valor aprovado',
};

export const fichaVazia = (): FichaForm => ({
  nf: '',
  chave_nf: '',
  cliente: '',
  tipo: 'quebra_peso',
  peso_faturado: '',
  peso_faltante: '',
  valor_faturado: '',
  valor_pedido: '',
  valor_aprovado: '',
  ce: '',
  ra: '',
  ap: '',
  vencimento_titulo: '',
  planta: '',
  placa: '',
  motorista: '',
  rota: '',
  observacoes: '',
});

// vírgula decimal: "1.234" seria relido como mil duzentos e trinta e quatro
const textoNumero = (n: number | null): string => (n === null ? '' : String(n).replace('.', ','));

/** Peso e valor da NF escolhida, no formato que a ficha lê de volta; sem dado, não mexe no campo. */
export const daNota = (nota: { peso_liquido: number | null; valor: number | null }): Partial<FichaForm> => ({
  ...(nota.peso_liquido === null ? {} : { peso_faturado: textoNumero(nota.peso_liquido) }),
  ...(nota.valor === null ? {} : { valor_faturado: textoNumero(nota.valor) }),
});

export const deAnomalia = (a: Anomalia): FichaForm => ({
  nf: a.nf,
  chave_nf: '',
  cliente: a.cliente,
  tipo: a.tipo,
  peso_faturado: textoNumero(a.peso_faturado),
  peso_faltante: textoNumero(a.peso_faltante),
  valor_faturado: textoNumero(a.valor_faturado),
  valor_pedido: textoNumero(a.valor_pedido),
  valor_aprovado: textoNumero(a.valor_aprovado),
  ce: a.ce,
  ra: a.ra,
  ap: a.ap,
  vencimento_titulo: a.vencimento_titulo,
  planta: a.planta,
  placa: a.placa,
  motorista: a.motorista,
  rota: a.rota,
  observacoes: a.observacoes,
});

/** Vazio vira null; texto que não é número finito vira NaN (a ficha recusa antes de enviar). */
export const lerNumero = (texto: string): number | null => {
  if (texto.trim() === '') return null;
  return converterNumero(texto) ?? NaN;
};

/** Números válidos ou null quando vazios; NaN passa como null só para os cálculos ao vivo. */
export const numeroParaCalculo = (texto: string): number | null => {
  const n = lerNumero(texto);
  return n !== null && Number.isFinite(n) ? n : null;
};

export const primeiroNumeroInvalido = (f: FichaForm): string | null => {
  for (const campo of CAMPOS_NUMERICOS) {
    const n = lerNumero(f[campo]);
    if (n !== null && !Number.isFinite(n)) return `${ROTULO_NUMERO[campo]}: informe um número válido.`;
  }
  return null;
};

export function paraEnvio(f: FichaForm, novo: boolean): AnomaliaEnvio {
  const envio: AnomaliaEnvio = {
    nf: f.nf,
    cliente: f.cliente,
    tipo: f.tipo,
    peso_faturado: lerNumero(f.peso_faturado),
    peso_faltante: lerNumero(f.peso_faltante),
    valor_faturado: lerNumero(f.valor_faturado),
    valor_pedido: lerNumero(f.valor_pedido),
    valor_aprovado: lerNumero(f.valor_aprovado),
    ce: f.ce,
    ra: f.ra,
    ap: f.ap,
    vencimento_titulo: f.vencimento_titulo,
    planta: f.planta,
    placa: f.placa,
    motorista: f.motorista,
    rota: f.rota,
    observacoes: f.observacoes,
  };
  return novo && f.chave_nf ? { ...envio, chave_nf: f.chave_nf } : envio;
}

/** Anomalia com os valores digitados, para reaproveitar `diferencaAprovado` das regras. */
export const rascunho = (f: FichaForm, base: Anomalia | null): Anomalia => ({
  ...(base ?? {
    id: 0,
    etapa: 'aviso',
    datas: {},
    motivo_cancelamento: '',
    criado_em: '',
  }),
  ...paraEnvio(f, false),
  peso_faturado: numeroParaCalculo(f.peso_faturado),
  peso_faltante: numeroParaCalculo(f.peso_faltante),
  valor_faturado: numeroParaCalculo(f.valor_faturado),
  valor_pedido: numeroParaCalculo(f.valor_pedido),
  valor_aprovado: numeroParaCalculo(f.valor_aprovado),
} as Anomalia);
