/**
 * PI automática da carteira: uma por pedido do PDF, deixando de fora os repetidos (mesmo cliente,
 * endereço de entrega, produtos, quantidades e preço).
 */
import { gerarPisPdf } from './piVendas.js';

const UNIDADE = { KG: 'kg', CXS: 'cx', PC: 'pç' };
/** No PDF o preço das peças é por quilo; o das caixas, por caixa. */
const PRECO_POR = { KG: 'kg', CXS: 'cx', PC: 'kg' };

const recusar = (mensagem) => Object.assign(new Error(mensagem), { status: 400 });
const chave = (p) =>
  JSON.stringify([p.codigo, p.cliente, p.endereco, p.itens.map((i) => `${i.codigo} ${i.quantidade} ${i.unidade} ${i.preco}`).sort()]);
const mesmasDatas = (a, b) => a.embarque === b.embarque && a.entrega === b.entrega;

/**
 * Marca em `repetidoDe` o número do pedido que já cobre este. O pedido mãe perde para a venda, que
 * tem unidade e vencimento, e cada venda cobre um só. Entre dois do mesmo tipo, só é repetido se as
 * datas também forem as mesmas: em outra data é outra entrega.
 */
export function marcarRepetidos(pedidos) {
  const grupos = Map.groupBy(pedidos, chave);
  const repetidoDe = new Map();
  for (const grupo of grupos.values()) {
    const vendas = grupo.filter((p) => !p.mae);
    const maes = grupo.filter((p) => p.mae);
    maes.slice(0, vendas.length).forEach((mae, i) => repetidoDe.set(mae, vendas[i].numero));
    for (const lista of [vendas, maes]) {
      lista.forEach((p, i) => {
        const anterior = lista.slice(0, i).find((outro) => mesmasDatas(outro, p) && !repetidoDe.has(outro));
        if (anterior && !repetidoDe.has(p)) repetidoDe.set(p, anterior.numero);
      });
    }
  }
  return pedidos.map((p) => ({ ...p, repetidoDe: repetidoDe.get(p) ?? null }));
}

export function resumoDaCarteira(pedidos) {
  return {
    total: pedidos.length,
    pis: pedidos.filter((p) => !p.repetidoDe).length,
    pedidos: pedidos.map(({ numero, operacao, codigo, cliente, endereco, embarque, itens, totalValor, totalKg, avisos, repetidoDe }) => ({
      numero,
      operacao,
      codigo,
      cliente,
      endereco,
      embarque,
      // código e nome de cada item, para a tela pesquisar por produto
      produtos: itens.map((i) => `${i.codigo} ${i.produto}`),
      totalValor,
      totalKg,
      avisos,
      repetidoDe,
    })),
  };
}

const br = (v, casas = 2) => v.toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: 5 });

function paraPi(p, prazoDoCadastro) {
  return {
    cliente: { codigo: p.codigo, nome: p.cliente, cnpj: p.cnpj, prazo: p.prazo || prazoDoCadastro.get(p.codigo) || '' },
    data: p.lancamento,
    extras: [
      ['Pedido JBS', p.numero],
      ['Entrega', p.endereco],
      ['Embarque', p.embarque],
      ['Previsão de entrega', p.entrega],
    ],
    itens: p.itens.map((i) => ({
      codigo: i.codigo,
      produto: i.produto,
      quantidade: `${br(i.quantidade, 0)} ${UNIDADE[i.unidade]}`,
      preco: i.preco,
      precoTexto: `R$ ${br(i.preco)}/${PRECO_POR[i.unidade]}`,
      total: i.total,
    })),
    totalValor: p.totalValor,
    totalKg: p.totalKg,
    semPeso: false,
  };
}

/** Sem números escolhidos, saem todos menos os repetidos; escolhido à mão sai mesmo repetido. */
export async function gerarPisDaCarteira(pedidos, numeros = [], prazoDoCadastro = new Map()) {
  const escolhidos = numeros.length ? pedidos.filter((p) => numeros.includes(p.numero)) : pedidos.filter((p) => !p.repetidoDe);
  if (!escolhidos.length) throw recusar('nenhum pedido para gerar a PI');
  const ordenados = [...escolhidos].sort((a, b) => a.cliente.localeCompare(b.cliente, 'pt-BR') || a.numero.localeCompare(b.numero));
  return gerarPisPdf(ordenados.map((p) => paraPi(p, prazoDoCadastro)));
}
