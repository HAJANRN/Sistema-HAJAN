import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  alertaTitulo,
  atrasada,
  diasParada,
  diferencaAprovado,
  ETAPAS,
  percentualQuebra,
  proximaEtapa,
  quebraTolerada,
  resumoPainel,
  TIPOS,
} from '../src/anomalias/regras.ts';
import type { Anomalia } from '../src/anomalias/regras.ts';

const base: Anomalia = {
  id: 1,
  nf: '1001',
  cliente: 'Cliente Fictício Ltda',
  planta: 'Planta Teste',
  placa: 'AAA0A00',
  motorista: 'Motorista Teste',
  rota: 'Rota Teste',
  tipo: 'quebra_peso',
  peso_faturado: 1000,
  peso_faltante: 15,
  valor_faturado: 5000,
  valor_pedido: 500,
  valor_aprovado: null,
  ce: '',
  ra: '',
  ap: '',
  vencimento_titulo: '',
  etapa: 'aviso',
  datas: { aviso: '2026-12-06T00:00:00Z' },
  motivo_cancelamento: '',
  observacoes: '',
  criado_em: '2026-12-06T00:00:00Z',
};

test('% de quebra', () => {
  assert.equal(percentualQuebra(1000, 15), 1.5);
  assert.equal(percentualQuebra(0, 15), null);
  assert.equal(quebraTolerada(0.8), true);
  assert.equal(quebraTolerada(1.5), false);
  assert.equal(quebraTolerada(null), false);
});

test('% de quebra nunca vira Infinity ou NaN com peso faturado vazio ou inválido', () => {
  assert.equal(percentualQuebra(0, 0), null);
  assert.equal(percentualQuebra(-5, 10), null);
  assert.equal(percentualQuebra(Number.NaN, 10), null);
  assert.equal(percentualQuebra(1000, Number.NaN), null);
  assert.equal(percentualQuebra(null as unknown as number, 10), null);
  assert.equal(percentualQuebra(undefined as unknown as number, 10), null);
});

test('etapas em ordem', () => {
  assert.equal(proximaEtapa('aviso'), 'ce_enviada');
  assert.equal(proximaEtapa('boleto_enviado'), 'encerrada');
  assert.equal(proximaEtapa('encerrada'), null);
  assert.equal(proximaEtapa('cancelada'), null);
  assert.deepEqual(ETAPAS, [
    'aviso',
    'ce_enviada',
    'ra_recebida',
    'ap_recebida',
    'desconto_solicitado',
    'boleto_enviado',
    'encerrada',
  ]);
  assert.equal(TIPOS.length, 7);
});

test('atraso respeita prazo e ignora prazo nulo', () => {
  const agora = new Date('2026-12-07T12:00:00Z');
  const a: Anomalia = { ...base, etapa: 'aviso', datas: { aviso: '2026-12-06T00:00:00Z' } };
  assert.equal(diasParada(a, agora), 1);
  assert.equal(atrasada(a, { aviso: 24 }, agora), true);
  assert.equal(
    atrasada({ ...a, etapa: 'ra_recebida', datas: { ra_recebida: '2026-11-01T00:00:00Z' } }, { ra_recebida: null }, agora),
    false,
  );
});

test('prazo nulo ou ausente mostra dias parada mas nunca fica atrasada', () => {
  const agora = new Date('2026-12-07T12:00:00Z');
  const a: Anomalia = { ...base, etapa: 'ap_recebida', datas: { ap_recebida: '2026-11-01T00:00:00Z' } };
  assert.equal(diasParada(a, agora), 36);
  assert.equal(atrasada(a, { ap_recebida: null }, agora), false);
  assert.equal(atrasada(a, {}, agora), false);
});

test('dentro do prazo, encerrada, cancelada ou sem data não ficam atrasadas', () => {
  const agora = new Date('2026-12-07T12:00:00Z');
  const recente: Anomalia = { ...base, etapa: 'aviso', datas: { aviso: '2026-12-07T06:00:00Z' } };
  assert.equal(atrasada(recente, { aviso: 24 }, agora), false);
  assert.equal(diasParada(recente, agora), 0);
  const semData: Anomalia = { ...base, etapa: 'aviso', datas: {} };
  assert.equal(diasParada(semData, agora), 0);
  assert.equal(atrasada(semData, { aviso: 24 }, agora), false);
  const encerrada: Anomalia = { ...base, etapa: 'encerrada', datas: { encerrada: '2026-01-01T00:00:00Z' } };
  assert.equal(atrasada(encerrada, { encerrada: 1 }, agora), false);
  const cancelada: Anomalia = { ...base, etapa: 'cancelada', datas: { aviso: '2026-01-01T00:00:00Z' } };
  assert.equal(atrasada(cancelada, { aviso: 1 }, agora), false);
});

