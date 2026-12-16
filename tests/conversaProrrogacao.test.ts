import assert from 'node:assert/strict';
import { test } from 'node:test';
import { montarChamado } from '../src/cargas/chamadoProrrogacao.ts';
import { buscaNoGmail, htmlDaMensagem, respostaRegistrada } from '../src/cargas/conversaProrrogacao.ts';

const registro = (over: Record<string, unknown> = {}) => ({
  etapa: 'pedido' as const,
  situacao: 'respondida' as const,
  notas: ['100001'],
  remetente: 'Fulano de Tal <fulano@exemplo.com>',
  respondidaEm: '2026-12-15T19:30:00.000Z',
  ...over,
});

test('acha quem respondeu o pedido de prorrogação da nota, a resposta mais nova', () => {
  const antiga = registro({ remetente: 'outro@exemplo.com', respondidaEm: '2026-12-10T12:00:00.000Z' });
  assert.deepEqual(respostaRegistrada([antiga, registro()], ['100001']), { nome: 'Fulano de Tal', data: '2026-12-15' });
  assert.equal(respostaRegistrada([registro({ remetente: 'ana.souza@exemplo.com' })], ['100001'])?.nome, 'Ana Souza');
});

test('ignora outra nota, outra etapa, sem resposta ou sem remetente', () => {
  for (const over of [{ notas: ['200002'] }, { etapa: 'chamado' }, { situacao: 'aguardando' }, { remetente: null }]) {
    assert.equal(respostaRegistrada([registro(over)], ['100001']), null);
  }
});

test('pesquisa no Gmail a conversa pelo número da nota no assunto', () => {
  assert.equal(decodeURIComponent(buscaNoGmail(['100001']).split('#search/')[1]), 'subject:100001');
  assert.equal(decodeURIComponent(buscaNoGmail(['100001', '100002']).split('#search/')[1]), '{subject:100001 subject:100002}');
});

test('a mensagem copiada leva a tabela e escapa o texto', () => {
  const html = htmlDaMensagem('LOJA <A> & B\nValor | Data Vencimento\n10,00 | 05/12/2026\n\nFim');
  assert.match(html, /LOJA &lt;A&gt; &amp; B/);
  assert.match(html, /<table[^>]*><tr><td[^>]*>Valor<\/td><td[^>]*>Data Vencimento<\/td><\/tr><tr><td[^>]*>10,00<\/td>/);
  assert.equal(html.match(/<table/g)?.length, 1);
});

const dados = { apelido: 'LOJA', cliente: 'LOJA LTDA', codigo: '', notas: [], dias: 7, tipo: 'CXS', numero: 1, unidade: 'MRB', assinatura: 'X' };

test('o chamado cita quem autorizou só quando informado', () => {
  assert.match(montarChamado(dados).corpo, /conforme autorizado vide e-mail anexo/);
  assert.match(
    montarChamado({ ...dados, autorizacao: { nome: 'Fulano', data: '2026-12-15' } }).corpo,
    /conforme autorizado por Fulano em 15\/12\/2026 vide e-mail anexo/,
  );
});
