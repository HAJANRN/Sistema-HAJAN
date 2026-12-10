import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

const CODIGO = fs.readFileSync(new URL('../scripts/apps-script/estoque-gmail.gs', import.meta.url), 'utf8');
const REMETENTE = 'liberato@friboi.com.br';

interface Msg {
  id: string;
  data: number;
  de?: string;
  anexos?: string[];
}

const CONFIG_PADRAO = "CONFIG.URL = 'https://sistema.test/api/estoque/planilha'; CONFIG.TOKEN = 'tok';";

function ambiente(resposta = 200, config = CONFIG_PADRAO, falha = '') {
  const envios: { url: string; opcoes: { headers: Record<string, string>; payload: number[] } }[] = [];
  const marcadas: string[] = [];
  const buscas: string[] = [];
  let conversas: Msg[][] = [];
  const guardado = new Map<string, string>();
  const contexto: Record<string, unknown> = {
    console: { log: () => {} },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (chave: string) => guardado.get(chave) ?? null,
        setProperty: (chave: string, valor: string) => guardado.set(chave, valor),
      }),
    },
    GmailApp: {
      getUserLabelByName: () => ({}),
      createLabel: () => ({}),
      search: (busca: string) => {
        buscas.push(busca);
        return conversas.map((mensagens) => ({
          addLabel: () => marcadas.push(mensagens[0].id),
          getMessages: () =>
            mensagens.map((m) => ({
              getId: () => m.id,
              getFrom: () => m.de ?? `Liberato <${REMETENTE}>`,
              getDate: () => new Date(m.data),
              getAttachments: () =>
                (m.anexos ?? ['Disponibilidade Congelado 09-12.xlsb']).map((nome) => ({
                  getName: () => nome,
                  getBytes: () => [1, 2, 3],
                })),
            })),
        }));
      },
    },
    UrlFetchApp: {
      fetch: (url: string, opcoes: never) => {
        if (falha && url.includes(falha)) throw new Error('rede fora');
        envios.push({ url, opcoes });
        return { getResponseCode: () => resposta, getContentText: () => '' };
      },
    },
  };
  vm.createContext(contexto);
  vm.runInContext(`${CODIGO}\n${config}`, contexto);
  return {
    rodar: (novas: Msg[][]) => {
      conversas = novas;
      vm.runInContext('enviarEstoque()', contexto);
    },
    envios,
    marcadas,
    buscas,
  };
}

test('envia o anexo Disponibilidade Congelado*.xlsb do remetente com o token e marca a conversa', () => {
  const env = ambiente();
  env.rodar([[{ id: 'm1', data: 1 }]]);
  assert.equal(env.envios.length, 1);
  assert.equal(env.envios[0].url, 'https://sistema.test/api/estoque/planilha');
  assert.equal(env.envios[0].opcoes.headers['x-token-estoque'], 'tok');
  assert.deepEqual(env.marcadas, ['m1']);
  assert.match(env.buscas[0], /from:\(liberato@friboi\.com\.br\)/);
  assert.match(env.buscas[0], /-label:HAJAN\/estoque-enviado/);
});

test('não marca a conversa quando o sistema responde erro (tenta de novo no próximo ciclo)', () => {
  const env = ambiente(400);
  env.rodar([[{ id: 'm1', data: 1 }]]);
  assert.equal(env.envios.length, 1);
  assert.deepEqual(env.marcadas, []);
});

test('ignora anexo de outro nome ou de outro remetente', () => {
  const env = ambiente();
  env.rodar([
    [{ id: 'a', data: 1, anexos: ['Outra coisa.xlsb'] }],
    [{ id: 'b', data: 2, de: 'outro@exemplo.test' }],
  ]);
  assert.equal(env.envios.length, 0);
  assert.deepEqual(env.marcadas, []);
});

test('com vários e-mails novos envia só o mais recente e marca todos', () => {
  const env = ambiente();
  env.rodar([[{ id: 'velho', data: 1 }], [{ id: 'novo', data: 9 }]]);
  assert.equal(env.envios.length, 1);
  assert.deepEqual(env.marcadas.sort(), ['novo', 'velho']);
});

