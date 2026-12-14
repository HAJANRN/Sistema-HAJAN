import assert from 'node:assert/strict';
import { test } from 'node:test';
import { montarParaLote, numerarLote } from '../src/emissor/lote.ts';

const base = {
  revision: '1',
  clientes: [{ codigo: '1', nome: 'LOJA UM (1)', prazo: '7' }],
  produtos: [{ codigo: 'P1', descricao: 'PRODUTO', unidade: 'kg', peso: 1 }],
  unidades: [{ sigla: 'MRB', nome: 'MARABÁ', rotulo: 'MRB - MARABÁ' }],
  proximoNumero: '1',
  destinos: ['SEM DESTINO'],
} as never;

const montado = (over: Record<string, unknown> = {}) =>
  ({
    instrucao: '900',
    instFilial: '500',
    numero: '3900',
    categoria: 'CXS',
    unidade: 'MRB - MARABÁ',
    sigla: 'MRB',
    data_embarque: '16/12/2026',
    data_entrega: '18/12/2026',
    observacao: 'obs',
    avisos: [],
    status: { tipo: 'pendente', numeros: [] },
    entregas: [
      { cliente: 'LOJA UM (1)', destino: 'SEM DESTINO', operacao: 3, produtos: [{ codigo: 'P1', descricao: 'PRODUTO', qtd: 100, unidade: 'kg', peso: 1, preco: 5, prazo: '7' }] },
    ],
    ...over,
  }) as never;

test('instrução completa fica pronta, montada como o "Carregar para gerar"', () => {
  const item = montarParaLote(montado(), base);
  assert.deepEqual(item.motivos, []);
  assert.equal(item.marcado, true);
  assert.equal(item.pesoKg, 100);
  assert.equal(item.payload.atencao, 'Kassius');
  assert.equal(item.payload.local, 'Natal');
  assert.equal(item.payload.dataEmbarque, '2026-12-16');
  assert.equal(item.payload.dataEntrega, '2026-12-18');
  assert.equal(item.payload.unidade, 'MRB - MARABÁ');
  assert.deepEqual(item.clientes, ['LOJA UM (1)']);
});

test('não entra no lote: já tem pedido, aviso, sem preço, sem unidade, datas ou entregas', () => {
  const motivos = (over: Record<string, unknown>) => montarParaLote(montado(over), base).motivos.join(' · ');
  assert.match(motivos({ status: { tipo: 'gerado', numeros: ['3899'] } }), /já tem o pedido nº 3899/);
  assert.match(motivos({ avisos: ['cliente X não está no cadastro.'] }), /não está no cadastro/);
  assert.match(motivos({ status: { tipo: 'pendente', numeros: [], mudancas: ['Pedido nº 1: mudou o carro.'] } }), /mudou o carro/);
  const entrega = { cliente: 'LOJA UM (1)', destino: 'SEM DESTINO', operacao: 3, produtos: [{ codigo: 'P1', descricao: 'PRODUTO', qtd: 100, unidade: 'kg', peso: 1, preco: 0, prazo: '7' }] };
  assert.match(motivos({ entregas: [entrega] }), /sem preço/);
  assert.match(motivos({ unidade: '' }), /unidade/);
  assert.match(motivos({ data_embarque: '' }), /embarque/);
  assert.match(motivos({ entregas: [] }), /nenhuma entrega/);
});

test('entrega de outro representante (ESC) não precisa de preço, só do peso', () => {
  const esc = { cliente: 'ESC (0)', destino: 'SEM DESTINO', operacao: 3, peso_manual: 500, produtos: [] };
  const item = montarParaLote(montado({ entregas: [esc] }), base);
  assert.deepEqual(item.motivos, []);
  assert.equal(item.pesoKg, 500);
});

test('provável pedido já feito fica desmarcado, com o número dele', () => {
  const item = montarParaLote(montado({ status: { tipo: 'provavel', numeros: ['3880'] } }), base);
  assert.deepEqual(item.motivos, []);
  assert.equal(item.marcado, false);
  assert.match(item.alerta, /3880/);
});

test('numera os marcados em sequência por série, sem repetir o que já foi gerado', () => {
  const linhas = [
    { chave: 'a', serie: 'CXS', sugerido: '3900' },
    { chave: 'b', serie: 'CXS', sugerido: '3900' },
    { chave: 'c', serie: 'SPG', sugerido: '007' },
    { chave: 'd', serie: 'CXS', sugerido: '' },
  ];
  assert.deepEqual(numerarLote(linhas, []), { a: '3900', b: '3901', c: '007', d: '3902' });
  assert.deepEqual(numerarLote(linhas.slice(0, 2), [{ serie: 'CXS', numero: '3905' }]), { a: '3906', b: '3907' });
  // um gerado de outra série não empurra esta
  assert.deepEqual(numerarLote([{ chave: 'p', serie: 'PÇS', sugerido: '2995' }], [{ serie: 'CXS', numero: '3001' }]), { p: '2995' });
  // número digitado à mão é respeitado e os automáticos pulam ele
  assert.deepEqual(numerarLote(linhas.slice(0, 2), [], { a: '3901' }), { a: '3901', b: '3900' });
  // sem sugestão nenhuma da série, fica para digitar
  assert.deepEqual(numerarLote([{ chave: 'x', serie: 'PÇS', sugerido: '' }], []), { x: '' });
});
