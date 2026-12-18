import assert from 'node:assert/strict';
import { test } from 'node:test';
import { estadoInicial, paraPayloadApi, pedidoDe, reduzir } from '../src/emissor/estado.ts';

const base = { clientes: [], produtos: [], unidades: [], proximoNumero: '1', proximosNumeros: {}, destinos: [] } as never;
const payload = {
  numero: '10',
  atencao: 'A',
  local: 'Natal',
  unidade: '',
  observacao: '',
  data_pedido: '18/12/2026',
  data_embarque: '18/12/2026',
  data_entrega: '22/12/2026',
  entregas: [
    { cliente: 'X', destino: '', operacao: 9, pedido_jbs: '1', instrucao: '2', inst_filial: '3',
      produtos: [{ codigo: '9', descricao: 'P', qtd: 1, unidade: 'kg', peso: 1, preco: 1, categoria: 'CXS' }] },
  ],
};

test('corrigir um pedido mantém a instrução e a Inst. Filial; clonar para um novo não as copia', () => {
  const inicial = estadoInicial(base);
  const corrigido = reduzir(inicial, { tipo: 'aplicarCorrecao', payload, base } as never);
  assert.deepEqual(paraPayloadApi(pedidoDe(corrigido)).entregas[0].jbs, { pedido_jbs: '1', inst_filial: '3', instrucao: '2' });
  const clonado = reduzir(inicial, { tipo: 'aplicarClone', payload, base } as never);
  assert.equal(paraPayloadApi(pedidoDe(clonado)).entregas[0].jbs, undefined);
  // produto que saiu do cadastro não pode virar PÇS e abrir um segundo pedido com o mesmo número
  assert.equal(paraPayloadApi(pedidoDe(corrigido)).entregas[0].produtos[0].categoria, 'CXS');
});
