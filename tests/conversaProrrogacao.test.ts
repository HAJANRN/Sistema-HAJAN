import assert from 'node:assert/strict';
import { test } from 'node:test';
import { montarChamado, unidadeDoPedido } from '../src/cargas/chamadoProrrogacao.ts';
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
  assert.match(html, /<table[^>]*><tr><th[^>]*>Valor<\/th><th[^>]*>Data Vencimento<\/th><\/tr><tr><td[^>]*>10,00<\/td>/);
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

test('o chamado lista o cliente e cada nota com a sua tabela', () => {
  const parcelas = [{ valor: 1460.05, vencimento: '2026-12-18' }];
  const { corpo } = montarChamado({ ...dados, codigo: '999', dias: 17, notas: [{ nota: '1', parcelas }, { nota: '2', parcelas }] });
  assert.match(corpo, /\n• \(LOJA LTDA – 999\) \(Vide Anexo – Formulário Prorrogação\)\n\n◦ NF JBS 1 \(Pedido CXS nº 1 MRB\)\nValor \|/);
  assert.match(corpo, /\n1\.460,05 \| 18\/12\/2026 \| 17 \| 04\/01\/2027\n\n◦ NF JBS 2 /);
});

test('na mensagem colada os marcadores viram lista e a tabela fica recuada, com cabeçalho em negrito', () => {
  const html = htmlDaMensagem('• Cliente\n\n◦ NF 1\nValor | Vencimento | dias | Nova\n10,00 | a | 17 | b\n\n◦ NF 2\nValor | Vencimento | dias | Nova\n20,00 | a | 17 | b\n\nFim');
  assert.match(html, /<ul[^>]*><li><strong>Cliente<\/strong><\/li><\/ul>/);
  assert.equal(html.match(/<ul style="list-style-type:circle/g)?.length, 2);
  assert.equal(html.match(/<table style="[^"]*margin-left:/g)?.length, 2);
  assert.match(html, /<tr><th[^>]*>Valor<\/th>.*?<\/tr><tr><td[^>]*>10,00<\/td><td[^>]*>a<\/td><td[^>]*text-align:center[^>]*>17<\/td>/);
});

test('a unidade é a do pedido; no charque, a lembrada ou LIN/LIF', () => {
  assert.equal(unidadeDoPedido('CXS', 'CGR', 'LIN/LIF'), 'CGR');
  assert.equal(unidadeDoPedido('SPG', 'CGS', null), 'CGS');
  assert.equal(unidadeDoPedido('CHQ', 'RN', 'SPA'), 'SPA');
  assert.equal(unidadeDoPedido('CHQ', 'RN', null), 'LIN/LIF');
});

test('a prévia vai para a tela: nome ou texto digitado não vira tag', () => {
  const mau = '<img src=x onerror=alert(1)>';
  const html = htmlDaMensagem(`• ${mau}\n◦ ${mau}\nValor | ${mau}\n${mau}`);
  assert.ok(!html.includes('<img'));
  assert.equal(html.split('&lt;img').length - 1, 4);
});
