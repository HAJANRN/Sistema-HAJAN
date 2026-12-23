import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import XLSX from 'xlsx';
import { estadoDoSelo } from '../src/cargas/selosProrrogacao.ts';
import { prepararProrrogacoes, registrarProrrogacao } from '../server/faturamento/prorrogacoes.js';
import { concluirProrrogacao, guardarPlanilha, lerPlanilhaDevolucoes, listarSelos, marcaDoPedido, marcarEtapa, prepararSelos } from '../server/faturamento/selosProrrogacao.js';

const CABECALHO = ['NF JBS', 'UND', 'VALOR NOTA', 'VENC DUPLICATA', 'NOTA DEV', 'VALOR DEV', 'G', 'CLIENTE', 'CE', 'RACC', 'AP', 'Status'];
const linha = (nf: unknown, und: string, pedido: unknown, status: string, obs = '') => [nf, und, pedido, '', '', '', '', 'Cliente Teste', '', obs, '', status];

function planilha(linhas: unknown[][]) {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['outra aba']]), 'Resumo');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([CABECALHO, ...linhas]), 'Plan1');
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
}

test('lê o pedido e a situação só pela coluna Status', () => {
  const { itens, semLigacao } = lerPlanilhaDevolucoes(
    planilha([
      linha(111, 'AAA', 'Pedido CXS 9001 ', 'Prorrogação concluida'),
      linha(112, 'bbb', 'Pedido SPG 040', 'PRORROGACAO'),
      linha(113, 'CCC', 'Pedido CHQ 77', 'Abatimento finalizado. Boletos prorrogados enviados'),
      linha(114, 'DDD', 'Pedido CXS 9002', 'Prorrogação não foi emitida dentro do prazo e cliente realizou o pagamento'),
      linha(115, 'EEE', 'Pedido CXS 9003', 'Abatimento acatado', 'falaram em prorrogação'),
      linha(116, 'FFF', 1234.5, 'Prorrogação'),
      linha('', 'GGG', 'Pedido SPG', 'Prorrogação'),
    ]),
  );
  assert.deepEqual(itens, [
    { tipo: 'CXS', numero: '9001', rota: 'AAA', nota: '111', estado: 'prorrogado' },
    { tipo: 'SPG', numero: '40', rota: 'BBB', nota: '112', estado: 'pendente' },
    { tipo: 'CHQ', numero: '77', rota: 'CCC', nota: '113', estado: 'prorrogado' },
    { tipo: '', numero: '', rota: 'FFF', nota: '116', estado: 'pendente' },
  ]);
  assert.equal(semLigacao, 1);
});

test('planilha sem a aba de controle é recusada', () => {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['a', 'b']]), 'x');
  assert.throws(() => lerPlanilhaDevolucoes(XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' })), { status: 400 });
});

const novoBanco = () => prepararSelos(prepararProrrogacoes(new DatabaseSync(':memory:')));
const pedido = { type: 'CXS' as const, number: 9001, route: 'AAA', billing: null };
const registro = { tipo: 'CXS', numero: '9001', rota: 'AAA', cliente: 'x', etapa: 'pedido', notas: ['111'], assunto: 'x' };
const item = { tipo: 'CXS', numero: '9001', rota: 'AAA', nota: '111', estado: 'prorrogado' };

test('registro do sistema marca pendente; a planilha concluída depois vence', () => {
  const db = novoBanco();
  registrarProrrogacao(db, registro, new Date('2026-01-01T10:00:00Z'));
  assert.equal(estadoDoSelo(listarSelos(db).itens, pedido), 'pendente');
  guardarPlanilha(db, [item], new Date('2026-01-02T10:00:00Z'));
  assert.equal(estadoDoSelo(listarSelos(db).itens, pedido), 'prorrogado');
  registrarProrrogacao(db, { ...registro, etapa: 'chamado' }, new Date('2026-01-03T10:00:00Z'));
  assert.equal(estadoDoSelo(listarSelos(db).itens, pedido), 'pendente');
});

test('importar de novo substitui a anterior', () => {
  const db = novoBanco();
  guardarPlanilha(db, [item], new Date('2026-01-01T10:00:00Z'));
  guardarPlanilha(db, [], new Date('2026-01-02T10:00:00Z'));
  assert.deepEqual(listarSelos(db).itens, []);
});

test('o selo casa por tipo, número e rota; sem número de pedido, pela nota', () => {
  assert.equal(estadoDoSelo([item], pedido), 'prorrogado');
  assert.equal(estadoDoSelo([item], { ...pedido, route: 'ZZZ' }), null);
  assert.equal(estadoDoSelo([item], { ...pedido, type: 'CHQ' }), null);
  const porNota = { tipo: '', numero: '', rota: 'AAA', nota: '116', estado: 'pendente' as const };
  assert.equal(estadoDoSelo([porNota], pedido), null);
  const faturado = { ...pedido, billing: { invoices: [{ number: '000116' }] } };
  assert.equal(estadoDoSelo([porNota], faturado), 'pendente');
});

