import assert from 'node:assert/strict';
import { test } from 'node:test';
import { clienteDaLoja } from '../src/montagem/clienteDaLoja.ts';

const clientes = [
  { codigo: '162998', nome: 'COM. QUEIROZ & CIA (162998)', cidade: 'MOSSORÓ' },
  { codigo: '2058597', nome: 'COM. QUEIROZ & CIA FILIAL (2058597)', cidade: 'MOSSORÓ' },
  { codigo: '3613272', nome: 'ÁGIL DIST ALIMENTOS SÃO GONÇALO (3613272)', cidade: 'MACAÍBA' },
  { codigo: '1', nome: 'REDE DUPLA (1)', cidade: 'NATAL' },
  { codigo: '2', nome: 'REDE DUPLA (2)', cidade: 'NATAL' },
];
const loja = (nome: string, extra: { codigo?: string; cidade?: string } = {}) => ({
  chave: nome.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim(),
  nome,
  codigo: extra.codigo ?? null,
  cidade: extra.cidade ?? null,
});
const achar = (l: ReturnType<typeof loja>, lembrado?: string) => clienteDaLoja(l, clientes, lembrado)?.nome ?? null;

test('apelido entre parênteses não impede achar o cliente da mesma cidade', () => {
  assert.equal(achar(loja('COM. QUEIROZ & CIA (Santa Delmira)', { cidade: 'MOSSORO' })), 'COM. QUEIROZ & CIA (162998)');
});

test('com apelido, cidade diferente não sugere ninguém', () => {
  assert.equal(achar(loja('COM. QUEIROZ & CIA (Santa Delmira)', { cidade: 'NATAL' })), null);
});

test('dois clientes com o mesmo nome não são escolhidos no chute', () => {
  assert.equal(achar(loja('REDE DUPLA', { cidade: 'NATAL' })), null);
});

test('nome que só começa igual não casa', () => {
  assert.equal(achar(loja('ÁGIL DIST ALIMENTOS MACAIBA', { cidade: 'MACAÍBA' })), null);
});

test('código da entrega vale antes do nome', () => {
  assert.equal(achar(loja('qualquer nome', { codigo: '2' })), 'REDE DUPLA (2)');
});

test('cliente já escolhido para a loja em outra montagem é lembrado', () => {
  assert.equal(achar(loja('ÁGIL DIST ALIMENTOS MACAIBA'), 'ÁGIL DIST ALIMENTOS SÃO GONÇALO (3613272)'), 'ÁGIL DIST ALIMENTOS SÃO GONÇALO (3613272)');
});

test('cliente lembrado que saiu do cadastro é ignorado', () => {
  assert.equal(achar(loja('REDE DUPLA'), 'SUMIU (9)'), null);
});
