import assert from 'node:assert/strict';
import { test } from 'node:test';
import { montarEmailProrrogacao, notasDoPedido } from '../src/cargas/emailProrrogacao.ts';
import { entrega, pedido } from './fixturasCargas.ts';

const dados = {
  apelido: 'LOJA EXEMPLO', cliente: 'LOJA EXEMPLO LTDA', codigo: '999111', cnpj: '11.222.333/0001-81',
  notas: ['100001'], dias: 6, tipo: 'CHQ', numero: 42, unidade: 'AAA/BBB',
};

test('monta o assunto e o corpo do modelo de prorrogação', () => {
  const { assunto, corpo } = montarEmailProrrogacao(dados);
  assert.equal(assunto, 'Prorrogação NF JBS 100001 (LOJA EXEMPLO – 999111)');
  assert.deepEqual(corpo.split('\n'), [
    'Prezados,',
    '',
    'Boa tarde! Entrega realizada c/ atraso, cliente solicita 06 dias, favor dar Ok:',
    '· LOJA EXEMPLO LTDA - 11.222.333/0001-81',
    'o NF JBS 100001 - Prorrogação 06 dias (Pedido CHQ 42 AAA/BBB)',
  ]);
});

test('uma linha por nota, saudação pela hora e sem sobras do que falta', () => {
  const { assunto, corpo } = montarEmailProrrogacao({ ...dados, notas: ['100001', '100002'], codigo: '', cnpj: '', unidade: '', dias: 10, hora: 9 });
  assert.equal(assunto, 'Prorrogação NF JBS 100001 / 100002 (LOJA EXEMPLO)');
  assert.match(corpo, /Bom dia! .*solicita 10 dias/);
  assert.match(corpo, /\n· LOJA EXEMPLO LTDA\no NF JBS 100001 - Prorrogação 10 dias \(Pedido CHQ 42\)\no NF JBS 100002 /);
});

test('as notas vêm do faturamento ou, sem ele, das notas do Drive', () => {
  const nota = { number: '7', series: '1', date: null, client: 'X', city: null, kg: 1, value: 1 };
  assert.deepEqual(notasDoPedido(pedido({ deliveries: [entrega({ notasDrive: [nota] }), entrega({ seq: 2, notasDrive: [nota] })] })), ['7']);
  assert.deepEqual(notasDoPedido(pedido({ deliveries: [entrega()] })), []);
});
