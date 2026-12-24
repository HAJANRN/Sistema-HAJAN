import assert from 'node:assert/strict';
import { test } from 'node:test';

const { alteracoesDoPedido, emitidoDoPayload, separarDatas } = await import('../server/emissor/emissorJbsMontagem.js' as string);
const { aplicarMontadoAoClone, aplicarMontadosAoClone } = await import('../server/emissor/atualizarPedidoJbs.js' as string);

// O 3884 como está em produção: um pedido JBS dividido em duas instruções e uma entrega de escritório sem itens.
const produto = (qtd: number) => ({ codigo: '353101', descricao: 'C. Duro', qtd, preco: 1 });
const metade = (instFilial: string, qtd: number) => ({ pedido_jbs: '68643151', inst_filial: instFilial, cliente: 'BOMFIM', produtos: [produto(qtd)] });
const escritorio = { pedido_jbs: '68630220', inst_filial: '659204', cliente: 'ESC NATAL', produtos: [] };
const clone = {
  numero: '3884',
  unidade: 'ARA - ARAPUTANGA',
  data_embarque: '18/12/2026',
  data_entrega: '25/12/2026',
  entregas: [escritorio, metade('659666', 9600), metade('659204', 8400)],
};
const fonte = (qtd: number, instFilial = '659666') => ({
  instFilial,
  pedidosJbs: ['68643151'],
  outrasCargas: { 68643151: ['659204'] },
  unidade: 'ARA',
  embarque: '26/12/2026',
  entrega: '02/01/2027',
  produtos: [produto(qtd)],
});
const outra = { instFilial: '659204', embarque: '18/12/2026', entrega: '25/12/2026' };
const emitidos = () => [emitidoDoPayload('3884', clone)];
type Item = { tipo: string; pedidoTodo?: boolean };
const itens = (f: ReturnType<typeof fonte>): Item[] => alteracoesDoPedido(f, emitidos())[0]?.itens ?? [];
const status = (f: ReturnType<typeof fonte>) => ({ tipo: 'gerado', numeros: ['3884'], alteracoes: alteracoesDoPedido(f, emitidos()), mudancas: [] });

test('produtos se comparam com a parte desta instrução, não com o total do pedido', () => {
  assert.deepEqual(itens(fonte(9600)).map((i) => i.tipo), ['embarque', 'entrega']);
  assert.deepEqual(itens(fonte(7000)).map((i) => i.tipo), ['embarque', 'entrega', 'produtos']);
});

test('instrução que mudou de número continua comparando só a parte dela', () => {
  assert.ok(!itens(fonte(9600, '700000')).some((i) => i.tipo === 'produtos'));
});

test('duas cargas com datas próprias no mesmo pedido são informadas, não pedidas como atualização', () => {
  const separado = separarDatas(status(fonte(9600)), '659666', emitidos(), [outra]);

  assert.deepEqual(separado.alteracoes, []);
  assert.deepEqual(separado.mudancas, []);
  assert.deepEqual(separado.datas, ['Pedido nº 3884 leva duas datas: Inst. 659204 embarca 18/12/2026 · Inst. 659666 embarca 26/12/2026']);
});

test('se a outra instrução também mudou de data, a mudança é oferecida para o pedido todo', () => {
  const separado = separarDatas(status(fonte(9600)), '659666', emitidos(), [{ ...outra, embarque: '26/12/2026', entrega: '02/01/2027' }]);

  assert.deepEqual(separado.alteracoes[0].itens.map((i: Item) => [i.tipo, i.pedidoTodo]), [['embarque', true], ['entrega', true]]);
});

const montado = (instFilial: string, qtd: number) => ({
  instFilial,
  unidade: clone.unidade,
  outrasCargas: { 68643151: [instFilial === '659666' ? '659204' : '659666'] },
  data_embarque: '26/12/2026',
  data_entrega: '02/01/2027',
  entregas: [metade(instFilial, qtd)],
});

test('o botão muda exatamente o que o aviso mostrou: datas do pedido todo só com confirmação', () => {
  const semConfirmar = aplicarMontadoAoClone(clone, montado('659666', 9600));
  const confirmado = aplicarMontadoAoClone(clone, montado('659666', 9600), new Set(), { datasDoPedidoTodo: true });
  const depois = alteracoesDoPedido(fonte(9600), [emitidoDoPayload('3884', confirmado.clone)]);

  assert.deepEqual(semConfirmar.trocas, []);
  assert.equal(semConfirmar.avisos.length, 1);
  assert.equal(confirmado.clone.data_embarque, '26/12/2026');
  assert.deepEqual(confirmado.avisos, []);
  assert.equal(confirmado.clone.entregas.length, 3);
  assert.deepEqual(depois, []);
});

test('com várias cargas que não cobrem o pedido todo, a confirmação também vale', () => {
  const doisMontados = [montado('659666', 9600), montado('659666', 9600)];

  assert.equal(aplicarMontadosAoClone(clone, doisMontados).clone.data_embarque, '18/12/2026');
  assert.equal(aplicarMontadosAoClone(clone, doisMontados, new Set(), { datasDoPedidoTodo: true }).clone.data_embarque, '26/12/2026');
});
