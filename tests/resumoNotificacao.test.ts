import assert from 'node:assert/strict';
import { test } from 'node:test';
import { acharPedido, juntarAvisos, resumirNotificacao } from '../src/notificacoes/resumo.ts';
import { entrega, pedido } from './fixturasCargas.ts';

const aviso = {
  titulo: 'Pedido 42 (caixaria): agendar LOJA UM, LOJA DOIS +1',
  mensagem: 'LOJA UM\nLOJA UM\nLOJA DOIS\nLOJA TRES',
};

test('o aviso de agendamento vira um resumo curto: o que fazer, qual pedido e quem', () => {
  assert.deepEqual(resumirNotificacao(aviso), {
    titulo: 'Agendar entrega',
    detalhe: 'LOJA UM +2',
    pedido: { tipo: 'CXS', numero: 42 },
    nomes: ['LOJA UM', 'LOJA DOIS', 'LOJA TRES'],
  });
});

test('outro tipo de aviso mantém o título e só a primeira linha', () => {
  assert.deepEqual(resumirNotificacao({ titulo: 'Manutenção hoje', mensagem: 'Às 18h.\nDetalhes...' }), {
    titulo: 'Manutenção hoje', detalhe: 'Às 18h.', pedido: null, nomes: [],
  });
});

test('acha o pedido certo entre os de mesmo número', () => {
  const lista = [
    pedido({ id: 'velho', number: 42, deliveryDate: '2026-01-05', deliveries: [entrega({ name: 'OUTRA' })] }),
    pedido({ id: 'dele', number: 42, deliveryDate: '2026-02-05', deliveries: [entrega({ name: 'LOJA UM' })] }),
    pedido({ id: 'novo', number: 42, deliveryDate: '2026-03-05', deliveries: [entrega({ name: 'OUTRA' })] }),
    pedido({ id: 'charque', number: 42, type: 'CHQ', deliveries: [entrega({ name: 'LOJA UM' })] }),
  ];
  assert.equal(acharPedido(lista, { tipo: 'CXS', numero: 42 }, ['LOJA UM'])?.id, 'dele');
  // sem nome que bata, vale o de entrega mais recente
  assert.equal(acharPedido(lista, { tipo: 'CXS', numero: 42 }, [])?.id, 'novo');
  assert.equal(acharPedido(lista, { tipo: 'CXS', numero: 99 }, []), undefined);
});

test('avisos repetidos do mesmo pedido viram um só, o mais novo', () => {
  const n = (id: number, titulo: string, lida = false) => ({ id, titulo, mensagem: '', rota: 'cargas', criadaEm: '', lida });
  const juntos = juntarAvisos([
    n(3, 'Pedido 42 (caixaria): agendar LOJA', true), n(2, 'Outro aviso'), n(1, 'Pedido 42 (caixaria): agendar LOJA'),
  ]);
  assert.deepEqual(juntos.map((a) => [a.id, a.ids, a.lida]), [[3, [3, 1], false], [2, [2], false]]);
});

test('o prefixo ESC do representante some do nome mostrado, mas não do usado na busca', () => {
  const r = resumirNotificacao({ titulo: aviso.titulo, mensagem: 'ESC JBS - Fulano (0) LOJA FINAL' });
  assert.equal(r.detalhe, 'LOJA FINAL');
  assert.deepEqual(r.nomes, ['ESC JBS - Fulano (0) LOJA FINAL']);
});

test('o aviso de prorrogação respondida ou sem resposta abre o pedido', () => {
  assert.deepEqual(resumirNotificacao({ titulo: 'Pedido 42 (charque): prorrogação respondida', mensagem: 'fulano@example.com\nRe: NF 1234' }), {
    titulo: 'Prorrogação respondida', detalhe: 'fulano@example.com +1', pedido: { tipo: 'CHQ', numero: 42 }, nomes: ['fulano@example.com', 'Re: NF 1234'],
  });
  const semResposta = resumirNotificacao({ titulo: 'Pedido 7 (SPG): prorrogação sem resposta', mensagem: 'Cliente Teste\n2 dias desde o envio' });
  assert.equal(semResposta.titulo, 'Prorrogação sem resposta');
  assert.deepEqual(semResposta.pedido, { tipo: 'SPG', numero: 7 });
});
