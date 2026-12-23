import assert from 'node:assert/strict';
import { test } from 'node:test';
import { filtrarLojas, lojasDoCadastro } from '../src/montagem/lojasDoCadastro.ts';

const cliente = (codigo: string, nome: string, cidade = 'NATAL') => ({ codigo, nome, cidade, uf: 'RN' });
const loja = (chave: string, nome: string, codigo: string | null = null) => ({
  chave,
  nome,
  cidade: 'NATAL',
  uf: 'RN',
  codigo,
  vezes: 3,
  ultimo_embarque: null,
  rotas: {},
  escritorio: false,
  posicao_media: null,
  peso_medio_kg: null,
  notas_com_peso: 0,
});

const clientes = [
  cliente('9000001', 'MERCADO TESTE (9000001)', 'MACAÍBA'),
  cliente('9000002', 'MERCADO TESTE LOJA 2 (9000002)'),
  cliente('9000003', 'MERCADO TESTE CENTRO (9000003)'),
  cliente('0', 'ESC JBS Natal (0)'),
];
const lojas = [loja('MERCADO TESTE LOJA 2', 'MERCADO TESTE LOJA 2'), loja('OUTRO NOME', 'OUTRO NOME', '9000003')];

test('cliente do cadastro sem PÇS aparece na busca, pronto para ir à carga', () => {
  const achados = lojasDoCadastro(clientes, lojas, 'mercado teste');
  assert.deepEqual(
    achados.map((a) => [a.loja.chave, a.loja.nome, a.loja.codigo, a.loja.cidade, a.loja.vezes, a.cliente]),
    [['MERCADO TESTE', 'MERCADO TESTE', '9000001', 'MACAÍBA', 0, 'MERCADO TESTE (9000001)']],
  );
});

test('busca por código e por cidade sem acento; escritório fica de fora', () => {
  assert.equal(lojasDoCadastro(clientes, lojas, '9000001').length, 1);
  assert.equal(lojasDoCadastro(clientes, lojas, 'macaiba').length, 1);
  assert.deepEqual(lojasDoCadastro(clientes, lojas, 'esc jbs'), []);
});

test('sem busca lista todos os clientes do cadastro que não estão no histórico, sem limite', () => {
  const muitos = Array.from({ length: 400 }, (_, i) => cliente(String(8000000 + i), `CLIENTE FICTICIO ${i} (${8000000 + i})`));
  assert.equal(lojasDoCadastro(muitos, [], '').length, 400);
  assert.deepEqual(
    lojasDoCadastro(clientes, lojas, '').map((a) => a.cliente),
    ['MERCADO TESTE (9000001)'],
  );
});

test('lojas com histórico também são achadas pelo código do cliente e sem acento', () => {
  const historico = [
    { ...loja('MERCADO TESTE LOJA 2', 'MERCADO TESTE LOJA 2'), cidade: 'MACAÍBA' },
    loja('OUTRO NOME', 'OUTRO NOME', '9000003'),
  ];
  // código do cadastro pela chave da loja (quando a entrega não trouxe o código)
  const codigoDa = (l: { chave: string; codigo: string | null }) => l.codigo ?? (l.chave === 'MERCADO TESTE LOJA 2' ? '9000002' : null);
  assert.deepEqual(filtrarLojas(historico, '9000002', codigoDa).map((l) => l.chave), ['MERCADO TESTE LOJA 2']);
  assert.deepEqual(filtrarLojas(historico, '9000003', codigoDa).map((l) => l.chave), ['OUTRO NOME']);
  assert.deepEqual(filtrarLojas(historico, 'macaiba', codigoDa).map((l) => l.chave), ['MERCADO TESTE LOJA 2']);
  assert.equal(filtrarLojas(historico, '', codigoDa).length, 2);
});

test('cliente novo com código de zeros provisório aparece; o "0" dos escritórios continua fora', () => {
  const clientes = [
    { codigo: '0000000', nome: 'MERCADO PROVISORIO (0000000)' },
    { codigo: '0', nome: 'JBS GPE (0)' },
  ];
  assert.deepEqual(lojasDoCadastro(clientes, [], '').map((x) => x.cliente), ['MERCADO PROVISORIO (0000000)']);
});
