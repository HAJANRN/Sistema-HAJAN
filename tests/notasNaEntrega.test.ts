import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { PDFParse } from 'pdf-parse';
import { gerarPdf } from '../server/emissor/emissorPdf.js';
import { gruposDeNotas } from '../src/emissor/notas.ts';
import { estadoInicial, reduzir } from '../src/emissor/estado.ts';
import type { BaseEmissor } from '../src/emissor/tipos.ts';

const base: BaseEmissor = {
  revision: '1', proximoNumero: '2669', clientes: [], unidades: [], destinos: [],
  produtos: [{ codigo: '1', descricao: 'X', rotulo: '1 - X', unidade: 'kg', peso: 1, categoria: 'PÇS' }],
};

const item = (codigo: string, descricao: string, qtd: number) => ({ codigo, descricao, qtd, unidade: 'pç', preco: 26.5, prazo: '28' });
const entrega = (cliente: string, produtos: object[], peso: number) => ({ cliente, destino: '', operacao: 9, produtos, peso, pesoManual: null });
const entregas = [
  entrega('MATRIZ (1)', [item('1', 'P AGULHA', 60)], 900),
  entrega('FILIAL (2)', [item('2', 'DIANTEIRO', 60)], 7800),
  entrega('OUTRO (3)', [item('3', 'DIANTEIRO', 1)], 100),
  entrega('FILIAL (2)', [item('4', 'TRASEIRO BOI', 3850)], 3850),
];
const pedido = { numero: '2668', categorias: 'PÇS', atencao: 'A', local: 'Natal', unidade: 'TCM', dataEmissao: '2026-12-21', dataEmbarque: '2026-12-22', dataEntrega: '2026-12-23', pesoTotal: 12650, veiculo: 'Bi-truck', nfsRemessa: 0, entregas };

async function textoDo(extra: object = {}) {
  const leitor = new PDFParse({ data: await gerarPdf({ ...pedido, ...extra }) });
  const { text } = await leitor.getText();
  await leitor.destroy();
  return text.replace(/\s+/g, ' ');
}

test('mesmo cliente, destino e operação viram uma entrega; ESC nunca se junta', () => {
  assert.deepEqual(gruposDeNotas(entregas).map((g) => g.length), [1, 2, 1]);
  assert.deepEqual(gruposDeNotas([entrega('ESC JBS (9)', [], 1), entrega('ESC JBS (9)', [], 2)]).map((g) => g.length), [1, 1]);
  assert.deepEqual(gruposDeNotas([entregas[1], { ...entregas[1], operacao: 3, destino: 'LOJA' }]).map((g) => g.length), [1, 1]);
});

test('PDF de PÇS mostra uma entrega com duas notas fiscais', async () => {
  const texto = await textoDo();
  assert.match(texto, /2ª entrega · 2 NOTAS FISCAIS/);
  assert.match(texto, /NOTA FISCAL 1 de 2/);
  assert.match(texto, /NOTA FISCAL 2 de 2.*TRASEIRO BOI/);
  assert.match(texto, /Peso Total da Entrega: 11\.650 kg/);
  assert.match(texto, /Quantidade de Entregas: 3/);
  assert.match(texto, /Quantidade de Notas Fiscais: 4/);
  assert.equal(texto.match(/Cliente: FILIAL \(2\)/g)?.length, 1);
});

test('sem cliente repetido, ou fora de PÇS, o PDF fica como era', async () => {
  for (const extra of [{ entregas: entregas.slice(0, 3) }, { categorias: 'CXS' }]) {
    const texto = await textoDo(extra);
    assert.doesNotMatch(texto, /NOTAS FISCAIS/);
    assert.match(texto, /Quantidade de Entregas \(NFs\)/);
  }
});

test('mover um produto para outra nota cria a nota na mesma entrega e some com a nota vazia', () => {
  const produto = (id: string, codigo: string) => ({ id, codigo, descricao: codigo, qtd: 1, unidade: 'kg', peso: 1, preco: 1, prazo: '', categoria: 'PÇS' });
  const inicial = estadoInicial(base);
  const comDois = { ...inicial, entregas: [{ ...inicial.entregas[0], id: 'a', cliente: 'Cliente A', produtos: [produto('p1', '1'), produto('p2', '2')] }] };
  const separado = reduzir(comDois, { tipo: 'moverProdutoDeNota', entregaId: 'a', produtoId: 'p2', destino: 'nova' });
  assert.deepEqual(separado.entregas.map((e) => [e.cliente, e.produtos.map((p) => p.codigo)]), [['Cliente A', ['1']], ['Cliente A', ['2']]]);
  assert.equal(gruposDeNotas(separado.entregas).length, 1);
  const junto = reduzir(separado, { tipo: 'moverProdutoDeNota', entregaId: separado.entregas[1].id, produtoId: 'p2', destino: 0 });
  assert.deepEqual(junto.entregas.map((e) => e.produtos.map((p) => p.codigo)), [['1', '2']]);
  // a única linha da única nota não tem para onde ir
  const um = reduzir(junto, { tipo: 'removerProduto', entregaId: 'a', produtoId: 'p1' });
  assert.deepEqual(reduzir(um, { tipo: 'moverProdutoDeNota', entregaId: 'a', produtoId: 'p2', destino: 'nova' }).entregas, um.entregas);
});

