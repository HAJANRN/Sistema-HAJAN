import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

const ESTOQUE = fs.readFileSync(new URL('../scripts/apps-script/estoque-gmail.gs', import.meta.url), 'utf8');
const PRECOS = fs.readFileSync(new URL('../scripts/apps-script/precos-gmail.gs', import.meta.url), 'utf8');
const REMETENTE = 'precos@exemplo.com.br';
const CONFIG_OK = `CONFIG_PRECOS.URL = 'https://sistema.test/api/estoque/precos'; CONFIG_PRECOS.TOKEN = 'tok'; CONFIG_PRECOS.REMETENTE = '${REMETENTE}';`;

interface Msg {
  id: string;
  data: number;
  de?: string;
  anexos?: string[];
}

function ambiente(resposta = 200, config = CONFIG_OK, codigo = PRECOS) {
  const envios: { url: string; opcoes: { headers: Record<string, string> } }[] = [];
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
              getFrom: () => m.de ?? `Preços <${REMETENTE}>`,
              getDate: () => new Date(m.data),
              getAttachments: () =>
                (m.anexos ?? ['TABELA 03 a 07.11..xlsx']).map((nome) => ({
                  getName: () => nome,
                  getBytes: () => [m.data],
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
  vm.runInContext(`${codigo}\n${config}`, contexto);
  return {
    rodar: (novas: Msg[][]) => {
      conversas = novas;
      vm.runInContext('enviarPrecos()', contexto);
    },
    envios,
    marcadas,
    buscas,
  };
}

test('envia o anexo TABELA*.xlsx do remetente com o token e marca a conversa', () => {
  const env = ambiente();
  env.rodar([[{ id: 'm1', data: 1 }]]);
  assert.equal(env.envios.length, 1);
  assert.equal(env.envios[0].url, 'https://sistema.test/api/estoque/precos');
  assert.equal(env.envios[0].opcoes.headers['x-token-estoque'], 'tok');
  assert.deepEqual(env.marcadas, ['m1']);
  assert.match(env.buscas[0], /from:\(precos@exemplo\.com\.br\)/);
  assert.match(env.buscas[0], /-label:HAJAN\/precos-enviado/);
});

test('não marca a conversa quando o sistema responde erro', () => {
  const env = ambiente(400);
  env.rodar([[{ id: 'm1', data: 1 }]]);
  assert.equal(env.envios.length, 1);
  assert.deepEqual(env.marcadas, []);
});

test('ignora anexo de outro nome e e-mail de outro remetente', () => {
  const env = ambiente();
  env.rodar([[{ id: 'm1', data: 1, anexos: ['relatorio.xlsx', 'TABELA.pdf'] }], [{ id: 'm2', data: 2, de: 'Outro <outro@x.com>' }]]);
  assert.equal(env.envios.length, 0);
  assert.deepEqual(env.marcadas, []);
});

test('com vários e-mails novos envia só o mais recente e marca todos', () => {
  const env = ambiente();
  env.rodar([[{ id: 'velha', data: 1 }], [{ id: 'nova', data: 9 }]]);
  assert.equal(env.envios.length, 1);
  assert.deepEqual((env.envios[0].opcoes as unknown as { payload: number[] }).payload, [9]);
  assert.deepEqual(env.marcadas.sort(), ['nova', 'velha']);
});

test('sem URL, TOKEN ou REMETENTE no CONFIG_PRECOS não faz nada e avisa', () => {
  for (const config of ['', `CONFIG_PRECOS.URL='u'; CONFIG_PRECOS.TOKEN='t';`, `CONFIG_PRECOS.TOKEN='t'; CONFIG_PRECOS.REMETENTE='a@b.c';`]) {
    const env = ambiente(200, config);
    assert.throws(() => env.rodar([[{ id: 'm1', data: 1 }]]), /Preencha CONFIG_PRECOS/);
    assert.equal(env.envios.length, 0);
  }
});

test('os dois scripts moram no mesmo projeto sem colidir nomes', () => {
  const env = ambiente(200, CONFIG_OK, `${ESTOQUE}\n${PRECOS}`);
  env.rodar([[{ id: 'm1', data: 1 }]]);
  assert.equal(env.envios[0].url, 'https://sistema.test/api/estoque/precos');
  assert.deepEqual(env.marcadas, ['m1']);
});
