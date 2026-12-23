import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import {
  pdfRecebido,
  prepararTabelasInstrucoes,
  recebidasPorInstrucao,
  recebidosComErro,
  sincronizarInstrucoes,
} from '../server/email/driveInstrucoes.js';

const DIA = 86_400_000;
const AGORA = Date.parse('2026-12-04T12:00:00Z');

interface Arquivo {
  id: string;
  name: string;
  mimeType: string;
  createdTime: string;
  conteudo: string;
}

/**
 * Drive falso com uma pasta. O conteúdo de cada "PDF" é JSON: a lista de instruções, ou
 * "ILEGIVEL" para simular um PDF que não dá para ler.
 */
function driveFalso(arquivos: Arquivo[], { falharUmaVez = new Set<string>() } = {}) {
  const baixados: string[] = [];
  const consultas: { ids: string[]; desde: string | null }[] = [];
  const cliente = {
    async *arquivosEm(ids: string[], desde: string | null) {
      consultas.push({ ids, desde });
      yield* arquivos.map(({ conteudo: _c, ...meta }) => ({ ...meta, parents: ['PASTA'] }));
    },
    async baixar(id: string) {
      if (falharUmaVez.has(id)) {
        falharUmaVez.delete(id);
        throw new Error('Drive respondeu 500: erro');
      }
      baixados.push(id);
      return Buffer.from(arquivos.find((a) => a.id === id)!.conteudo);
    },
  };
  return { cliente, baixados, consultas };
}

const lerInstrucoes = (pdf: Buffer) => {
  const texto = pdf.toString('utf8');
  if (texto === 'ILEGIVEL') throw new Error('PDF quebrado');
  return JSON.parse(texto);
};

const novoBanco = () => prepararTabelasInstrucoes(new DatabaseSync(':memory:'));
const opcoes = (db: DatabaseSync) => ({ db, lerInstrucoes, agora: () => AGORA });

const arquivo = (id: string, conteudo: unknown, createdTime = '2026-12-04T10:00:00Z'): Arquivo => ({
  id,
  name: `${id}.pdf`,
  mimeType: 'application/pdf',
  createdTime,
  conteudo: typeof conteudo === 'string' ? conteudo : JSON.stringify(conteudo),
});

const DUAS = [
  { instrucao: '90000001', instFilial: '500001' },
  { instrucao: '90000002', instFilial: '500002' },
];

test('lê a pasta: uma entrada por instrução, erro para PDF sem instrução, e não baixa de novo', async () => {
  const db = novoBanco();
  const drive = driveFalso([arquivo('A', DUAS), arquivo('B', 'ILEGIVEL'), arquivo('C', [])]);
  const resumo = await sincronizarInstrucoes(drive.cliente, 'PASTA', opcoes(db));
  assert.deepEqual(resumo, { vistos: 3, novos: 3, instrucoes: 2, erros: 0, duplicados: 0 });
  const mapa = recebidasPorInstrucao(db);
  assert.deepEqual([...mapa.keys()].sort(), ['90000001|500001', '90000002|500002']);
  assert.deepEqual(mapa.get('90000002|500002'), { driveId: 'A', nome: 'A.pdf', recebidoEm: '2026-12-04T10:00:00Z' });
  assert.deepEqual(
    recebidosComErro(db).map((r: { driveId: string; erro: string }) => [r.driveId, r.erro]).sort(),
    [
      ['B', 'não consegui ler o PDF'],
      ['C', 'não achei instrução JBS neste PDF'],
    ],
  );
  const segunda = await sincronizarInstrucoes(drive.cliente, 'PASTA', opcoes(db));
  assert.equal(segunda.novos, 0);
  assert.deepEqual(drive.baixados, ['A', 'B', 'C']);
});

test('mesmo conteúdo em dois arquivos vira uma entrada só', async () => {
  const db = novoBanco();
  const drive = driveFalso([arquivo('A', 'ILEGIVEL'), arquivo('A2', 'ILEGIVEL', '2026-12-04T11:00:00Z')]);
  const resumo = await sincronizarInstrucoes(drive.cliente, 'PASTA', opcoes(db));
  assert.equal(resumo.duplicados, 1);
  assert.equal(recebidosComErro(db).length, 1);
  assert.equal(pdfRecebido('A2', db), null);
});