test('sem URL ou TOKEN no CONFIG não faz nada', () => {
  const env = ambiente(200, '');
  assert.throws(() => env.rodar([[{ id: 'm1', data: 1 }]]), /CONFIG/);
  assert.equal(env.envios.length, 0);
});

const COM_PEDIDOS = `${CONFIG_PADRAO} CONFIG.REMETENTE_PEDIDOS = 'pedidos@exemplo.test';`;
const pdf = (id: string, data: number, de = 'Pedidos <pedidos@exemplo.test>') => [{ id, data, de, anexos: ['PEDIDOS HAJAN 09.12.pdf'] }];

test('envia o PDF de pedidos mais recente à rota de pedidos, com o mesmo token', () => {
  const env = ambiente(200, COM_PEDIDOS);
  env.rodar([pdf('velho', 1), pdf('novo', 9)]);
  assert.equal(env.envios.length, 1);
  assert.equal(env.envios[0].url, 'https://sistema.test/api/pedidos-mtz/pdf');
  assert.equal(env.envios[0].opcoes.headers['x-token-estoque'], 'tok');
  assert.deepEqual(env.marcadas.sort(), ['novo', 'velho']);
  assert.ok(env.buscas.some((b) => /from:\(pedidos@exemplo\.test\).*filename:pdf/.test(b) && !b.includes('-label:')));
});

test('PDF de outro remetente é ignorado', () => {
  const env = ambiente(200, COM_PEDIDOS);
  env.rodar([pdf('x', 1, 'outro@exemplo.test')]);
  assert.equal(env.envios.length, 0);
});

test('sem o remetente dos pedidos preenchido não procura PDF', () => {
  const env = ambiente();
  env.rodar([pdf('x', 1)]);
  assert.equal(env.envios.length, 0);
  assert.ok(env.buscas.every((b) => !b.includes('filename:pdf')));
});

test('PDF recusado pelo sistema não é marcado', () => {
  const env = ambiente(500, COM_PEDIDOS);
  env.rodar([pdf('x', 1)]);
  assert.equal(env.envios.length, 1);
  assert.deepEqual(env.marcadas, []);
});

test('falha na planilha não impede o PDF, e o contrário também', () => {
  const caixa = [[{ id: 'planilha', data: 1 }], pdf('pedidos', 2)];
  const semPlanilha = ambiente(200, `${COM_PEDIDOS} CONFIG.REMETENTE = 'liberato@friboi.com.br';`, '/estoque/planilha');
  assert.throws(() => semPlanilha.rodar(caixa), /rede fora/);
  assert.deepEqual(semPlanilha.marcadas, ['pedidos']);
  const semPdf = ambiente(200, COM_PEDIDOS, '/pedidos-mtz/');
  assert.throws(() => semPdf.rodar(caixa), /rede fora/);
  assert.deepEqual(semPdf.marcadas, ['planilha']);
});

test('PDF que chega como resposta numa conversa já enviada também vai', () => {
  const env = ambiente(200, COM_PEDIDOS);
  const ontem = pdf('ontem', 1)[0];
  env.rodar([[ontem]]);
  env.rodar([[ontem, pdf('hoje', 2)[0]]]);
  assert.equal(env.envios.length, 2);
});

test('o mesmo PDF não é enviado de novo, nem quando alguém só responde sem anexo', () => {
  const env = ambiente(200, COM_PEDIDOS);
  const original = pdf('m1', 1)[0];
  env.rodar([[original]]);
  env.rodar([[original]]);
  env.rodar([[original, { id: 'm2', data: 2, de: 'pedidos@exemplo.test', anexos: [] }]]);
  assert.equal(env.envios.length, 1);
});

test('PDF recusado é tentado de novo no ciclo seguinte', () => {
  const env = ambiente(500, COM_PEDIDOS);
  env.rodar([pdf('x', 1)]);
  env.rodar([pdf('x', 1)]);
  assert.equal(env.envios.length, 2);
});
