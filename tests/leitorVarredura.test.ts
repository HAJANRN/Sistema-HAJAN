import assert from 'node:assert/strict';
import { test } from 'node:test';

const { criarLeitorGmail } = await import('../server/email/leitorGmail.js' as string);

const msg = (n: number, dia: string) => ({ chave: `m${n}`, assunto: `CE ${n}/26`, recebidaEm: new Date(`2026-${dia}T12:00:00Z`) });

function leitor(mensagens: object[], aoReceber: (m: { chave: string }) => unknown[]) {
  const estado = { fechada: false, desde: null as Date | null };
  const caixa = {
    buscarDesde: async (d: Date) => {
      estado.desde = d;
      return mensagens;
    },
    fechar: async () => {
      estado.fechada = true;
    },
  };
  const l = criarLeitorGmail({
    db: null,
    usuario: 'conta@exemplo.com',
    abrirCaixa: async () => caixa,
    notificar: () => assert.fail('a varredura não notifica'),
    intervaloMs: 1e9,
    aoReceber,
    agora: () => new Date('2026-12-21T12:00:00Z'),
  });
  return { l, estado };
}

test('varre da mensagem mais antiga para a mais nova, sem notificar, e fecha a caixa', async () => {
  const vistas: string[] = [];
  const { l, estado } = leitor([msg(3, '12-10'), msg(1, '10-25'), msg(2, '11-20')], (m) => {
    vistas.push(m.chave);
    return [{ titulo: 'aviso descartado' }];
  });
  const r = await l.varrerAnomalias({ dias: 60 });
  assert.deepEqual(vistas, ['m1', 'm2', 'm3']);
  assert.equal(r.lidas, 3);
  assert.equal(estado.fechada, true);
  assert.equal(estado.desde?.toISOString().slice(0, 10), '2026-10-22');
});

test('sem credenciais do Gmail a varredura recusa', async () => {
  const l = criarLeitorGmail({ db: null, notificar: () => {}, intervaloMs: 1e9, aoReceber: () => [] });
  await assert.rejects(() => l.varrerAnomalias({ dias: 60 }), /desligado/);
});
