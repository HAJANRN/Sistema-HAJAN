import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import express from 'express';

export const RAIZ = fileURLToPath(new URL('..', import.meta.url));

export interface Api {
  dir: string;
  db: string;
  pdfs: string;
  pdfsLocal: string;
  clones: string;
  carteira: string;
  backups: string;
  url: string;
  get: (rota: string) => Promise<Response>;
  post: (rota: string, corpo: unknown) => Promise<Response>;
  postArquivos: (rota: string, campos: Record<string, File>) => Promise<Response>;
  fechar: () => Promise<void>;
}

/**
 * Snapshot consistente de um banco SQLite, mesmo em WAL.
 * Copiar só o `.db` perderia as transações ainda não checkpointadas (o `-wal` do
 * `data/hajan.db` tem vários MB). `VACUUM INTO` lê pela conexão somente-leitura,
 * então enxerga o WAL, e escreve um banco novo e compacto sem tocar no original.
 */
export function copiarBanco(origem: string, destino: string): void {
  const leitor = new DatabaseSync(origem, { readOnly: true });
  try {
    leitor.exec(`VACUUM INTO '${destino.replaceAll("'", "''")}'`);
  } finally {
    leitor.close();
  }
}

/**
 * Sobe os routers do emissor numa cópia temporária do banco.
 * A config é lida no import; por isso os env vars são definidos antes do import dinâmico.
 * Um mount por processo: o `node --test` roda um processo por arquivo e `config.js`
 * congela `FRIBOI_DB` no import — chamar `montarApi()` duas vezes no mesmo arquivo
 * devolveria sempre o primeiro banco temporário.
 */
/**
 * A emissão avisa quando há cartão de caixaria da mesma unidade sem instrução ligada (`server/cargas/cartoesParecidos.js`).
 * A cópia de dados reais tem alguns (e os da MRB, que os testes usam): sem tirá-los, um teste que emite pela MRB passa ou falha conforme o backup usado.
 * Só a cópia temporária é alterada.
 */
export function tirarCartoesSemInstrucao(caminho: string) {
  const banco = new DatabaseSync(caminho);
  try {
    // sem instrução, ou da MRB: a unidade que os testes de emissão usam (instrução real pode ser "desconhecida" para o aviso)
    const semInstrucao = "type = 'CXS' AND (TRIM(COALESCE(branch_instruction, '')) = '' OR UPPER(route) = 'MRB')";
    banco.exec(`DELETE FROM deliveries WHERE order_id IN (SELECT id FROM orders WHERE ${semInstrucao}); DELETE FROM orders WHERE ${semInstrucao}`);
  } finally {
    banco.close();
  }
}

export async function montarApi(): Promise<Api> {
  const origem = path.join(RAIZ, 'data', 'hajan.db');
  assert.ok(fs.existsSync(origem), 'data/hajan.db precisa existir para rodar os testes');

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hajan-teste-'));
  const db = path.join(dir, 'hajan.db');
  copiarBanco(origem, db);
  tirarCartoesSemInstrucao(db);
  const pdfs = path.join(dir, 'pdfs');
  const pdfsLocal = path.join(dir, 'pdfs-local');
  const clones = path.join(dir, 'clones');
  const carteira = path.join(dir, 'carteira');
  const backups = path.join(dir, 'backups');
  for (const pasta of [pdfs, pdfsLocal, clones, carteira]) fs.mkdirSync(pasta, { recursive: true });

  process.env.FRIBOI_DB = db;
  process.env.FRIBOI_PDF_DIRS = pdfs;
  // pasta local do PDF e do download: temporária, para a suíte não gravar nada em
  // <raiz do repositório>/pedidos-pdf nem servir PDF do disco de desenvolvimento
  process.env.FRIBOI_PDF_LOCAL_DIR = pdfsLocal;
  process.env.FRIBOI_CLONES_DIR = clones;
  process.env.FRIBOI_CARTEIRA_DIR = carteira;
  process.env.FRIBOI_CREDITO_JSON = path.join(carteira, 'media_compras.json');
  process.env.FRIBOI_BACKUP_DIR = backups;

  const { router: emissor } = await import('../server/emissor/emissor.js');
  const { router: emissorPedidos } = await import('../server/emissor/emissorPedidos.js');
  const { router: emissorImportar } = await import('../server/emissor/emissorImportar.js');
  const { router: emissorJbs, aceitarSolicitacaoGrande } = await import('../server/emissor/emissorJbs.js');
  const { router: gestao } = await import('../server/emissor/gestaoRoutes.js' as string);
  // as tabelas de Cargas existem desde a partida, como no servidor
  ((await import('../server/base/store.js' as string)) as { initStore: () => void }).initStore();
  const app = express();
  aceitarSolicitacaoGrande(app);
  app.use(express.json({ limit: '64kb' }));
  app.use('/api/emissor', emissor);
  app.use('/api/emissor', emissorPedidos);
  app.use('/api/emissor', emissorImportar);
  app.use('/api/emissor', emissorJbs);
  app.use('/api/gestao', gestao);

  const servidor = app.listen(0, '127.0.0.1');
  await new Promise((ok) => servidor.once('listening', ok));
  const porta = (servidor.address() as { port: number }).port;
  const url = `http://127.0.0.1:${porta}`;

  return {
    dir,
    db,
    pdfs,
    pdfsLocal,
    clones,
    carteira,
    backups,
    url,
    get: (rota) => fetch(`${url}${rota}`),
    post: (rota, corpo) =>
      fetch(`${url}${rota}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(corpo),
      }),
    postArquivos: (rota, campos) => {
      const form = new FormData();
      for (const [nome, arquivo] of Object.entries(campos)) form.append(nome, arquivo);
      return fetch(`${url}${rota}`, { method: 'POST', body: form });
    },
    fechar: async () => {
      await new Promise((ok) => servidor.close(ok));
      const banco = await import('../server/emissor/emissorBanco.js' as string);
      banco.fechar();
    },
  };
}
