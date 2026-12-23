/**
 * PDFs das instruções fechadas da JBS que chegam pelo Gmail da equipe.
 *
 * Um Apps Script no Gmail (scripts/apps-script/instrucoes-gmail.gs) salva os anexos do Leandro numa
 * pasta do Google Drive. Aqui o servidor lista essa pasta com a mesma conta de serviço das notas
 * (driveNotas.js), guarda cada PDF e separa as instruções que ele traz (um PDF pode ter várias).
 * Nada é gerado: a tela só mostra "PDF chegou" e carrega o formulário.
 *
 * - FRIBOI_DRIVE_INSTRUCOES_PASTA: id da pasta. Sem ela (ou sem FRIBOI_DRIVE_CREDENCIAIS), desligado.
 * - FRIBOI_DRIVE_INTERVALO_MIN: o mesmo intervalo das notas (padrão 15, mínimo 5).
 */
import crypto from 'node:crypto';
import { gravar } from '../emissor/emissorBanco.js';
import { criarCliente, lerCredenciais } from '../faturamento/driveNotas.js';
import { instrucoesDoPdf } from '../emissor/emissorJbsMontagem.js';
import { extrairPedidos } from '../parsers/pedidoJbs.js';

const DIA = 86_400_000;
/** Mesma janela da lista de instruções guardadas. */
const DIAS_GUARDADOS = 60;

export const ERRO_ILEGIVEL = 'não consegui ler o PDF';
export const ERRO_SEM_INSTRUCAO = 'não achei instrução JBS neste PDF';

