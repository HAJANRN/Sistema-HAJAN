import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  carimbo,
  carimbarLinhasNovas,
  linhaHistorico,
  mudancasEntrega,
  mudancasPedido,
} from '../server/historicoPedido.js';

// 17:20 UTC = 14:20 em Brasília
const AGORA = new Date('2026-12-07T17:20:00Z');

test('carimbo usa o horário de Brasília e o autor', () => {
  assert.equal(carimbo(AGORA, 'escritorio'), '07/12/2026 14:20 · escritorio');
  assert.equal(carimbo(new Date('2026-12-08T01:05:00Z'), ''), '07/12/2026 22:05 · sem login');
  assert.equal(linhaHistorico('Placas alteradas', AGORA, 'ana'), '07/12/2026 14:20 · ana · Placas alteradas');
});

test('só as linhas novas digitadas ganham carimbo', () => {
  const antes = '05/12/2026 08:00 · ana · Cliente pediu reentrega';
  const novo = `${antes}\nLigar amanhã para o comprador\n\n`;
  assert.equal(
    carimbarLinhasNovas(antes, novo, AGORA, 'bia'),
    `${antes}\n07/12/2026 14:20 · bia · Ligar amanhã para o comprador`,
  );
  assert.equal(carimbarLinhasNovas(antes, '   ', AGORA, 'bia'), null);
});

test('linha antiga editada vira nova e fica registrado quem mudou', () => {
  const antes = '05/12/2026 08:00 · ana · Cliente pediu reentrega';
  const editado = 'Cliente pediu reentrega na sexta';
  assert.equal(carimbarLinhasNovas(antes, editado, AGORA, 'bia'), `07/12/2026 14:20 · bia · ${editado}`);
});

test('mudanças da entrega viram frases curtas', () => {
  const antes = { status: 'pendente', observation: null, reason: null, note: null, scheduled_at: null, resale: null, resale_date: null, lombador: null };
  const depois = { ...antes, status: 'entregue', observation: 'Descarga às 9h', scheduled_at: '2026-12-09', lombador: 1 };
  assert.deepEqual(mudancasEntrega(antes, depois, 2, 'CLIENTE TESTE'), [
    'Entrega 2 (CLIENTE TESTE): pendente → entregue',
    'Entrega 2 (CLIENTE TESTE): observação "Descarga às 9h"',
    'Entrega 2 (CLIENTE TESTE): agendamento — → 09/12/2026',
    'Entrega 2 (CLIENTE TESTE): lombador — → sim',
  ]);
  assert.deepEqual(mudancasEntrega(antes, { ...antes }, 2, 'X'), []);
});

test('mudanças de placas e instrução do pedido', () => {
  assert.deepEqual(mudancasPedido({ plates: 'AAA1B22', branch_instruction: null }, { plates: 'BBB2C33', branchInstruction: '362688' }), [
    'Placas: "AAA1B22" → "BBB2C33"',
    'Instrução da filial: "—" → "362688"',
  ]);
  assert.deepEqual(mudancasPedido({ plates: 'AAA1B22', branch_instruction: 'X' }, { plates: 'AAA1B22' }), []);
});

test('mudança da data-base é registrada e limpar o ajuste restaura a data da planilha', () => {
  const antes = {
    delivery_date: '2026-12-15',
    delivery_date_override: null,
  };
  assert.deepEqual(mudancasPedido(antes, { deliveryDate: '2026-12-21' }), [
    'Data-base da entrega: 15/12/2026 → 21/12/2026',
  ]);
  assert.deepEqual(
    mudancasPedido(
      { ...antes, delivery_date_override: '2026-12-21' },
      { deliveryDate: null },
    ),
    ['Data-base da entrega: 21/12/2026 → 15/12/2026'],
  );
});

test('tela lê o histórico do mais novo para o mais antigo e marca o automático', async () => {
  const { lerHistorico } = await import('../src/screens/historicoTexto.ts');
  const texto = 'Anotação solta\n07/12/2026 14:20 · ana · Ligar para o comprador\n07/12/2026 14:30 · ana · Entrega 1 (X): pendente → entregue';
  const [auto, manual, solta] = lerHistorico(texto);
  assert.equal(auto.automatico, true);
  assert.equal(manual.autor, 'ana');
  assert.equal(manual.hora, '14:20');
  assert.equal(manual.texto, 'Ligar para o comprador');
  assert.equal(solta.data, null);
  assert.deepEqual(lerHistorico(null), []);
});

test('anotação da lista vira frase, e removida também', () => {
  const antes = { status: 'pendente', list_note: null };
  assert.deepEqual(mudancasEntrega(antes, { ...antes, list_note: 'doca 2' }, 3, 'LOJA'), ['Entrega 3 (LOJA): anotação da lista "doca 2"']);
  assert.deepEqual(mudancasEntrega({ ...antes, list_note: 'doca 2' }, antes, 3, 'LOJA'), ['Entrega 3 (LOJA): anotação da lista removida']);
});
