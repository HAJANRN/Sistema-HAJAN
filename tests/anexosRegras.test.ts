import assert from 'node:assert/strict';
import { test } from 'node:test';
import { REGRAS, escolherAnexos, normalizarNome } from '../server/email/anexosRegras.js';

const AUTENTICADA =
  'Authentication-Results: mx.google.com;\r\n       dkim=pass header.i=@friboi.com.br header.s=s1;\r\n       dmarc=pass (p=REJECT sp=REJECT dis=NONE) header.from=friboi.com.br';
const MEGA = 1024 * 1024;

const mensagem = (extra: Record<string, unknown> = {}, nomes: string[] = ['TABELA 14 a 18.12.xlsx'], tamanho = 50_000) => ({
  chave: 'm1',
  uid: 1,
  de: 'Fulano <fulano@friboi.com.br>',
  assunto: 'Tabela da semana',
  recebidaEm: new Date('2026-12-14T12:00:00Z'),
  autenticacao: AUTENTICADA,
  anexos: nomes.map((nome, i) => ({ parte: String(i + 2), nome, tamanho })),
  ...extra,
});
const tipos = (mensagens: unknown[], opcoes = {}) => escolherAnexos(mensagens as never, REGRAS, opcoes).map((c: { tipo: string }) => c.tipo);

test('tira acento, apóstrofo e caixa do nome', () => {
  assert.equal(normalizarNome("Posição de Título – AP´s d'agua"), 'POSICAO DE TITULO – APS DAGUA');
});

test('tabela de preços de um remetente da JBS vira "precos"', () => {
  assert.deepEqual(tipos([mensagem()]), ['precos']);
});

test('posição de títulos e AP´s casam pelo assunto POSIÇÃO TÍTULO', () => {
  const m = mensagem({ assunto: 'POSIÇÃO TÍTULO HAJAN' }, ['POSIÇÃO DE TÍTULO - HAJAN 18.12.xlsx', 'APS DISPONÍVEIS 18.12.xlsx']);
  assert.deepEqual(tipos([m]).sort(), ['ap', 'titulos']);
});

test('RA casa pelo assunto RAs Assinatura', () => {
  assert.deepEqual(tipos([mensagem({ assunto: 'RAs Assinatura 18/12' }, ['RA AGUARDANDO ASSINATURA 18.12.xlsx'])]), ['ra']);
});

test('faturamento casa sem exigir assunto', () => {
  assert.deepEqual(tipos([mensagem({ assunto: 'qualquer coisa' }, ['FATURAMENTO HAJAN 21.12.xlsx'])]), ['faturamento']);
});

test('assunto errado não casa os arquivos que exigem assunto', () => {
  assert.deepEqual(tipos([mensagem({ assunto: 'bom dia' }, ['RA AGUARDANDO ASSINATURA 18.12.xlsx'])]), []);
});

test('remetente de outro domínio não casa', () => {
  assert.deepEqual(tipos([mensagem({ de: 'x@outra.com.br' })]), []);
});

test('com remetente de preços definido, só o endereço exato casa', () => {
  const opcoes = { precosRemetente: 'tabelas@friboi.com.br' };
  assert.deepEqual(tipos([mensagem()], opcoes), []);
  assert.deepEqual(tipos([mensagem({ de: 'Tabelas <TABELAS@friboi.com.br>' })], opcoes), ['precos']);
});

test('arquivo que não é xlsx ou passa de 20 MB não casa', () => {
  assert.deepEqual(tipos([mensagem({}, ['TABELA 14.xls'])]), []);
  assert.deepEqual(tipos([mensagem({}, ['TABELA 14.xlsx'], 21 * MEGA)]), []);
});

test('remetente sem autenticação do Gmail não casa', () => {
  assert.deepEqual(tipos([mensagem({ autenticacao: '' })]), []);
  assert.deepEqual(tipos([mensagem({ autenticacao: 'Authentication-Results: mx.google.com; dkim=fail header.i=@friboi.com.br; dmarc=fail header.from=friboi.com.br' })]), []);
});

test('duas mensagens do mesmo tipo: vale só a mais recente', () => {
  const velha = mensagem({ chave: 'velha', recebidaEm: new Date('2026-12-07T12:00:00Z') });
  const nova = mensagem({ chave: 'nova', uid: 2, recebidaEm: new Date('2026-12-14T12:00:00Z') });
  const candidatos = escolherAnexos([velha, nova] as never, REGRAS);
  assert.equal(candidatos.length, 1);
  assert.equal(candidatos[0].uid, 2);
  assert.equal(candidatos[0].chave, 'nova|TABELA 14 A 18.12.XLSX|50000');
});
