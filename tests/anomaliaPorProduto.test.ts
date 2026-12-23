import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { deAnomalia, fichaVazia, itensDoForm, paraEnvio, primeiroNumeroInvalido } from '../src/anomalias/formulario.ts';
import type { Anomalia } from '../src/anomalias/regras.ts';

const a = await import('../server/anomalias/anomalias.js' as string);
const drive = await import('../server/faturamento/driveNotas.js' as string);

const linha = { produto: '384046 Capa', faturado_kg: '600', quebra_kg: '12,5', preco: '31,5' };

test('o peso faltante enviado é a soma das quebras dos produtos', () => {
  const envio = paraEnvio({ ...fichaVazia(), itens: [linha, { ...linha, quebra_kg: '0,5' }], peso_faltante: '99' }, false);
  assert.equal(envio.peso_faltante, 13);
  assert.equal(envio.itens_ce?.length, 2);
  assert.equal('valor_pedido' in envio, false);
});

test('sem quebra por produto, o peso faltante antigo é mantido', () => {
  const envio = paraEnvio({ ...fichaVazia(), itens: [{ ...linha, quebra_kg: '' }], peso_faltante: '7' }, false);
  assert.equal(envio.peso_faltante, 7);
});

test('a ficha sem produtos gravados recebe os da nota', () => {
  const itens_nota = [{ produto: '384046 Capa', faturado_kg: 600, quebra_kg: null, preco: null }];
  const f = deAnomalia({ itens_ce: [], itens_nota } as unknown as Anomalia);
  assert.deepEqual(f.itens, itensDoForm(itens_nota));
  assert.equal(f.itens[0].faturado_kg, '600');
});

test('os produtos da nota vêm com nome, e a anomalia nova já grava os itens', () => {
  const db = new DatabaseSync(':memory:');
  drive.prepararTabelas(db);
  a.prepararAnomalias(db);
  db.exec('CREATE TABLE emissor_produtos (codigo TEXT, descricao TEXT)');
  db.prepare('INSERT INTO emissor_produtos VALUES (?, ?)').run('384046', 'Capa Filé');
  db.prepare(
    `INSERT INTO notas_drive (chave, numero, destinatario, itens, atualizado_em) VALUES (?, ?, ?, ?, ?)`,
  ).run('CH1', '1001', 'CLIENTE', JSON.stringify([{ codigo: '384046', quantidade: 600 }, { codigo: '999', quantidade: 5 }]), 'x');

  const [nota] = a.buscarNotas('1001', db);
  assert.deepEqual(nota.itens.map((i: { produto: string; faturado_kg: number }) => [i.produto, i.faturado_kg]), [['384046 Capa Filé', 600], ['999', 5]]);

  const salva = a.criarAnomalia({ tipo: 'quebra_peso', chave_nf: 'CH1', itens_ce: [{ ...nota.itens[0], quebra_kg: 12.5 }] }, db);
  assert.equal(salva.itens_ce.length, 1);
  assert.equal(a.comItensDaNota({ ...salva, itens_ce: [] }, db).itens_nota.length, 2);
});

test('ponto é milhar nos produtos, e texto que não é número é recusado', () => {
  const com = (quebra_kg: string) => ({ ...fichaVazia(), itens: [{ ...linha, faturado_kg: '1.288,35', quebra_kg }] });
  const envio = paraEnvio(com('1.288'), false);
  assert.equal(envio.itens_ce?.[0].faturado_kg, 1288.35);
  assert.equal(envio.peso_faltante, 1288);
  assert.equal(primeiroNumeroInvalido(com('1.288')), null);
  assert.match(primeiroNumeroInvalido(com('abc')) ?? '', /Faltante do produto 1/);
});

test('item inválido não deixa anomalia pela metade', () => {
  const db = new DatabaseSync(':memory:');
  drive.prepararTabelas(db);
  a.prepararAnomalias(db);
  db.prepare('INSERT INTO notas_drive (chave, numero, destinatario, atualizado_em) VALUES (?, ?, ?, ?)').run('CH1', '1001', 'CLIENTE', 'x');
  assert.throws(() => a.criarAnomalia({ tipo: 'quebra_peso', chave_nf: 'CH1', itens_ce: [{ produto: 'P', quebra_kg: -1, faturado_kg: 'x' }] }, db));
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM anomalias').get()?.n, 0);
});