test('mover a entrega leva todas as notas dela', () => {
  const inicial = estadoInicial(base);
  const linha = { ...inicial.entregas[0].produtos[0], categoria: 'PÇS' };
  const nova = (id: string, cliente: string) => ({ ...inicial.entregas[0], id, cliente, operacao: 9 as const, destino: '', produtos: [linha] });
  const estado = { ...inicial, entregas: [nova('a1', 'A'), nova('a2', 'A'), nova('b', 'B')] };
  assert.deepEqual(reduzir(estado, { tipo: 'moverEntrega', id: 'b', direcao: -1 }).entregas.map((e) => e.id), ['b', 'a1', 'a2']);
  assert.deepEqual(reduzir(estado, { tipo: 'moverEntrega', id: 'a2', direcao: 1 }).entregas.map((e) => e.id), ['b', 'a1', 'a2']);
  assert.deepEqual(reduzir(estado, { tipo: 'moverEntrega', id: 'a2', direcao: -1 }).entregas.map((e) => e.id), ['a2', 'a1', 'b']);
});

test('"+ Entrega" não vira nota de uma entrega que já existe', () => {
  const comCliente = { ...base, clientes: [{ codigo: '1', nome: 'Cliente A', cnpj: '', cidade: '', uf: '', prazo: '30', codigoCentralizador: '', centralizador: '', statusCliente: '', limite: 0, disponivel: 0 }] };
  const estado = reduzir(estadoInicial(comCliente), { tipo: 'novaEntrega' });
  assert.equal(estado.entregas[1].cliente, '');
  assert.equal(gruposDeNotas(estado.entregas).length, 2);
});

const destino = (seq: number, name: string, city: string) => ({ seq, name, city, uf: 'RN', status: 'pendente', scheduledAt: null });
const carga = (deliveries: object[]) => ({ type: 'PCS', route: 'TCM', deliveryDate: '2026-12-23', deliveries });

test('as notas da mesma parada chegam no mesmo horário e não atrasam a parada seguinte', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'notas-'));
  process.env.FRIBOI_DB = path.join(dir, 't.db');
  process.env.FRIBOI_BACKUP_DIR = path.join(dir, 'b');
  (await import('../server/base/store.js' as string)).initStore();
  const { estimateDeliveries } = await import('../server/cargas/estimates.js' as string);
  const config = { speedKmh: 60, stopMinutes: 300 };
  const horas = (lista: object[]) => estimateDeliveries(carga(lista), config).map((e: { eta: string }) => e.eta);
  const [a, b] = horas([destino(1, 'FILIAL', 'PARNAMIRIM'), destino(2, 'OUTRO', 'CAICO')]);
  assert.deepEqual(horas([destino(1, 'FILIAL', 'PARNAMIRIM'), destino(2, 'FILIAL', 'PARNAMIRIM'), destino(3, 'OUTRO', 'CAICO')]), [a, a, b]);
});

test('na CE o número é o da parada, com a nota quando há mais de uma', async () => {
  const { nomeDaEntrega, paradasDaCarga } = await import('../server/cargas/paradas.js' as string);
  const pedido = carga([destino(1, 'MATRIZ', 'P'), destino(2, 'FILIAL', 'P'), destino(3, 'FILIAL', 'P'), destino(4, 'HB', 'P')]);
  assert.equal(paradasDaCarga(pedido).length, 3);
  assert.deepEqual(pedido.deliveries.map((d) => nomeDaEntrega(pedido, d as { seq: number })), ['1ª entrega', '2ª entrega, nota 1', '2ª entrega, nota 2', '3ª entrega']);
});

test('operação 3 "SEM DESTINO" vai para a carga com o nome do cliente', async () => {
  const { cargasDoPedido } = await import('../server/cargas/cargaDoPedido.js' as string);
  const clone = { numero: '2668', categoria: 'PÇS', unidade: 'TCM - TUCUMA', data_entrega: '23/12/2026', data_embarque: '22/12/2026', entregas: [{ cliente: 'FILIAL (2)', destino: 'SEM DESTINO', operacao: 3, produtos: [{ codigo: '1', descricao: 'X', qtd: 1, unidade: 'kg', peso: 1 }] }] };
  const [cargaPcs] = cargasDoPedido(clone, { categorias: new Map(), clientes: new Map() });
  assert.equal(cargaPcs.deliveries[0].name, 'FILIAL');
});

test('"+ Outra nota fiscal" cria a nota na parada, e trocar o cliente leva todas', () => {
  const clientes = ['Cliente A', 'Cliente B'].map((nome, i) => ({ codigo: String(i), nome, cnpj: '', cidade: '', uf: '', prazo: '30', codigoCentralizador: '', centralizador: '', statusCliente: '', limite: 0, disponivel: 0 }));
  const inicial = estadoInicial({ ...base, clientes });
  const duas = reduzir(inicial, { tipo: 'novaNota', entregaId: inicial.entregas[0].id });
  assert.deepEqual(gruposDeNotas(duas.entregas).map((g) => g.length), [2]);
  const trocado = reduzir(duas, { tipo: 'campoEntrega', id: duas.entregas[0].id, campo: 'cliente', valor: 'Cliente B' });
  assert.deepEqual(trocado.entregas.map((e) => e.cliente), ['Cliente B', 'Cliente B']);
});