/** Cria as tabelas (idempotente) e devolve o banco. */
export function prepararTabelasInstrucoes(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS emissor_instrucoes_pdf (
    drive_id TEXT PRIMARY KEY,
    nome TEXT,
    recebido_em TEXT NOT NULL,
    hash TEXT,
    pdf BLOB,
    erro TEXT,
    duplicado INTEGER NOT NULL DEFAULT 0,
    lido_em TEXT NOT NULL)`);
  db.exec(`CREATE TABLE IF NOT EXISTS emissor_instrucoes_recebidas (
    drive_id TEXT NOT NULL,
    instrucao TEXT NOT NULL,
    inst_filial TEXT NOT NULL,
    PRIMARY KEY (drive_id, instrucao, inst_filial))`);
  db.exec('CREATE INDEX IF NOT EXISTS emissor_instrucoes_pdf_hash ON emissor_instrucoes_pdf (hash)');
  db.exec('CREATE TABLE IF NOT EXISTS drive_instrucoes_meta (chave TEXT PRIMARY KEY, valor TEXT)');
  return db;
}

let tabelaPronta = false;
function banco() {
  const db = gravar();
  if (!tabelaPronta) {
    prepararTabelasInstrucoes(db);
    tabelaPronta = true;
  }
  return db;
}

const lerMeta = (db, chave) => db.prepare('SELECT valor FROM drive_instrucoes_meta WHERE chave = ?').get(chave)?.valor ?? null;
const gravarMeta = (db, chave, valor) =>
  db
    .prepare('INSERT INTO drive_instrucoes_meta (chave, valor) VALUES (?, ?) ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor')
    .run(chave, String(valor));

const ehPdf = (arquivo) => arquivo.mimeType === 'application/pdf' || /\.pdf$/i.test(arquivo.name ?? '');

function transacao(db, trabalho) {
  db.exec('BEGIN IMMEDIATE');
  try {
    trabalho();
    db.exec('COMMIT');
  } catch (erro) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // já desfeita
    }
    throw erro;
  }
}

/**
 * Lista os PDFs da pasta (últimos 60 dias), baixa os que ainda não estão guardados e separa as
 * instruções. Arquivo que falha ao baixar não é gravado: volta na próxima rodada.
 */
export async function sincronizarInstrucoes(
  cliente,
  pastaId,
  {
    db = banco(),
    lerInstrucoes = (pdf) => instrucoesDoPdf(extrairPedidos(pdf)),
    agora = () => Date.now(),
    log = () => {},
  } = {},
) {
  const corte = new Date(agora() - DIAS_GUARDADOS * DIA).toISOString();
  const arquivos = [];
  for await (const arquivo of cliente.arquivosEm([pastaId], corte)) {
    // O Drive também devolve arquivo antigo alterado agora; a janela vale pela data de chegada.
    const criado = arquivo.createdTime || arquivo.modifiedTime || '';
    if (ehPdf(arquivo) && criado >= corte) arquivos.push(arquivo);
  }
  // Do mais antigo para o mais novo: num conteúdo repetido, fica o primeiro que chegou.
  arquivos.sort((a, b) => String(a.createdTime ?? '').localeCompare(String(b.createdTime ?? '')));

  const resumo = { vistos: arquivos.length, novos: 0, instrucoes: 0, erros: 0, duplicados: 0 };
  const jaTem = db.prepare('SELECT 1 FROM emissor_instrucoes_pdf WHERE drive_id = ?');
  const mesmoConteudo = db.prepare('SELECT 1 FROM emissor_instrucoes_pdf WHERE hash = ? AND duplicado = 0');
  const inserirPdf = db.prepare(
    `INSERT INTO emissor_instrucoes_pdf (drive_id, nome, recebido_em, hash, pdf, erro, duplicado, lido_em)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const inserirInstrucao = db.prepare(
    'INSERT OR IGNORE INTO emissor_instrucoes_recebidas (drive_id, instrucao, inst_filial) VALUES (?, ?, ?)',
  );
  const lidoEm = new Date(agora()).toISOString();

  for (const arquivo of arquivos) {
    if (jaTem.get(arquivo.id)) continue;
    let pdf;
    try {
      pdf = await cliente.baixar(arquivo.id);
    } catch (erro) {
      resumo.erros += 1;
      log(`instrução ${arquivo.name}: ${erro.message}`);
      continue;
    }
    const recebidoEm = arquivo.createdTime || arquivo.modifiedTime || lidoEm;
    const hash = crypto.createHash('sha256').update(pdf).digest('hex');
    resumo.novos += 1;
    if (mesmoConteudo.get(hash)) {
      inserirPdf.run(arquivo.id, arquivo.name ?? '', recebidoEm, hash, null, null, 1, lidoEm);
      resumo.duplicados += 1;
      continue;
    }
    let instrucoes = [];
    let erro = null;
    try {
      instrucoes = lerInstrucoes(pdf) ?? [];
      if (!instrucoes.length) erro = ERRO_SEM_INSTRUCAO;
    } catch (falha) {
      erro = ERRO_ILEGIVEL;
      log(`instrução ${arquivo.name}: ${falha.message}`);
    }
    transacao(db, () => {
      inserirPdf.run(arquivo.id, arquivo.name ?? '', recebidoEm, hash, pdf, erro, 0, lidoEm);
      for (const inst of instrucoes) inserirInstrucao.run(arquivo.id, String(inst.instrucao), String(inst.instFilial));
    });
    resumo.instrucoes += instrucoes.length;
  }

  // O que passou da janela sai (a listagem do Drive também já não traz esses arquivos).
  transacao(db, () => {
    db.prepare(
      'DELETE FROM emissor_instrucoes_recebidas WHERE drive_id IN (SELECT drive_id FROM emissor_instrucoes_pdf WHERE recebido_em < ?)',
    ).run(corte);
    db.prepare('DELETE FROM emissor_instrucoes_pdf WHERE recebido_em < ?').run(corte);
  });
  gravarMeta(db, 'ultima', lidoEm);
  gravarMeta(db, 'resumo', JSON.stringify(resumo));
  return resumo;
}

