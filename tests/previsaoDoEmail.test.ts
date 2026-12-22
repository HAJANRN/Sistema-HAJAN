import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { montarEmailCarro } from '../src/emissor/emailCarro.ts';

const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'previsao-email-'));
process.env.FRIBOI_DB = path.join(pasta, 'teste.db');
process.env.FRIBOI_DATA_DIR = pasta;
const { initStore } = await import('../server/store.js');
initStore();
const { previsaoDoEmail } = await import('../server/previsaoDoEmail.js');

const cadastro = {
  categorias: new Map(),
  clientes: new Map([
    ['LOJA NATAL (1)', { cidade: 'Natal', uf: 'RN' }],
    ['LOJA MOSSORO (2)', { cidade: 'Mossoro', uf: 'RN' }],
  ]),
};
const entrega = (cliente: string) => ({ cliente, destino: 'SEM DESTINO', produtos: [{ codigo: '1', descricao: 'Traseiro', qtd: 100, unidade: 'kg' }] });
const clone = (entregas: object[]) => ({ numero: '2700', categoria: 'PÇS', unidade: 'RED - REDENÇÃO', data_embarque: '01/12/2026', data_entrega: '07/12/2026', entregas });
const ajustes = { speedKmh: 10, stopMinutes: 60 };

test('uma linha por parada, a primeira na data do pedido e as seguintes pela distância', () => {
  const r = previsaoDoEmail(clone([entrega('LOJA NATAL (1)'), entrega('LOJA NATAL (1)'), entrega('LOJA MOSSORO (2)')]), cadastro, ajustes);
  assert.deepEqual(r.map((p) => [p.cliente, p.cidade]), [['LOJA NATAL', 'Natal/RN'], ['LOJA MOSSORO', 'Mossoro/RN']]);
  assert.equal(r[0].data, '2026-12-07');
  assert.ok(r[1].data! > '2026-12-07');
});

test('sem data de entrega não há previsão; cidade desconhecida fica sem data', () => {
  assert.deepEqual(previsaoDoEmail({ ...clone([entrega('LOJA NATAL')]), data_entrega: '' }, cadastro, ajustes), []);
  // entrega antes do embarque é data errada no formulário: melhor não prometer nada
  assert.deepEqual(previsaoDoEmail({ ...clone([entrega('LOJA NATAL (1)')]), data_entrega: '30/11/2026' }, cadastro, ajustes), []);
  const r = previsaoDoEmail(clone([entrega('LOJA NATAL'), entrega('SEM CIDADE')]), cadastro, ajustes);
  assert.equal(r[1].data, null);
});

test('o e-mail lista a previsão; sem previsão o texto não muda', () => {
  const dados = { numero: '2700', categorias: 'PÇS', arquivo: 'x.pdf', dataEmbarque: '2026-12-01', veiculo: 'Carreta', entregas: 2 };
  assert.ok(!montarEmailCarro(dados).corpo.includes('Previsão de entrega'));
  const corpo = montarEmailCarro({ ...dados, previsao: [{ cliente: 'A', cidade: 'Natal/RN', data: '2026-12-07' }, { cliente: 'B', cidade: '', data: null }] }).corpo;
  assert.ok(corpo.includes('Previsão de entrega\n1ª - A - Natal/RN: 07/12/26\n2ª - B: a confirmar\n'));
});
