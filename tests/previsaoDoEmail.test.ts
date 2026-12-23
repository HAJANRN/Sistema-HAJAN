import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { montarEmailCarro } from '../src/emissor/emailCarro.ts';

const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'previsao-email-'));
process.env.FRIBOI_DB = path.join(pasta, 'teste.db');
process.env.FRIBOI_DATA_DIR = pasta;
const { initStore } = await import('../server/base/store.js');
initStore();
const { previsaoDoEmail } = await import('../server/email/previsaoDoEmail.js');

const cadastro = {
  categorias: new Map(),
  clientes: new Map([
    ['LOJA NATAL (1)', { cidade: 'Natal', uf: 'RN' }],
    ['LOJA MOSSORO (2)', { cidade: 'Mossoro', uf: 'RN' }],
  ]),
};
const entrega = (cliente: string) => ({ cliente, destino: 'SEM DESTINO', produtos: [{ codigo: '1', descricao: 'Traseiro', qtd: 100, unidade: 'kg' }] });
const clone = (entregas: object[]) => ({ numero: '2700', categoria: 'PÇS', unidade: 'RED - REDENÇÃO', data_embarque: '01/12/2026', data_entrega: '07/12/2026', entregas });
test('três paradas por dia a partir da data de entrega, pulando domingo, com o peso de cada parada', () => {
  // 01/01/2027 é sexta: sexta, sábado e (sem domingo) segunda
  const lojas = ['A (1)', 'B (2)', 'C (3)', 'D (4)', 'E (5)', 'F (6)', 'G (7)'];
  const r = previsaoDoEmail({ ...clone([entrega('A (1)'), ...lojas.map(entrega)]), data_entrega: '01/01/2027' }, cadastro);
  assert.deepEqual(r.map((p) => p.data), ['2027-01-01', '2027-01-01', '2027-01-01', '2027-01-02', '2027-01-02', '2027-01-02', '2027-01-04']);
  assert.deepEqual(r.slice(0, 2).map((p) => p.kg), [200, 100]);
});

test('cidade desconhecida também recebe data; sem data de entrega não há previsão', () => {
  const r = previsaoDoEmail(clone([entrega('LOJA NATAL (1)'), entrega('SEM CIDADE')]), cadastro);
  assert.deepEqual(r.map((p) => [p.cliente, p.cidade, p.data]), [['LOJA NATAL', 'Natal/RN', '2026-12-07'], ['SEM CIDADE', '', '2026-12-07']]);
  assert.deepEqual(previsaoDoEmail({ ...clone([entrega('LOJA NATAL')]), data_entrega: '' }, cadastro), []);
  // entrega antes do embarque é data errada no formulário: melhor não prometer nada
  assert.deepEqual(previsaoDoEmail({ ...clone([entrega('LOJA NATAL (1)')]), data_entrega: '30/11/2026' }, cadastro), []);
});

test('o e-mail agrupa a previsão por dia; sem previsão o texto não muda', () => {
  const dados = { numero: '2700', categorias: 'PÇS', arquivo: 'x.pdf', dataEmbarque: '2026-12-01', veiculo: 'Carreta', entregas: 3 };
  assert.ok(!montarEmailCarro(dados).corpo.includes('Previsão de entrega'));
  const previsao = [
    { cliente: 'A', cidade: 'Natal/RN', data: '2026-12-28', kg: 2590 },
    { cliente: 'B', cidade: '', data: '2026-12-28', kg: null },
    { cliente: 'C', cidade: 'Macau/RN', data: '2026-12-29', kg: 700 },
  ];
  const corpo = montarEmailCarro({ ...dados, previsao }).corpo;
  assert.ok(corpo.includes('Previsão de entrega\n\nSegunda, 28/12\n1ª - A - Natal/RN - 2.590 kg\n2ª - B\n\nTerça, 29/12\n3ª - C - Macau/RN - 700 kg\n\nInstruções'), corpo);
});
