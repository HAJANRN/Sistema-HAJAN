import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { entrega, pedido } from './fixturasCargas.ts';

const { avisarDadosFaturamento, QUEM_PEDE_OS_DADOS } = await import('../server/notificacoes/avisoDadosFaturamento.js' as string);
const { criarNotificacaoUmaVez, listarNotificacoes, prepararNotificacoes } = await import('../server/notificacoes/notificacoes.js' as string);

const nota = { number: '100', series: '1', date: '2026-12-20', client: 'LOJA UM', city: null, kg: 1, value: 1 };
const osso = pedido({ id: 'o', type: 'PCS', number: 77, route: 'RED', deliveries: [entrega({ name: 'LOJA UM', notasDrive: [nota] })] });

test('pedido de carne com osso faturado avisa só quem envia o e-mail, uma vez', () => {
  const db = prepararNotificacoes(new DatabaseSync(':memory:'));
  const criar = (chave: string, dados: object) => criarNotificacaoUmaVez(db, chave, dados);
  const ver = (usuario: string, papel: string) => listarNotificacoes(db, { papel, leitor: usuario, usuario }).itens;

  avisarDadosFaturamento([osso], criar);
  avisarDadosFaturamento([osso], criar);

  const dela = ver(QUEM_PEDE_OS_DADOS, 'logistica');
  assert.equal(QUEM_PEDE_OS_DADOS, 'eduarda.hajan');
  assert.equal(dela.length, 1);
  assert.equal(dela[0].titulo, 'PÇS 77 RED faturado: enviar o e-mail dos dados do faturamento');
  assert.equal(ver('outra.pessoa', 'logistica').length, 0);
  assert.equal(ver('outra.pessoa', 'administracao').length, 0);
});

test('não avisa o que já foi pedido nem o que não é carne com osso', () => {
  const avisos: string[] = [];

  avisarDadosFaturamento([{ ...osso, dadosFaturamentoEm: '2026-12-20' }, { ...osso, type: 'CXS' }], (chave: string) => avisos.push(chave));

  assert.deepEqual(avisos, []);
});