test('charque e SPG casam sem a rota: o número deles não se repete', () => {
  const daUnidade = { tipo: 'CHQ', numero: '77', rota: 'SPA', nota: '1', estado: 'prorrogado' as const };
  const charque = { type: 'CHQ', number: 77, route: 'RN' };
  assert.equal(estadoDoSelo([daUnidade], charque), 'prorrogado');
  const db = novoBanco();
  registrarProrrogacao(db, { ...registro, tipo: 'CHQ', numero: '77', rota: 'RN' }, new Date('2026-01-01T10:00:00Z'));
  guardarPlanilha(db, [daUnidade], new Date('2026-01-02T10:00:00Z'));
  assert.equal(estadoDoSelo(listarSelos(db).itens, charque), 'prorrogado');
});

test('até a linha informada a prorrogação já está concluída, contando como no Excel', () => {
  const arquivo = planilha([
    linha(111, 'AAA', 'Pedido CXS 1', 'Prorrogação'), // linha 2
    ['', ''], // linha 3, em branco
    linha(112, 'AAA', 'Pedido CXS 2', 'Prorrogação'), // linha 4
    linha(113, 'AAA', 'Pedido CXS 3', 'Prorrogação'), // linha 5
  ]);
  const estados = (ate?: number) => lerPlanilhaDevolucoes(arquivo, ate).itens.map((i) => i.estado);
  assert.deepEqual(estados(4), ['prorrogado', 'prorrogado', 'pendente']);
  assert.deepEqual(estados(), ['pendente', 'pendente', 'pendente']);
});

test('concluir no pedido fecha a pendência da planilha e do sistema', () => {
  const db = novoBanco();
  guardarPlanilha(db, [{ ...item, estado: 'pendente' }], new Date('2026-01-01T10:00:00Z'));
  registrarProrrogacao(db, registro, new Date('2026-01-02T10:00:00Z'));
  concluirProrrogacao(db, { tipo: 'CXS', numero: '9001', rota: 'AAA' }, new Date('2026-01-03T10:00:00Z'));
  assert.equal(estadoDoSelo(listarSelos(db).itens, pedido), 'prorrogado');
});

test('pedido só do sistema continua com selo depois de concluído, e um novo registro reabre', () => {
  const db = novoBanco();
  registrarProrrogacao(db, registro, new Date('2026-01-01T10:00:00Z'));
  concluirProrrogacao(db, { tipo: 'CXS', numero: '9001', rota: 'AAA' }, new Date('2026-01-02T10:00:00Z'));
  assert.equal(estadoDoSelo(listarSelos(db).itens, pedido), 'prorrogado');
  registrarProrrogacao(db, { ...registro, etapa: 'chamado' }, new Date('2026-01-03T10:00:00Z'));
  assert.equal(estadoDoSelo(listarSelos(db).itens, pedido), 'pendente');
});

test('concluir exige um pedido válido', () => {
  assert.throws(() => concluirProrrogacao(novoBanco(), { tipo: 'PCS', numero: '1', rota: 'A' }), { status: 400 });
  assert.throws(() => concluirProrrogacao(novoBanco(), { tipo: 'CXS', numero: '', rota: 'A' }), { status: 400 });
});

const cxs = { tipo: 'CXS', numero: '9001', rota: 'AAA' };
const selo = (db: ReturnType<typeof novoBanco>) => estadoDoSelo(listarSelos(db).itens, pedido);
const dia = (d: number) => new Date(`2026-02-0${d}T10:00:00Z`);

test('voltar uma prorrogação concluída a reabre, mesmo vinda da planilha', () => {
  const db = novoBanco();
  guardarPlanilha(db, [item], dia(1));
  marcarEtapa(db, { ...cxs, feitas: 2 }, 'maria', dia(2));
  assert.equal(selo(db), 'pendente');
  marcarEtapa(db, { ...cxs, feitas: 4 }, 'maria', dia(3));
  assert.equal(selo(db), 'prorrogado');
  assert.deepEqual(marcaDoPedido(db, cxs), { feitas: 4, em: dia(3).toISOString(), por: 'maria' });
});

test('marcar à mão liga o selo; desfazer num pedido sem nada tira', () => {
  const db = novoBanco();
  marcarEtapa(db, { ...cxs, feitas: 1 }, 'maria', dia(1));
  assert.equal(selo(db), 'pendente');
  marcarEtapa(db, { ...cxs, feitas: 0 }, 'maria', dia(2));
  assert.equal(selo(db), null);
});

test('voltar até o começo mantém o selo de quem tem prorrogação registrada', () => {
  const db = novoBanco();
  registrarProrrogacao(db, registro, dia(1));
  marcarEtapa(db, { ...cxs, feitas: 0 }, 'maria', dia(2));
  assert.equal(selo(db), 'pendente');
});

test('o botão de concluir antigo conta como marca e uma marca posterior vence', () => {
  const db = novoBanco();
  registrarProrrogacao(db, registro, dia(1));
  concluirProrrogacao(db, cxs, dia(2));
  assert.equal(marcaDoPedido(db, cxs)?.feitas, 4);
  marcarEtapa(db, { ...cxs, feitas: 3 }, 'maria', dia(3));
  assert.equal(selo(db), 'pendente');
});

test('etapa inválida é recusada', () => {
  for (const feitas of [-1, 5, 1.5, 'x']) {
    assert.throws(() => marcarEtapa(novoBanco(), { ...cxs, feitas }, 'maria'), { status: 400 });
  }
});