test('falha ao baixar não grava; a próxima rodada tenta de novo', async () => {
  const db = novoBanco();
  const drive = driveFalso([arquivo('A', DUAS), arquivo('B', [DUAS[0]], '2026-12-04T11:00:00Z')], {
    falharUmaVez: new Set(['A']),
  });
  const primeira = await sincronizarInstrucoes(drive.cliente, 'PASTA', opcoes(db));
  assert.equal(primeira.erros, 1);
  assert.equal(primeira.novos, 1);
  assert.equal(pdfRecebido('A', db), null);
  const segunda = await sincronizarInstrucoes(drive.cliente, 'PASTA', opcoes(db));
  assert.equal(segunda.novos, 1);
  assert.equal(segunda.erros, 0);
  assert.ok(recebidasPorInstrucao(db).has('90000002|500002'));
});

test('mesma instrução em dois PDFs: vale o mais novo', async () => {
  const db = novoBanco();
  const drive = driveFalso([
    arquivo('NOVO', [DUAS[0]], '2026-12-04T11:00:00Z'),
    arquivo('VELHO', DUAS, '2026-12-03T09:00:00Z'),
  ]);
  await sincronizarInstrucoes(drive.cliente, 'PASTA', opcoes(db));
  assert.equal(recebidasPorInstrucao(db).get('90000001|500001')?.driveId, 'NOVO');
  assert.equal(recebidasPorInstrucao(db).get('90000002|500002')?.driveId, 'VELHO');
});

test('só pede ao Drive os últimos 60 dias e apaga o que passou disso', async () => {
  const db = novoBanco();
  const antigo = new Date(AGORA - 61 * DIA).toISOString();
  db.prepare('INSERT INTO emissor_instrucoes_pdf (drive_id, nome, recebido_em, hash, pdf, erro, duplicado, lido_em) VALUES (?, ?, ?, ?, ?, ?, 0, ?)').run(
    'ANTIGO',
    'antigo.pdf',
    antigo,
    'h',
    Buffer.from('x'),
    null,
    antigo,
  );
  db.prepare('INSERT INTO emissor_instrucoes_recebidas (drive_id, instrucao, inst_filial) VALUES (?, ?, ?)').run('ANTIGO', '1', '1');
  const drive = driveFalso([]);
  await sincronizarInstrucoes(drive.cliente, 'PASTA', opcoes(db));
  assert.deepEqual(drive.consultas, [{ ids: ['PASTA'], desde: new Date(AGORA - 60 * DIA).toISOString() }]);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM emissor_instrucoes_pdf').get().n, 0);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM emissor_instrucoes_recebidas').get().n, 0);
});

test('arquivo criado há mais de 60 dias e alterado agora não é baixado', async () => {
  const db = novoBanco();
  const velho = arquivo('VELHO', DUAS, new Date(AGORA - 61 * DIA).toISOString());
  const drive = driveFalso([velho]); // o Drive devolve porque o modifiedTime é recente
  const resumo = await sincronizarInstrucoes(drive.cliente, 'PASTA', opcoes(db));
  assert.deepEqual(drive.baixados, []);
  assert.equal(resumo.novos, 0);
});

test('pdfRecebido devolve os bytes guardados; arquivo que não é PDF fica de fora', async () => {
  const db = novoBanco();
  const drive = driveFalso([arquivo('A', DUAS), { ...arquivo('X', DUAS), name: 'nota.xml', mimeType: 'text/xml' }]);
  const resumo = await sincronizarInstrucoes(drive.cliente, 'PASTA', opcoes(db));
  assert.equal(resumo.vistos, 1);
  assert.equal(pdfRecebido('A', db)?.toString('utf8'), JSON.stringify(DUAS));
  assert.equal(pdfRecebido('NADA', db), null);
});
