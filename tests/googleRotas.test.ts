import assert from 'node:assert/strict';
import { test } from 'node:test';

process.env.TZ = 'America/Sao_Paulo';
const { ErroGoogle, saidaFutura, temposDosTrechos } = await import('../server/cargas/googleRotas.js');

type Corpo = { origin: { address: string }; destination: { address: string }; intermediates?: Array<{ address: string }>; departureTime: string; routingPreference: string };
const origem = { cidade: 'Araguaina', uf: 'TO' };
const agora = () => new Date('2026-12-09T12:00:00-03:00');

function falso(resposta?: (corpo: Corpo) => { status: number; corpo?: unknown }) {
  const chamadas: Array<{ cabecalhos: Record<string, string>; corpo: Corpo }> = [];
  const buscar = async (_url: string, opcoes: { headers: Record<string, string>; body: string }) => {
    const corpo = JSON.parse(opcoes.body) as Corpo;
    chamadas.push({ cabecalhos: opcoes.headers, corpo });
    const pronta = resposta?.(corpo) ?? {
      status: 200,
      corpo: { routes: [{ legs: Array.from({ length: (corpo.intermediates?.length ?? 0) + 1 }, () => ({ duration: '600s', distanceMeters: 10000 })) }] },
    };
    return { ok: pronta.status < 400, status: pronta.status, json: async () => pronta.corpo ?? {} };
  };
  return { chamadas, buscar };
}

test('devolve a duração de cada trecho e manda só cidades, UF e hora de saída', async () => {
  const { chamadas, buscar } = falso((c) => ({
    status: 200,
    corpo: { routes: [{ legs: [{ duration: '600s', distanceMeters: 10000 }, { duration: '1800s', distanceMeters: 30000 }].slice(0, (c.intermediates?.length ?? 0) + 1) }] },
  }));
  const tempos = await temposDosTrechos(
    { origem, paradas: [{ cidade: 'Natal', uf: 'RN' }, { cidade: 'Mossoro', uf: 'RN' }], saida: '2026-12-10T06:00' },
    { chave: 'CHAVE-TESTE', buscar, agora },
  );
  assert.deepEqual(tempos, [{ segundos: 600, metros: 10000 }, { segundos: 1800, metros: 30000 }]);
  assert.equal(chamadas[0].cabecalhos['X-Goog-FieldMask'], 'routes.legs.duration,routes.legs.distanceMeters');
  assert.equal(chamadas.length, 1);
  assert.equal(chamadas[0].cabecalhos['X-Goog-Api-Key'], 'CHAVE-TESTE');
  assert.equal(chamadas[0].corpo.origin.address, 'Araguaina, TO, Brasil');
  assert.equal(chamadas[0].corpo.intermediates?.[0].address, 'Natal, RN, Brasil');
  assert.equal(chamadas[0].corpo.destination.address, 'Mossoro, RN, Brasil');
  assert.equal(chamadas[0].corpo.routingPreference, 'TRAFFIC_AWARE');
  assert.equal(chamadas[0].corpo.departureTime, new Date('2026-12-10T06:00:00-03:00').toISOString());
});

test('saída no passado vira o mesmo dia da semana e hora da semana seguinte', () => {
  const futura = saidaFutura('2026-12-02T00:25', agora());
  assert.equal(futura.getTime(), new Date('2026-12-16T00:25:00-03:00').getTime());
  const jaFutura = saidaFutura('2026-12-10T06:00', agora());
  assert.equal(jaFutura.getTime(), new Date('2026-12-10T06:00:00-03:00').getTime());
});

test('erros de chave e cota são fatais; erro do servidor não', async () => {
  for (const [status, fatal] of [[403, true], [429, true], [500, false]] as const) {
    const { buscar } = falso(() => ({ status, corpo: {} }));
    await assert.rejects(
      temposDosTrechos({ origem, paradas: [{ cidade: 'Natal', uf: 'RN' }], saida: '2026-12-10T06:00' }, { chave: 'k', buscar, agora }),
      (erro: InstanceType<typeof ErroGoogle>) => erro instanceof ErroGoogle && erro.status === status && erro.fatal === fatal,
    );
  }
});

test('sem chave falha de forma fatal sem chamar a rede', async () => {
  const { chamadas, buscar } = falso();
  await assert.rejects(
    temposDosTrechos({ origem, paradas: [{ cidade: 'Natal', uf: 'RN' }], saida: '2026-12-10T06:00' }, { chave: '', buscar, agora }),
    (erro: InstanceType<typeof ErroGoogle>) => erro.fatal === true,
  );
  assert.equal(chamadas.length, 0);
});

test('mais de 25 paradas intermediárias viram consultas encadeadas sem perder trecho', async () => {
  const { chamadas, buscar } = falso();
  const paradas = Array.from({ length: 30 }, (_, i) => ({ cidade: `Cidade${i + 1}`, uf: 'RN' }));
  const tempos = await temposDosTrechos({ origem, paradas, saida: '2026-12-10T06:00' }, { chave: 'k', buscar, agora });
  assert.equal(tempos.length, 30);
  assert.equal(chamadas.length, 2);
  assert.equal(chamadas[0].corpo.intermediates?.length, 25);
  assert.equal(chamadas[1].corpo.origin.address, chamadas[0].corpo.destination.address);
  assert.equal(chamadas[1].corpo.destination.address, 'Cidade30, RN, Brasil');
});
