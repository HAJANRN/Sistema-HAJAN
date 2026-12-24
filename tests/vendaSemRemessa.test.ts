import assert from 'node:assert/strict';
import { test } from 'node:test';

const { notasDasEntregas, marcarFaturados } = await import('../server/faturamento/notasDaEntrega.js' as string);

// O 2671: lojas faturadas no centro de distribuição (operação 3) e a remessa ainda não emitida.
const CD = '11111111000111';
const cadastro = [{ codigo: '179695', nome: 'CEREALISTA QUEIROZ CD', cnpj: CD, cidade: 'MOSSORO' }];
const lojas = [
  [8, 'QUEIROZ ATACADÃO', 1665], [9, 'HIPER QUEIROZ BOA VISTA', 499], [10, 'HIPER QUEIROZ NOVA BETÂNIA', 499],
  [12, 'HIPER QUEIROZ CARAÚBAS', 396], [13, 'QUEIROZ ATACADÃO', 2330], [14, 'NORDESTE ATACAREJO', 1443],
] as const;
const clone = {
  entregas: lojas.map(([, nome]) => ({ operacao: 3, cliente: 'CEREALISTA QUEIROZ CD (179695)', destino: `${nome} (999)` })),
};
const entregas = lojas.map(([seq, name, weightKg]) => ({ seq, name, city: 'MOSSORÓ', weightKg }));
const pedido = () => ({ id: 'p', number: 2671, shipDate: '2026-12-23', instrucao: '203702', entregas: marcarFaturados(entregas, clone) });
const venda = (numero: number, peso: number, natureza = 'Venda de Prod.Estab Venda a Ordem') => ({
  numero: String(numero), serie: '1', casamento: `${numero}-1`, emissao: '2026-12-23', natureza,
  destinatario: 'CEREALISTA QUEIROZ', documento: CD, cidade: 'MOSSORO', inst_filial: '203702', peso_liquido: peso, valor: numero,
});
const vendas = [[77038, 1665.8], [77040, 550.4], [77042, 505.2], [77046, 394.613], [77048, 2315.198], [77050, 1499.001]]
  .map(([n, p]) => venda(n, p));
const porLoja = (mapa: Map<string, Map<number, { number: string }[]>>) =>
  Object.fromEntries([...(mapa.get('p') ?? [])].map(([seq, notas]) => [seq, notas.map((n) => n.number)]));

test('sem a remessa, a venda entra na loja faturada: certa pelo peso, e nas duas quando não dá para saber', () => {
  assert.deepEqual(porLoja(notasDasEntregas([pedido()], vendas, cadastro)), {
    8: ['77038'], 9: ['77040', '77042'], 10: ['77040', '77042'], 12: ['77046'], 13: ['77048'], 14: ['77050'],
  });
});

test('venda comum para o centro de distribuição não é espalhada pelas lojas', () => {
  assert.deepEqual(porLoja(notasDasEntregas([pedido()], [venda(1, 1665, 'Venda de Producao')], cadastro)), {});
});

test('só marca a loja quando o pedido fatura em outro cliente (operação 3)', () => {
  const proprio = { entregas: [{ operacao: 9, cliente: 'QUEIROZ ATACADÃO (999)', destino: '' }] };

  assert.equal(marcarFaturados(entregas, proprio)[0].faturado, undefined);
  assert.equal(marcarFaturados(entregas, clone)[0].faturado, '179695');
});
