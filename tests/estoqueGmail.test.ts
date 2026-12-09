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

function ambiente(resposta = 200, config = "CONFIG.URL = 'https://sistema.test/api/estoque/planilha'; CONFIG.TOKEN = 'tok';") {
  const envios: { url: string; opcoes: { headers: Record<string, string>; payload: number[] } }[] = [];
  const marcadas: string[] = [];
  const buscas: string[] = [];
  let conversas: Msg[][] = [];
  const contexto: Record<string, unknown> = {
    console: { log: () => {} },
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
