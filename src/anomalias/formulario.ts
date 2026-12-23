import type { AnomaliaEnvio } from '../api';
import { converterNumero } from '../emissor/formato.ts';
import { totaisItens, type ItemCe } from './ce.ts';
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
  ce: string;
  ra: string;
  ap: string;
  vencimento_titulo: string;
  planta: string;
  placa: string;
  motorista: string;
  transportadora: string;
  rota: string;
  observacoes: string;
  /** Um por produto da nota: é o que vai para o e-mail de CE. */
  itens: ItemForm[];
  valores: Record<string, number>;
}

export type ItemForm = { produto: string; faturado_kg: string; quebra_kg: string; preco: string };
export type CampoTexto = Exclude<keyof FichaForm, 'itens' | 'valores'>;

export const itemVazio = (): ItemForm => ({ produto: '', faturado_kg: '', quebra_kg: '', preco: '' });

/** Mesma leitura dos outros campos da ficha (ponto é milhar); inválido é barrado antes de gravar. */
const decimal = (s: string) => numeroParaCalculo(s);
const COLUNAS_NUMERICAS = [['faturado_kg', 'Faturado'], ['quebra_kg', 'Faltante'], ['preco', 'Preço']] as const;

export const paraItens = (itens: ItemForm[]): ItemCe[] =>
  itens
    .filter((i) => i.produto.trim() || i.quebra_kg.trim())
    .map((i) => ({ produto: i.produto.trim(), faturado_kg: decimal(i.faturado_kg), quebra_kg: decimal(i.quebra_kg), preco: decimal(i.preco) }));

export const temQuebra = (itens: ItemForm[]) => itens.some((i) => decimal(i.quebra_kg) !== null);

/** Troca os produtos; apagada a última quebra, o peso faltante que vinha deles sai junto. */
export const comItens = (f: FichaForm, itens: ItemForm[]): FichaForm => ({
  ...f,
  itens,
  peso_faltante: temQuebra(f.itens) && !temQuebra(itens) ? '' : f.peso_faltante,
});

/** Produtos como a tela e o banco guardam; com quebra lançada, o peso faltante é a soma dela. */
export function dosProdutos(f: FichaForm): { itens_ce: ItemCe[]; peso_faltante: number | null } {
  const itens_ce = paraItens(f.itens);
  const peso_faltante = temQuebra(f.itens) ? Math.round(totaisItens(itens_ce).quebra_kg * 1000) / 1000 : lerNumero(f.peso_faltante);
  return { itens_ce, peso_faltante };
}

export const CAMPOS_NUMERICOS = ['peso_faturado', 'peso_faltante', 'valor_faturado'] as const;
type CampoNumerico = (typeof CAMPOS_NUMERICOS)[number];

const ROTULO_NUMERO: Record<CampoNumerico, string> = {
  peso_faturado: 'Peso faturado',
  peso_faltante: 'Peso faltante',
  valor_faturado: 'Valor faturado',
};

export const fichaVazia = (): FichaForm => ({
  nf: '',
  chave_nf: '',
  cliente: '',
  tipo: 'quebra_peso',
  peso_faturado: '',
  peso_faltante: '',
  valor_faturado: '',
  ce: '',
  ra: '',
  ap: '',
  vencimento_titulo: '',
  planta: '',
  placa: '',
  motorista: '',
  transportadora: '',
  rota: '',
  observacoes: '',
  itens: [],
  valores: {},
});

// pt-BR, com ponto de milhar e vírgula decimal (a leitura entende os dois)
const textoNumero = (n: number | null, casas = 0): string =>
  n == null ? '' : n.toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: 6 });
const textoDinheiro = (n: number | null): string => textoNumero(n, 2);

/** O que foi digitado, arrumado ao sair do campo; o que não é número fica como está. */
export const arrumarNumero = (texto: string, casas = 0): string => {
  const n = converterNumero(texto);
  return n === null ? texto : textoNumero(n, casas);
};

/** Peso e valor da NF escolhida, no formato que a ficha lê de volta; sem dado, não mexe no campo. */
export const daNota = (nota: { peso_liquido: number | null; valor: number | null }): Partial<FichaForm> => ({
  ...(nota.peso_liquido === null ? {} : { peso_faturado: textoNumero(nota.peso_liquido) }),
  ...(nota.valor === null ? {} : { valor_faturado: textoDinheiro(nota.valor) }),
});

export const itensDoForm = (itens: ItemCe[] | undefined): ItemForm[] =>
  (itens ?? []).map((i) => ({ produto: i.produto, faturado_kg: textoNumero(i.faturado_kg), quebra_kg: textoNumero(i.quebra_kg), preco: textoDinheiro(i.preco) }));

export const deAnomalia = (a: Anomalia): FichaForm => ({
  nf: a.nf,
  chave_nf: '',
  cliente: a.cliente,
  tipo: a.tipo,
  peso_faturado: textoNumero(a.peso_faturado),
  peso_faltante: textoNumero(a.peso_faltante),
  valor_faturado: textoDinheiro(a.valor_faturado),
  ce: a.ce,
  ra: a.ra,
  ap: a.ap,
  vencimento_titulo: a.vencimento_titulo,
  planta: a.planta,
  placa: a.placa,
  motorista: a.motorista,
  transportadora: a.transportadora ?? '',
  rota: a.rota,
  observacoes: a.observacoes,
  itens: itensDoForm(a.itens_ce?.length ? a.itens_ce : a.itens_nota),
  valores: a.valores_nota ?? {},
});

/** Ao tirar produto, o valor faturado perde o que ele vale na NF. Sem esse valor, fica como está. */
export function tirarDoValor(faturado: string, antes: ItemForm[], depois: ItemForm[], valores: Record<string, number>): string {
  if (depois.length >= antes.length) return faturado;
  const tirado = antes.filter((i) => !depois.includes(i)).reduce((s, i) => s + (valores[i.produto.split(' ')[0]] ?? 0), 0);
  const atual = numeroParaCalculo(faturado);
  return atual === null || !tirado ? faturado : textoDinheiro(Math.max(0, Math.round((atual - tirado) * 100) / 100));
}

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
  for (const [i, item] of f.itens.entries()) {
    for (const [campo, rotulo] of COLUNAS_NUMERICAS) {
      const n = lerNumero(item[campo]);
      if (n !== null && !Number.isFinite(n)) return `${rotulo} do produto ${i + 1}: informe um número válido.`;
    }
  }
  return null;
};

export function paraEnvio(f: FichaForm, novo: boolean): AnomaliaEnvio {
  const envio: AnomaliaEnvio = {
    nf: f.nf,
    cliente: f.cliente,
    tipo: f.tipo,
    peso_faturado: lerNumero(f.peso_faturado),
    valor_faturado: lerNumero(f.valor_faturado),
    ...dosProdutos(f),
    ce: f.ce,
    ra: f.ra,
    ap: f.ap,
    vencimento_titulo: f.vencimento_titulo,
    planta: f.planta,
    placa: f.placa,
    motorista: f.motorista,
    transportadora: f.transportadora,
    rota: f.rota,
    observacoes: f.observacoes,
  };
  return novo && f.chave_nf ? { ...envio, chave_nf: f.chave_nf } : envio;
}
