import assert from 'node:assert/strict';
import { test } from 'node:test';
import { avisarAgendamento } from '../server/notificacoes/avisoAgendamento.js';

type Dados = { titulo: string; mensagem: string; equipes: string[]; rota: string };
const HOJE = '2026-12-09';
const entrega = (name: string, extra: Record<string, unknown> = {}) => ({ name, scheduledAt: null, status: 'pendente', ...extra });
const pedido = (extra: Record<string, unknown> = {}) => ({
  type: 'CXS',
  number: 4821,
  deliveryDate: '2026-12-12',
  deliveries: [entrega('SUPERSHOW ATACADISTA'), entrega('MIRASSOL ATACADO')],
  ...extra,
});
const espiao = () => {
  const chamadas: Dados[] = [];
  return { chamadas, criar: (d: Dados) => void chamadas.push(d) };
};

test('pedido novo com clientes da lista avisa a logística', () => {
  const { chamadas, criar } = espiao();
  assert.equal(avisarAgendamento(pedido(), { hoje: HOJE, criar }), true);
  assert.equal(chamadas[0].titulo, 'Pedido 4821 (caixaria): agendar SUPERSHOW ATACADISTA e MIRASSOL ATACADO');
  assert.deepEqual(chamadas[0].equipes, ['logistica']);
  assert.equal(chamadas[0].rota, 'cargas');
});

test('muitos clientes viram "+N" e o título cabe em 160 caracteres', () => {
  const { chamadas, criar } = espiao();
  const nomes = ['MAR VERMELHO ATACADISTA DE ALIMENTOS LTDA', 'SUPERCOP ATACADO', 'CEREALISTA QUEIROZ CD', 'AGIL DIST ALIMENTOS SAO GONCALO'];
  avisarAgendamento(pedido({ type: 'SPG', deliveries: nomes.map((n) => entrega(n)) }), { hoje: HOJE, criar });
  assert.match(chamadas[0].titulo, /\(SPG\): agendar .+, .+ \+2$/);
  assert.ok(chamadas[0].titulo.length <= 160);
  assert.equal(chamadas[0].mensagem.split('\n').length, 4);
});

test('não avisa pedido de osso, sem cliente da lista, já agendado, finalizado, antigo ou sem data', () => {
  const casos = [
    pedido({ type: 'PCS' }),
    pedido({ deliveries: [entrega('CLIENTE QUALQUER')] }),
    pedido({ deliveries: [entrega('SUPERSHOW ATACADISTA', { scheduledAt: '2026-12-11' })] }),
    pedido({ deliveries: [entrega('SUPERSHOW ATACADISTA', { status: 'entregue' })] }),
    pedido({ deliveryDate: '2026-12-08' }),
    pedido({ deliveryDate: null }),
  ];
  for (const caso of casos) {
    const { chamadas, criar } = espiao();
    assert.equal(avisarAgendamento(caso, { hoje: HOJE, criar }), false);
    assert.equal(chamadas.length, 0);
  }
});

test('falha ao criar a notificação não derruba a importação', () => {
  const criar = () => {
    throw new Error('banco indisponível');
  };
  const original = console.error;
  console.error = () => {};
  try {
    assert.equal(avisarAgendamento(pedido(), { hoje: HOJE, criar }), false);
  } finally {
    console.error = original;
  }
});
