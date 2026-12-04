import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

const CODIGO = fs.readFileSync(new URL('../scripts/apps-script/instrucoes-gmail.gs', import.meta.url), 'utf8');
const DIA = 86_400_000;
const AGORA = Date.parse('2026-12-04T12:00:00Z');
const REMETENTE = 'remetente@exemplo.test';

interface Mensagem {
  id: string;
  data: number;
  de?: string;
  anexos?: string[];
}

/** Gmail, Drive e propriedades falsos; roda o script dentro de um contexto do vm. */
function ambiente() {
  const propriedades = new Map<string, string>();
  const criados: string[] = [];
  let conversas: Mensagem[][] = [];
  const blob = (nome: string) => ({ setName: (n: string) => ({ nome: n }), nome });
  const contexto: Record<string, unknown> = {
    console: { log: () => {} },
    Date: class extends Date {
      constructor(...args: unknown[]) {
        if (args.length) super(...(args as [number]));
        else super(AGORA);
      }
      static now() {
        return AGORA;
      }
    },
    DriveApp: { getFolderById: () => ({ createFile: (b: { nome: string }) => criados.push(b.nome) }) },
    GmailApp: {
      getUserLabelByName: () => ({}),
      createLabel: () => ({}),
      search: () =>
        conversas.map((mensagens) => ({
          addLabel: () => {},
          getMessages: () =>
            mensagens.map((m) => ({
              getId: () => m.id,
              getFrom: () => m.de ?? `Remetente <${REMETENTE}>`,
              getDate: () => new Date(m.data),
              getAttachments: () =>
                (m.anexos ?? ['instrucao.pdf']).map((nome) => ({
                  getName: () => nome,
                  getContentType: () => 'application/pdf',
                  copyBlob: () => blob(nome),
                })),
            })),
        })),
    },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (k: string) => propriedades.get(k) ?? null,
        setProperty: (k: string, v: string) => {
          // Limite do Apps Script: 9 KB por valor.
          if (v.length > 9 * 1024) throw new Error('Argument too large: value');
          propriedades.set(k, v);
        },
      }),
    },
    Session: { getScriptTimeZone: () => 'America/Fortaleza' },
    Utilities: { formatDate: () => '2026-12-04 0930' },
  };
  vm.createContext(contexto);
  vm.runInContext(`${CODIGO}\nCONFIG.PASTA_ID = 'PASTA'; CONFIG.REMETENTES = ['${REMETENTE}'];`, contexto);
  return {
    rodar: (novas: Mensagem[][]) => {
      conversas = novas;
      vm.runInContext('salvarInstrucoes()', contexto);
    },
    criados,
    propriedades,
  };
}

test('não salva de novo o que já salvou e ignora outro remetente', () => {
  const env = ambiente();
  const conversa = [
    { id: 'm1', data: AGORA - DIA },
    { id: 'm2', data: AGORA - DIA, de: 'nos@exemplo.test' },
  ];
  env.rodar([conversa]);
  env.rodar([conversa]);
  assert.equal(env.criados.length, 1);
});

test('a lista de mensagens processadas não passa do limite do Apps Script e esquece as antigas', () => {
  const env = ambiente();
  // Muitas rodadas ao longo de meses: cada uma com mensagens novas dentro da janela de busca.
  for (let lote = 0; lote < 60; lote += 1) {
    const mensagens = Array.from({ length: 10 }, (_, i) => ({
      id: `18c${String(lote).padStart(4, '0')}${String(i).padStart(9, '0')}`,
      data: AGORA - (60 - lote) * 3 * DIA,
    }));
    env.rodar([mensagens]);
  }
  const salvo = env.propriedades.get('processadas') ?? '';
  assert.ok(salvo.length <= 9 * 1024, `propriedade com ${salvo.length} caracteres`);
  assert.equal(env.criados.length, 600, 'cada PDF é salvo uma vez só');
  // Mensagem de 4 meses atrás não precisa mais ficar guardada (a busca só olha 14 dias).
  assert.ok(!salvo.includes('18c0000000000000'));
});
