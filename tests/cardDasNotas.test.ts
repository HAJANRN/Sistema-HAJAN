import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hajan-card-nota-'));
process.env.FRIBOI_DB = path.join(dir, 'hajan.db');
process.env.FRIBOI_BACKUP_DIR = path.join(dir, 'b');
const store = await import('../server/base/store.js' as string);
const { criarCardDasNotas } = await import('../server/faturamento/cardDasNotas.js' as string);
store.initStore();

const carga = {
  instrucao: '26650559',
  filiais: [{ instFilial: '364876', unidade: 'RED' }],
  data: '2026-12-19',
  clientes: ['MERCADO UM', 'MERCADO DOIS'],
  notas: [
    { numero: '1', inst_filial: '364876', destinatario: 'MERCADO UM', peso_liquido: 100.5 },
    { numero: '2', inst_filial: '364876', destinatario: 'MERCADO UM', peso_liquido: 200 },
    { numero: '3', inst_filial: '364876', destinatario: 'MERCADO DOIS', peso_liquido: 50 },
  ],
  kg: 350.5,
};

test('cria o card com uma entrega por cliente e a instrução das notas', () => {
  const { ids } = criarCardDasNotas(carga);
  const pedido = store.getOrder(ids[0]);
  assert.equal(pedido.type, 'CXS');
  assert.equal(pedido.number, 364876);
  assert.equal(pedido.shipDate, '2026-12-19');
  assert.equal(pedido.branchInstruction, '364876');
  assert.deepEqual(pedido.deliveries.map((d: { name: string; weightKg: number }) => [d.name, d.weightKg]), [
    ['MERCADO UM', 300.5],
    ['MERCADO DOIS', 50],
  ]);
});

test('com duas filiais, cada card leva o número da sua', () => {
  const { ids, numero } = criarCardDasNotas({ ...carga, filiais: [{ instFilial: '364900', unidade: 'RED' }, { instFilial: '364901', unidade: 'ATO' }], notas: [] });
  assert.deepEqual(ids.map((id: string) => [store.getOrder(id).number, store.getOrder(id).route]), [[364900, 'RED'], [364901, 'ATO']]);
  assert.equal(numero, '364900, 364901');
});

test('não cria o mesmo card duas vezes', () => {
  assert.throws(() => criarCardDasNotas(carga), { status: 409 });
});