test('alerta de título', () => {
  const agora = new Date('2026-12-07T12:00:00Z');
  assert.equal(alertaTitulo({ ...base, etapa: 'ap_recebida', vencimento_titulo: '2026-12-09' }, 3, agora), true);
  assert.equal(alertaTitulo({ ...base, etapa: 'boleto_enviado', vencimento_titulo: '2026-12-09' }, 3, agora), false);
  assert.equal(alertaTitulo({ ...base, etapa: 'ap_recebida', vencimento_titulo: '' }, 3, agora), false);
  assert.equal(alertaTitulo({ ...base, etapa: 'cancelada', vencimento_titulo: '2026-12-08' }, 3, agora), false);
});

test('alerta de título: limites, vencido e inválido', () => {
  const agora = new Date('2026-12-07T12:00:00Z');
  const a: Anomalia = { ...base, etapa: 'aviso' };
  assert.equal(alertaTitulo({ ...a, vencimento_titulo: '2026-12-10' }, 3, agora), true);
  assert.equal(alertaTitulo({ ...a, vencimento_titulo: '2026-12-11' }, 3, agora), false);
  assert.equal(alertaTitulo({ ...a, vencimento_titulo: '2026-12-01' }, 3, agora), true);
  assert.equal(alertaTitulo({ ...a, vencimento_titulo: 'lixo' }, 3, agora), false);
  assert.equal(alertaTitulo({ ...a, etapa: 'encerrada', vencimento_titulo: '2026-12-08' }, 3, agora), false);
  assert.equal(alertaTitulo({ ...a, etapa: 'desconto_solicitado', vencimento_titulo: '2026-12-08' }, 3, agora), true);
});

test('diferença pedido × aprovado', () => {
  assert.equal(diferencaAprovado({ ...base, valor_pedido: 500, valor_aprovado: 420 }), -80);
  assert.equal(diferencaAprovado({ ...base, valor_pedido: 500, valor_aprovado: null }), null);
});

test('resumoPainel soma parado, tempo médio e mês de aprovação', () => {
  // Arrange
  const encerrada: Anomalia = {
    ...base, id: 1, etapa: 'encerrada', valor_pedido: 100, valor_aprovado: 80,
    datas: {
      aviso: '2026-12-01T00:00:00Z', ce_enviada: '2026-12-01T12:00:00Z',
      ap_recebida: '2026-12-03T00:00:00Z', encerrada: '2026-12-04T00:00:00Z',
    },
  };
  const cancelada: Anomalia = { ...base, id: 2, etapa: 'cancelada', valor_pedido: 999, motivo_cancelamento: 'erro' };
  const raRecebida: Anomalia = {
    ...base, id: 3, tipo: 'qualidade', etapa: 'ra_recebida', valor_pedido: null, valor_faturado: 700,
    datas: { aviso: '2026-11-20T00:00:00Z', ce_enviada: '2026-11-21T00:00:00Z', ra_recebida: '2026-11-22T00:00:00Z', ap_recebida: '2026-11-25T00:00:00Z' },
  };
  const agora = new Date('2026-12-07T10:00:00Z');

  // Act
  const r = resumoPainel([encerrada, cancelada, raRecebida], agora);

  // Assert
  assert.equal(r.paradoPorEtapa.ra_recebida, 700);
  assert.equal(r.paradoPorEtapa.encerrada, 0);
  assert.equal(r.paradoPorTipo.qualidade, 700);
  assert.equal(r.paradoPorTipo.quebra_peso, 0);
  assert.equal(r.tempoMedioHorasPorEtapa.aviso, (12 + 24) / 2);
  assert.equal(r.tempoMedioHorasPorEtapa.ce_enviada, 24);
  assert.equal(r.tempoMedioHorasPorEtapa.ra_recebida, 72);
  assert.equal(r.tempoMedioHorasPorEtapa.boleto_enviado, undefined);
  assert.equal(r.pedidoMes, 100);
  assert.equal(r.aprovadoMes, 80);
});

test('resumoPainel soma pedido/aprovado só onde os dois existem e usa o mês de Brasília', () => {
  const agora = new Date('2026-12-31T23:30:00-03:00');
  const completo: Anomalia = { ...base, id: 1, valor_pedido: 100, valor_aprovado: 90, datas: { ap_recebida: '2026-12-31T23:30:00-03:00' } };
  const semAprovado: Anomalia = { ...base, id: 2, valor_pedido: 50, valor_aprovado: null, datas: { ap_recebida: '2026-12-10T12:00:00Z' } };
  const outroMes: Anomalia = { ...base, id: 3, valor_pedido: 70, valor_aprovado: 70, datas: { ap_recebida: '2026-11-10T12:00:00Z' } };

  const r = resumoPainel([completo, semAprovado, outroMes], agora);

  assert.equal(r.pedidoMes, 100);
  assert.equal(r.aprovadoMes, 90);
});

test('alertaTitulo usa o dia de Brasília', () => {
  const agora = new Date('2026-12-08T01:00:00Z'); // 07/12 22:00 em Brasília
  assert.equal(alertaTitulo({ ...base, etapa: 'ap_recebida', vencimento_titulo: '2026-12-10' }, 3, agora), true);
  assert.equal(alertaTitulo({ ...base, etapa: 'ap_recebida', vencimento_titulo: '2026-12-11' }, 3, agora), false);
});
