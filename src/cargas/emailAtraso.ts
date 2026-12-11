/** E-mail ao responsável da unidade pedindo o quadro de entregas quando o cliente reclama atraso. */
import { invoiceKindOf, isEscDelivery } from '../types.ts';
import type { Order } from '../types.ts';

export interface ClienteDoPedido {
  apelido: string;
  cliente: string;
  codigo: string;
  notas: string[];
}

export interface DadosEmailAtraso extends ClienteDoPedido {
  tipo: string;
  numero: number;
  unidade: string;
  embarque: string | null;
  placas: string;
  vencimento: string;
  responsavel: string;
  hora: number;
}

/** "CENTRAL DIST. ALFA LTDA #(...)#" → "ALFA": o assunto leva só o nome pelo qual se conhece. */
const apelidar = (nome: string) =>
  nome
    .replace(/#.*$/, '')
    .replace(/^CENTRAL\s+(DE\s+)?DIST(RIBUICAO|\.)?\s+/i, '')
    .replace(/\s+(LTDA|EIRELI|S\/?A|CD)\.?\s*$/i, '')
    .trim();

const semMarcas = (nome: string) => nome.replace(/#.*$/, '').trim();

/**
 * Quem está no pedido, pelo cliente escrito em cada nota de venda (a divisão das notas entre as
 * entregas se confunde quando os produtos são iguais). Sem faturamento, vêm das entregas.
 */
export function clientesDoPedido(pedido: Order): ClienteDoPedido[] {
  const grupos = new Map<string, ClienteDoPedido>();
  for (const nota of pedido.billing?.invoices ?? []) {
    const nome = nota.client || nota.clientOfficial;
    if (invoiceKindOf(nota) !== 'venda' || !nome || isEscDelivery(pedido, nome)) continue;
    const chave = nota.clientCode || nome;
    const grupo = grupos.get(chave) ?? {
      apelido: apelidar(nota.clientOfficial || nome),
      cliente: nome,
      codigo: nota.clientCode ?? '',
      notas: [],
    };
    if (!grupo.notas.includes(nota.number)) grupo.notas = [...grupo.notas, nota.number].sort();
    grupos.set(chave, grupo);
  }
  if (grupos.size) return [...grupos.values()];

  const nomes = pedido.deliveries.filter((e) => !isEscDelivery(pedido, e.name)).map((e) => semMarcas(e.name));
  return [...new Set(nomes)].map((nome) => ({ apelido: apelidar(nome), cliente: nome, codigo: '', notas: [] }));
}

const dataBr = (iso: string | null) => (iso ? iso.slice(0, 10).split('-').reverse().join('/') : '');

/** Carreta tem duas placas e cada fonte pode saber só uma: junta todas, no formato ABC-1D23. */
export const juntarPlacas = (...fontes: (string | null | undefined)[]) =>
  [...new Set(fontes.flatMap((f) => (f ?? '').toUpperCase().match(/[A-Z]{3}-?\d[A-Z0-9]\d{2}/g) ?? []).map((p) => p.replace('-', '')))]
    .map((p) => `${p.slice(0, 3)}-${p.slice(3)}`)
    .join(' / ');

const saudacao = (hora: number) => (hora < 12 ? 'Bom dia' : hora < 18 ? 'Boa tarde' : 'Boa noite');

export function montarEmailAtraso(dados: DadosEmailAtraso): { assunto: string; corpo: string } {
  const placas = juntarPlacas(dados.placas);
  const notas = dados.notas.join(' / ');
  const quem = [dados.apelido, dados.codigo].filter(Boolean).join(' – ');
  const assunto = `Atraso Entrega ${[placas, notas && `NF JBS ${notas}`].filter(Boolean).join(' - ')} (${quem})`;

  const pedido = `Embarque ${[dados.unidade, dataBr(dados.embarque)].filter(Boolean).join(' ')} - Pedido Hajan ${dados.tipo} nº ${dados.numero}`;
  const nome = dados.responsavel.trim();
  const corpo = [
    `${saudacao(dados.hora)}${nome ? ` ${nome}` : ''}!`,
    '',
    'Cliente reclamou atraso na entrega, favor enviar Quadro de Acompanhamento das Entregas c/ Data Prevista, Data Chegada e Data Saída e informar no corpo do e-mail quantidade de dias de atraso:',
    '',
    `${dados.cliente}${dados.codigo ? ` - (${dados.codigo})` : ''}`,
    placas ? `Placa ${placas} (${pedido})` : pedido,
    ...(notas ? [`NF JBS nº ${notas}${dados.vencimento ? ` (Vcto: ${dataBr(dados.vencimento)})` : ''};`] : []),
    '',
    'Favor verificar, aguardamos retorno',
  ].join('\n');

  return { assunto, corpo };
}
