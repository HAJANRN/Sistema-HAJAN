/**
 * Regras de clientes da carne com osso (ponta de agulha sem fralda, quantidade fixa e ponta de agulha
 * faturada em outro lugar). Quem casa
 * a regra com o nome da loja é a tela (src/montagem/regrasClientes.ts); aqui só se guarda.
 */
import { gravar } from '../emissor/emissorBanco.js';

/** O que já valia quando as regras passaram a ser editadas na tela: [nome, sem fralda, qtd. fixa]. */
const INICIAIS = [
  ['MIRASSOL', 0, 1],
  ['IL RUSSAS', 1, 1],
  ['IL ARACATI', 1, 1],
  ['IL LIMOEIRO', 1, 1],
  ['SBC', 0, 1],
  ['CENTRAL DIST QUEIROZ', 1, 1],
  ['JL CAMARA', 0, 1],
  ['REDE MAIS', 1, 0],
  ['DIST CARNES FRIOS FILIAL', 1, 0],
  ['FRIG ESTRELA', 1, 0],
  ['DUBAIAO', 1, 0],
];

const erro = (mensagem, status = 400) => Object.assign(new Error(mensagem), { status });
const agora = () => new Date().toISOString();

const chave = (nome) =>
  nome
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, ' ')
    .replace(/\b([A-Z]) (?=[A-Z]\b)/g, '$1')
    .trim();

/** Cria a tabela; as regras iniciais só entram na criação, para uma regra apagada não voltar. */
const COLUNAS_NOVAS = [
  ['separa_agulha', 'INTEGER NOT NULL DEFAULT 0'],
  ['fat_quartos', "TEXT NOT NULL DEFAULT ''"],
  ['fat_agulha', "TEXT NOT NULL DEFAULT ''"],
];

/** A tabela que já está no ar ganha as colunas criadas depois dela. */
function completarColunas(db) {
  const existentes = new Set(db.prepare('PRAGMA table_info(pcs_regras_clientes)').all().map((c) => c.name));
  for (const [nome, tipo] of COLUNAS_NOVAS) {
    if (!existentes.has(nome)) db.exec(`ALTER TABLE pcs_regras_clientes ADD COLUMN ${nome} ${tipo}`);
  }
  return db;
}

export function prepararRegras(db) {
  if (db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'pcs_regras_clientes'").get()) return completarColunas(db);
  db.exec('BEGIN IMMEDIATE');
  try {
    db.exec(`
      CREATE TABLE pcs_regras_clientes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        nome TEXT NOT NULL,
        chave TEXT NOT NULL UNIQUE,
        sem_fralda INTEGER NOT NULL,
        qtd_fixa INTEGER NOT NULL,
        atualizado_por TEXT,
        atualizado_em TEXT NOT NULL
      );
    `);
    const inserir = db.prepare('INSERT INTO pcs_regras_clientes (nome, chave, sem_fralda, qtd_fixa, atualizado_em) VALUES (?, ?, ?, ?, ?)');
    for (const [nome, semFralda, qtdFixa] of INICIAIS) inserir.run(nome, chave(nome), semFralda, qtdFixa, agora());
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
  return completarColunas(db);
}

let pronto = false;
function banco() {
  const db = gravar();
  if (!pronto) {
    prepararRegras(db);
    pronto = true;
  }
  return db;
}

const paraTela = (l) => ({
  id: l.id,
  nome: l.nome,
  semFralda: l.sem_fralda === 1,
  qtdFixa: l.qtd_fixa === 1,
  separaAgulha: l.separa_agulha === 1,
  fatQuartos: l.fat_quartos,
  fatAgulha: l.fat_agulha,
  atualizadoPor: l.atualizado_por,
  atualizadoEm: l.atualizado_em,
});

export function listarRegras(db = banco()) {
  return db.prepare('SELECT * FROM pcs_regras_clientes ORDER BY nome').all().map(paraTela);
}

const porId = (db, id) => {
  const linha = db.prepare('SELECT * FROM pcs_regras_clientes WHERE id = ?').get(id);
  if (!linha) throw erro('regra não encontrada', 404);
  return linha;
};

function validar(entrada, db, id = 0) {
  const nome = String(entrada?.nome ?? '').replace(/\s+/g, ' ').trim().toUpperCase().slice(0, 80);
  if (chave(nome).replace(/ /g, '').length < 3) throw erro('o nome do cliente precisa de pelo menos 3 letras');
  const semFralda = entrada?.semFralda === true ? 1 : 0;
  const qtdFixa = entrada?.qtdFixa === true ? 1 : 0;
  const separaAgulha = entrada?.separaAgulha === true ? 1 : 0;
  if (!semFralda && !qtdFixa && !separaAgulha) throw erro('marque pelo menos uma restrição, ou apague a regra');
  // vazio = fatura na própria loja
  const lugar = (valor) => (separaAgulha ? String(valor ?? '').trim().slice(0, 160) : '');
  const fatQuartos = lugar(entrada?.fatQuartos);
  const fatAgulha = lugar(entrada?.fatAgulha);
  if (separaAgulha && fatQuartos === fatAgulha) throw erro('escolha lugares diferentes para dianteiro/traseiro e ponta de agulha');
  if (db.prepare('SELECT 1 FROM pcs_regras_clientes WHERE chave = ? AND id <> ?').get(chave(nome), id)) {
    throw erro('já existe uma regra para esse cliente', 409);
  }
  return [nome, chave(nome), semFralda, qtdFixa, separaAgulha, fatQuartos, fatAgulha];
}

export function criarRegra(entrada, quem, db = banco()) {
  const { lastInsertRowid } = db
    .prepare(
      'INSERT INTO pcs_regras_clientes (nome, chave, sem_fralda, qtd_fixa, separa_agulha, fat_quartos, fat_agulha, atualizado_por, atualizado_em) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    )
    .run(...validar(entrada, db), quem ?? null, agora());
  return paraTela(porId(db, Number(lastInsertRowid)));
}

export function atualizarRegra(id, entrada, quem, db = banco()) {
  porId(db, id);
  db.prepare('UPDATE pcs_regras_clientes SET nome = ?, chave = ?, sem_fralda = ?, qtd_fixa = ?, separa_agulha = ?, fat_quartos = ?, fat_agulha = ?, atualizado_por = ?, atualizado_em = ? WHERE id = ?')
    .run(...validar(entrada, db, id), quem ?? null, agora(), id);
  return paraTela(porId(db, id));
}

export function apagarRegra(id, db = banco()) {
  porId(db, id);
  db.prepare('DELETE FROM pcs_regras_clientes WHERE id = ?').run(id);
  return true;
}