/** Instrução → PDF recebido mais novo, chave "instrucao|instFilial". */
export function recebidasPorInstrucao(db = banco()) {
  const mapa = new Map();
  const linhas = db
    .prepare(
      `SELECT r.instrucao, r.inst_filial, p.drive_id, p.nome, p.recebido_em
         FROM emissor_instrucoes_recebidas r JOIN emissor_instrucoes_pdf p ON p.drive_id = r.drive_id
        WHERE p.duplicado = 0
        ORDER BY p.recebido_em`,
    )
    .all();
  for (const linha of linhas) {
    mapa.set(`${linha.instrucao}|${linha.inst_filial}`, {
      driveId: linha.drive_id,
      nome: linha.nome,
      recebidoEm: linha.recebido_em,
    });
  }
  return mapa;
}

/** PDFs recebidos que não deu para ler ou que não têm instrução (mais novos primeiro). */
export function recebidosComErro(db = banco()) {
  return db
    .prepare(
      `SELECT drive_id AS driveId, nome, recebido_em AS recebidoEm, erro FROM emissor_instrucoes_pdf
        WHERE erro IS NOT NULL AND duplicado = 0 ORDER BY recebido_em DESC`,
    )
    .all()
    .map((linha) => ({ ...linha }));
}

/** Bytes do PDF guardado, ou null. */
export function pdfRecebido(driveId, db = banco()) {
  const linha = db.prepare('SELECT pdf FROM emissor_instrucoes_pdf WHERE drive_id = ?').get(String(driveId));
  return linha?.pdf ? Buffer.from(linha.pdf) : null;
}

// ---------------------------------------------------------------------------
// Estado do serviço (uma instância por servidor)
// ---------------------------------------------------------------------------

const estado = { configurado: false, sincronizando: false, erro: null, cliente: null, pasta: null };

export function iniciarInstrucoesDrive({ log = console.log, aoSincronizar = null } = {}) {
  estado.aoSincronizar = aoSincronizar;
  try {
    const pasta = String(process.env.FRIBOI_DRIVE_INSTRUCOES_PASTA ?? '').trim();
    if (!pasta) return;
    const credenciais = lerCredenciais();
    if (!credenciais) return;
    estado.configurado = true;
    estado.pasta = pasta;
    estado.cliente = criarCliente(credenciais);
  } catch (erro) {
    estado.erro = erro.message;
    log(`PDFs de instrução do Drive: ${erro.message}`);
    return;
  }
  const minutos = Math.max(5, Number(process.env.FRIBOI_DRIVE_INTERVALO_MIN) || 15);
  const rodar = () => sincronizarInstrucoesAgora({ log }).catch(() => {});
  setTimeout(rodar, 8_000).unref();
  setInterval(rodar, minutos * 60_000).unref();
}

export async function sincronizarInstrucoesAgora({ log = console.log } = {}) {
  if (!estado.configurado) {
    throw Object.assign(new Error('PDFs de instrução do Drive não configurados neste servidor'), { status: 400 });
  }
  if (estado.sincronizando) return null;
  estado.sincronizando = true;
  try {
    const resumo = await sincronizarInstrucoes(estado.cliente, estado.pasta, { log });
    estado.erro = null;
    // roda mesmo sem PDF novo: o pedido pode ter sido gerado depois de o PDF chegar
    try {
      await estado.aoSincronizar?.();
    } catch (erro) {
      log(`transporte das instruções: ${erro.message}`);
    }
    if (resumo.novos) log(`PDFs de instrução do Drive: ${resumo.novos} novo(s), ${resumo.instrucoes} instrução(ões)`);
    return resumo;
  } catch (erro) {
    estado.erro = erro.message;
    log(`PDFs de instrução do Drive: ${erro.message}`);
    throw erro;
  } finally {
    estado.sincronizando = false;
  }
}

export function situacaoInstrucoesDrive() {
  if (!estado.configurado) return { configurado: false, sincronizando: false, erro: estado.erro, ultima: null };
  let ultima = null;
  try {
    ultima = lerMeta(banco(), 'ultima');
  } catch {
    // banco indisponível: só o estado em memória
  }
  return { configurado: true, sincronizando: estado.sincronizando, erro: estado.erro, ultima };
}
